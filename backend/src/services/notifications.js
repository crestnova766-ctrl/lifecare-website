// Notification dispatcher: event -> recipients (role routing, clinic scope, personal opt-outs) -> channels
// (in-app Notification rows + EmailMessage rows). Call AFTER the change is committed, next to logAudit.
// notify() never throws into the request. Background work is tracked so tests can await notificationsIdle().
import { Notification, NotificationRule, User, ROLES } from "../models/index.js";
import { getEventDef, defaultRules, NOTIFICATION_EVENTS } from "./notificationCatalog.js";
import { enqueueEmail, renderEmail, emailQueueIdle } from "./email.js";

const RULE_CACHE_MS = 30_000;
let ruleCache = { at: 0, map: null };

export function invalidateRoutingCache() {
  ruleCache = { at: 0, map: null };
}

// Effective routing for every event: { event: { role: {inApp,email} | null } }
export async function loadRouting() {
  if (ruleCache.map && Date.now() - ruleCache.at < RULE_CACHE_MS) return ruleCache.map;
  const overrides = await NotificationRule.find({}).lean();
  const byEvent = new Map(overrides.map((o) => [o.event, o.roles || {}]));
  const map = {};
  for (const def of NOTIFICATION_EVENTS) {
    const rules = defaultRules(def);
    const o = byEvent.get(def.event) || {};
    for (const role of ROLES) {
      const ov = o instanceof Map ? o.get(role) : o[role];
      if (rules[role] && ov) rules[role] = { inApp: !!ov.inApp, email: !!ov.email };
    }
    map[def.event] = rules;
  }
  ruleCache = { at: Date.now(), map };
  return map;
}

const idStr = (v) => (v ? String(v._id || v) : null);

// Users of one role that should hear about something in these clinics.
// clinicIds === null means "all clinics" (global change).
async function usersForRole(role, { clinicIds, providerId }) {
  const base = { role, isActive: true };
  if (role === "Admin") return User.find(base, "name email role clinicIds providerId notificationPrefs").lean();
  if (role === "Provider") {
    if (!providerId) return [];
    return User.find({ ...base, providerId }, "name email role clinicIds providerId notificationPrefs").lean();
  }
  const filter = clinicIds === null ? base : { ...base, clinicIds: { $in: clinicIds } };
  if (clinicIds !== null && !clinicIds.length) return [];
  return User.find(filter, "name email role clinicIds providerId notificationPrefs").lean();
}

// ---------- background tracking ----------
const pending = new Set();
export function track(promise) {
  pending.add(promise);
  promise.finally(() => pending.delete(promise));
  return promise;
}
export async function notificationsIdle() {
  while (pending.size) await Promise.allSettled([...pending]);
  await emailQueueIdle();
}

/**
 * dispatch(event, opts) -> { inApp, emails:[{to, status}] }
 * opts:
 *   req            request (actor is excluded from routed recipients)
 *   clinicId | clinicIds   scope for ClinicManager / Receptionist (clinicIds:null = all clinics)
 *   providerId     Provider recipient = the user linked to this provider
 *   directUser     account owner for direct events ({_id,name,email,role}); always in-app + email
 *   build(recipient, { direct }) -> { title, body, link, severity, email: renderEmail args + subject, sensitive }
 *   patient        { to, patientId, subject, ...renderEmail args } simulated patient message (never sent)
 *   entityType, entityId
 */
export async function dispatch(event, opts = {}) {
  const def = getEventDef(event);
  if (!def) throw new Error(`Unknown notification event ${event}`);
  const { req, providerId = null, directUser = null, build, patient = null, entityType, entityId } = opts;
  const clinicIds = opts.clinicIds === null ? null
    : [...new Set([...(opts.clinicIds || []), ...(opts.clinicId ? [opts.clinicId] : [])].map(idStr).filter(Boolean))];
  const actorId = idStr(req?.user?._id);
  const result = { inApp: 0, emails: [] };

  // 1. Recipients: direct owner + routed roles.
  const recipients = new Map(); // userId -> { user, inApp, email, direct }
  if (directUser) {
    recipients.set(idStr(directUser._id), { user: directUser, inApp: true, email: true, direct: true });
  }
  const routing = await loadRouting();
  const rules = routing[event] || {};
  for (const role of ROLES) {
    const rule = rules[role];
    if (!rule || (!rule.inApp && !rule.email)) continue;
    const users = await usersForRole(role, { clinicIds, providerId });
    for (const u of users) {
      const id = idStr(u._id);
      if (id === actorId || recipients.has(id)) continue;
      const prefs = u.notificationPrefs || {};
      const inApp = rule.inApp && !(prefs.inAppOff || []).includes(event);
      const email = rule.email && !(prefs.emailOff || []).includes(event);
      if (inApp || email) recipients.set(id, { user: u, inApp, email, direct: false });
    }
  }

  // 2. Channels.
  const scopeClinic = clinicIds && clinicIds.length ? clinicIds[0] : null;
  const notifRows = [];
  for (const { user, inApp, email, direct } of recipients.values()) {
    const content = build(user, { direct });
    if (!content) continue;
    if (inApp) {
      notifRows.push({
        userId: user._id, event, title: content.title, body: content.body, link: content.link,
        severity: content.severity || "info", clinicId: scopeClinic, entityType, entityId: entityId ? String(entityId) : undefined,
      });
    }
    if (email && content.email) {
      const { subject, sensitive, ...tpl } = content.email;
      const { text, html } = renderEmail({ heading: content.title, greeting: `Hello ${user.name || ""},`.trim(), ...tpl });
      const msg = await enqueueEmail({
        to: user.email, toUserId: user._id, audience: "staff", event, subject: subject || content.title, text, html, sensitive: !!sensitive, clinicId: scopeClinic,
      });
      result.emails.push({ to: msg.to, status: msg.status, userId: idStr(user._id) });
    }
  }
  if (notifRows.length) {
    await Notification.insertMany(notifRows, { ordered: false });
    result.inApp = notifRows.length;
  }

  // 3. Patient message. audience "patient" is stored only (never sent); "customer" (verified portal account)
  //    is delivered like staff email when the portal is on.
  if (patient && patient.to) {
    const { to, patientId, subject, audience = "patient", ...tpl } = patient;
    const { text, html } = renderEmail(tpl);
    const msg = await enqueueEmail({ to, patientId, audience: audience === "customer" ? "customer" : "patient", event, subject, text, html, clinicId: scopeClinic });
    result.emails.push({ to: msg.to, status: msg.status, patient: true });
  }
  return result;
}

// Fire-and-forget wrapper: never throws, tracked for tests. Use `await notifyNow(...)` when the caller needs the result.
export function notify(event, opts) {
  return track(dispatch(event, opts).catch((err) => {
    console.error(`[notify] ${event} failed:`, err.message);
    return null;
  }));
}

export async function notifyNow(event, opts) {
  return notify(event, opts);
}
