// /api/v1/notifications: own in-app notifications + personal preferences (every staff role),
// and /admin/* routing, email log, retry and test email (Admin only).
import { Router } from "express";
import { z } from "zod";
import mongoose from "mongoose";
import { Notification, NotificationRule, EmailMessage, User, ROLES, EMAIL_STATUSES, EMAIL_AUDIENCES } from "../../models/index.js";
import { authorize } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, notFoundError, badRequest, HttpError } from "../../middleware/errors.js";
import { logAudit } from "../../utils/audit.js";
import { NOTIFICATION_EVENTS, getEventDef, defaultRules, EVENT_KEYS, TEST_EVENT } from "../../services/notificationCatalog.js";
import { loadRouting, invalidateRoutingCache } from "../../services/notifications.js";
import { enqueueEmail, renderEmail, retryEmail, deliverySummary } from "../../services/email.js";

const router = Router();
const blankToUndef = (v) => (v === "" ? undefined : v);
const opt = (schema) => z.preprocess(blankToUndef, schema.optional());
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const iso = (d) => (d ? new Date(d).toISOString() : null);

const toNotificationDTO = (n) => ({
  _id: String(n._id),
  event: n.event,
  title: n.title,
  body: n.body || "",
  link: n.link || null,
  severity: n.severity || "info",
  createdAt: iso(n.createdAt),
  readAt: iso(n.readAt),
});

// ---------------- own notifications ----------------
const listQuery = z.object({
  unread: opt(z.enum(["true", "false"])),
  page: opt(z.coerce.number().int().min(1)),
  limit: opt(z.coerce.number().int().min(1).max(100)),
});

router.get("/", validate(listQuery, "query"), asyncHandler(async (req, res) => {
  const { unread, page = 1, limit = 20 } = req.valid.query;
  const filter = { userId: req.user._id };
  if (unread === "true") filter.readAt = null;
  const [rows, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId: req.user._id, readAt: null }),
  ]);
  res.json({ data: rows.map(toNotificationDTO), total, unread: unreadCount });
}));

router.get("/unread-count", asyncHandler(async (req, res) => {
  const unread = await Notification.countDocuments({ userId: req.user._id, readAt: null });
  res.json({ data: { unread } });
}));

router.post("/read-all", asyncHandler(async (req, res) => {
  const r = await Notification.updateMany({ userId: req.user._id, readAt: null }, { $set: { readAt: new Date() } });
  res.json({ data: { updated: r.modifiedCount } });
}));

// ---------------- preferences ----------------
async function preferencesFor(user) {
  const routing = await loadRouting();
  const prefs = user.notificationPrefs || {};
  const inAppOff = new Set(prefs.inAppOff || []);
  const emailOff = new Set(prefs.emailOff || []);
  const events = [];
  for (const def of NOTIFICATION_EVENTS) {
    const rule = routing[def.event]?.[user.role] || null;
    if (def.direct) {
      events.push({
        event: def.event, label: def.label, group: def.group, description: def.description,
        inApp: true, email: true, inAppAvailable: true, emailAvailable: true, emailMandatory: true,
      });
      continue;
    }
    if (!rule || (!rule.inApp && !rule.email)) continue;
    events.push({
      event: def.event, label: def.label, group: def.group, description: def.description,
      inApp: rule.inApp && !inAppOff.has(def.event),
      email: rule.email && !emailOff.has(def.event),
      inAppAvailable: !!rule.inApp,
      emailAvailable: !!rule.email,
      emailMandatory: false,
    });
  }
  return { events };
}

router.get("/preferences", asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id, "role notificationPrefs").lean();
  res.json({ data: await preferencesFor(user) });
}));

const prefsSchema = z.object({
  events: z.array(z.object({ event: z.string().max(80), inApp: z.boolean().optional(), email: z.boolean().optional() })).max(100),
});

router.put("/preferences", validate(prefsSchema), asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  const inAppOff = new Set(user.notificationPrefs?.inAppOff || []);
  const emailOff = new Set(user.notificationPrefs?.emailOff || []);
  for (const item of req.body.events) {
    const def = getEventDef(item.event);
    if (!def || def.direct) continue; // unknown or mandatory: ignored
    if (item.inApp === false) inAppOff.add(def.event); else if (item.inApp === true) inAppOff.delete(def.event);
    if (item.email === false) emailOff.add(def.event); else if (item.email === true) emailOff.delete(def.event);
  }
  user.notificationPrefs = { inAppOff: [...inAppOff], emailOff: [...emailOff] };
  await user.save();
  await logAudit(req, { action: "notification.preferences_update", entityType: "User", entityId: user._id, details: { inAppOff: [...inAppOff], emailOff: [...emailOff] } });
  res.json({ data: await preferencesFor(user.toObject()) });
}));

// ---------------- admin: routing ----------------
const admin = authorize("Admin");

async function routingDTO() {
  const routing = await loadRouting();
  return {
    roles: ROLES,
    events: NOTIFICATION_EVENTS.map((def) => ({
      event: def.event, label: def.label, group: def.group, description: def.description, direct: !!def.direct,
      rules: routing[def.event], defaults: defaultRules(def),
    })),
    delivery: deliverySummary(),
  };
}

router.get("/admin/routing", admin, asyncHandler(async (req, res) => {
  res.json({ data: await routingDTO() });
}));

const pairSchema = z.object({ inApp: z.boolean(), email: z.boolean() });
const routingSchema = z.object({ rules: z.record(z.string(), z.record(z.string(), pairSchema)) });

router.put("/admin/routing", admin, validate(routingSchema), asyncHandler(async (req, res) => {
  const fields = {};
  const changes = [];
  for (const [event, roles] of Object.entries(req.body.rules)) {
    const def = getEventDef(event);
    if (!def) { fields[event] = "Unknown event"; continue; }
    const defaults = defaultRules(def);
    const clean = {};
    for (const [role, pair] of Object.entries(roles)) {
      if (!ROLES.includes(role)) { fields[`${event}.${role}`] = "Unknown role"; continue; }
      if (!defaults[role]) { fields[`${event}.${role}`] = "This role does not receive this event"; continue; }
      clean[role] = pair;
    }
    if (Object.keys(clean).length) changes.push({ event, roles: clean });
  }
  if (Object.keys(fields).length) throw badRequest("Some routing rules are not valid", fields);
  const before = await loadRouting();
  for (const { event, roles } of changes) {
    const existing = await NotificationRule.findOne({ event }).lean();
    const merged = { ...(existing?.roles || {}), ...roles };
    await NotificationRule.updateOne({ event }, { $set: { roles: merged, updatedBy: req.user._id } }, { upsert: true });
  }
  invalidateRoutingCache();
  const after = await loadRouting();
  const diff = changes.map(({ event }) => ({ event, before: before[event], after: after[event] }));
  await logAudit(req, { action: "notification.routing_update", entityType: "NotificationRule", details: { changes: diff } });
  res.json({ data: await routingDTO() });
}));

router.post("/admin/routing/reset", admin, asyncHandler(async (req, res) => {
  const r = await NotificationRule.deleteMany({});
  invalidateRoutingCache();
  await logAudit(req, { action: "notification.routing_reset", entityType: "NotificationRule", details: { removedOverrides: r.deletedCount } });
  res.json({ data: await routingDTO() });
}));

// ---------------- admin: email log ----------------
const emailRow = (m) => ({
  _id: String(m._id),
  to: m.to,
  audience: m.audience,
  event: m.event,
  subject: m.subject,
  status: m.status,
  statusReason: m.statusReason || null,
  transport: m.transport,
  deliveredTo: m.deliveredTo || null,
  attempts: m.attempts || 0,
  lastError: m.lastError || null,
  redacted: !!m.redacted,
  createdAt: iso(m.createdAt),
  sentAt: iso(m.sentAt),
});

const emailQuery = z.object({
  status: opt(z.enum(EMAIL_STATUSES)),
  audience: opt(z.enum(EMAIL_AUDIENCES)),
  event: opt(z.string().max(80)),
  q: opt(z.string().trim().max(100)),
  page: opt(z.coerce.number().int().min(1)),
  limit: opt(z.coerce.number().int().min(1).max(200)),
});

router.get("/admin/emails", admin, validate(emailQuery, "query"), asyncHandler(async (req, res) => {
  const { status, audience, event, q, page = 1, limit = 25 } = req.valid.query;
  const filter = {};
  if (status) filter.status = status;
  if (audience) filter.audience = audience;
  if (event) filter.event = event;
  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ to: rx }, { subject: rx }];
  }
  const summaryMatch = { ...filter };
  delete summaryMatch.status;
  const [rows, total, counts] = await Promise.all([
    EmailMessage.find(filter, "-text -html").sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    EmailMessage.countDocuments(filter),
    EmailMessage.aggregate([{ $match: summaryMatch }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
  ]);
  const summary = Object.fromEntries(EMAIL_STATUSES.map((s) => [s, 0]));
  counts.forEach((c) => { summary[c._id] = c.n; });
  res.json({ data: rows.map(emailRow), total, summary });
}));

router.get("/admin/emails/:id", admin, asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw notFoundError("Email");
  const m = await EmailMessage.findById(req.params.id).lean();
  if (!m) throw notFoundError("Email");
  res.json({ data: { ...emailRow(m), text: m.text, html: m.html || null } });
}));

router.post("/admin/emails/:id/retry", admin, asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw notFoundError("Email");
  const existing = await EmailMessage.findById(req.params.id, "status audience redacted").lean();
  if (!existing) throw notFoundError("Email");
  if (existing.audience !== "staff" || existing.redacted || !["failed", "skipped"].includes(existing.status)) {
    throw new HttpError(422, "INVALID_TRANSITION", "Only failed or skipped staff emails can be retried");
  }
  const m = await retryEmail(req.params.id);
  await logAudit(req, { action: "email.retry", entityType: "EmailMessage", entityId: m._id, details: { to: m.to, status: m.status } });
  res.json({ data: emailRow(m) });
}));

const testSchema = z.object({ to: opt(z.string().trim().toLowerCase().email("Enter a valid email")) });

router.post("/admin/test-email", admin, validate(testSchema), asyncHandler(async (req, res) => {
  const to = req.body.to || req.user.email;
  const delivery = deliverySummary();
  const { text, html } = renderEmail({
    heading: "LifeCare test email",
    greeting: `Hello ${req.user.name},`,
    paragraphs: [
      "This is a test message from the LifeCare notification settings page.",
      ["smtp", "brevo"].includes(delivery.transport) ? "If you can read this in your inbox, email delivery works." : "Practice mode is on: this email was saved in the Email log and not sent.",
    ],
    details: [["Transport", delivery.transport], ["From", delivery.from], ["Redirect", delivery.redirectTo ? "on" : "off"]],
  });
  const msg = await enqueueEmail({ to, toUserId: req.user._id, audience: "staff", event: TEST_EVENT, subject: "LifeCare test email", text, html });
  // Give an SMTP send a short moment so the response can show the outcome.
  if (msg.status === "queued") await new Promise((r) => setTimeout(r, 1500));
  const fresh = await EmailMessage.findById(msg._id).lean();
  await logAudit(req, { action: "email.test", entityType: "EmailMessage", entityId: msg._id, details: { to, status: fresh.status } });
  res.status(201).json({ data: emailRow(fresh) });
}));

// Mark one own notification as read (after the /admin routes so "admin" is never taken as an id).
router.post("/:id/read", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw notFoundError("Notification");
  const n = await Notification.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id },
    { $set: { readAt: new Date() } },
    { new: true },
  ).lean();
  if (!n) throw notFoundError("Notification");
  res.json({ data: toNotificationDTO(n) });
}));

export { EVENT_KEYS };
export default router;
