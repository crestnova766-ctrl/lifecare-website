// /api/v1/rosters (owner B2): weekly roster templates and roster exceptions (leave / blocked time).
// Read: staff (clinic scoped; Provider sees own only). Write: Admin, ClinicManager (own clinics) or a Provider
// for their own providerId. Every write re-checks future appointments (services/conflicts.js) and returns
// { data, conflicts: { flagged, appointmentIds, cleared, clearedIds } }.
import { Router } from "express";
import { z } from "zod";
import { Provider, RosterException, RosterTemplate, Service } from "../../models/index.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, badRequest, conflict, forbidden, notFoundError } from "../../middleware/errors.js";
import { allowedClinicIds, assertClinicAccess, authorize, ROLE_GROUPS } from "../../middleware/auth.js";
import { logAudit } from "../../utils/audit.js";
import { addDays, dayStart, parseHHMM, toYMD } from "../../utils/time.js";
import { flagConflicts } from "../../services/conflicts.js";
import { notifyLeaveChanged } from "../../services/notificationEvents.js";
import { WEEKDAY_NAMES } from "../../services/slots.js";

const router = Router();
const WRITERS = ["Admin", "ClinicManager", "Provider"];
const objectId = z.string().trim().regex(/^[a-f\d]{24}$/i, "Invalid id");
const hhmm = z.string().trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)")
  .refine((v) => parseHHMM(v) % 5 === 0, "Use 5-minute steps (e.g. 08:00, 08:05)");
const YMD = /^\d{4}-\d{2}-\d{2}$/;

function parseDateInput(v) {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  const s = String(v).trim();
  if (YMD.test(s)) return dayStart(s);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}
// Day input ("YYYY-MM-DD" or ISO) -> local midnight Date.
const dayInput = z.union([z.string(), z.date()]).transform((v, ctx) => {
  const d = parseDateInput(v);
  if (!d) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Use a date (YYYY-MM-DD)" }); return z.NEVER; }
  return dayStart(d);
});
// Date-time input; a bare "YYYY-MM-DD" means local midnight of that day (endOfDay=true: midnight after it).
const dateTimeInput = (endOfDay = false) => z.union([z.string(), z.date()]).transform((v, ctx) => {
  const d = parseDateInput(v);
  if (!d) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Use a date or date-time" }); return z.NEVER; }
  return endOfDay && typeof v === "string" && YMD.test(v.trim()) ? addDays(d, 1) : d;
});

const idStr = (v) => (v == null ? null : v._id ? String(v._id) : String(v));
const ref = (v, fields) => (v && v._id ? { _id: String(v._id), ...Object.fromEntries(fields.map((f) => [f, v[f]])) } : null);

export function toRosterDTO(r) {
  return {
    _id: String(r._id),
    providerId: idStr(r.providerId),
    clinicId: idStr(r.clinicId),
    provider: ref(r.providerId, ["code", "displayName"]),
    clinic: ref(r.clinicId, ["code", "name"]),
    weekday: r.weekday,
    weekdayName: WEEKDAY_NAMES[r.weekday],
    start: r.start,
    end: r.end,
    breaks: (r.breaks || []).map((b) => ({ start: b.start, end: b.end, label: b.label || "Break" })),
    serviceIds: (r.serviceIds || []).map(idStr),
    effectiveFrom: r.effectiveFrom,
    effectiveTo: r.effectiveTo || null,
    effectiveFromDate: r.effectiveFrom ? toYMD(r.effectiveFrom) : null,
    effectiveToDate: r.effectiveTo ? toYMD(r.effectiveTo) : null,
    isActive: r.isActive !== false,
    updatedBy: r.updatedBy ? String(r.updatedBy) : null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export function toExceptionDTO(x) {
  return {
    _id: String(x._id),
    providerId: idStr(x.providerId),
    clinicId: idStr(x.clinicId),
    provider: ref(x.providerId, ["code", "displayName"]),
    clinic: ref(x.clinicId, ["code", "name"]),
    type: x.type,
    startAt: x.startAt,
    endAt: x.endAt,
    reason: x.reason || "",
    createdBy: x.createdBy ? String(x.createdBy) : null,
    createdAt: x.createdAt,
  };
}

const POPULATE = [{ path: "providerId", select: "code displayName" }, { path: "clinicId", select: "code name" }];

async function deny(req, { entityType, entityId, clinicId, reason }) {
  await logAudit(req, {
    action: "access.denied", outcome: "denied", entityType, entityId, clinicId: clinicId || null,
    details: { method: req.method, path: req.originalUrl, reason },
  });
}

// Provider role: only their own providerId. Management: clinic in scope (or provider in scope when no clinic).
async function assertCanManage(req, { provider, clinicId, entityType = "RosterTemplate", entityId }) {
  const u = req.user;
  if (u.role === "Provider") {
    if (!u.providerId || String(u.providerId) !== String(provider._id)) {
      await deny(req, { entityType, entityId: entityId || provider._id, clinicId, reason: "provider can only change own availability" });
      throw forbidden("You can only change your own availability");
    }
    return;
  }
  if (!ROLE_GROUPS.management.includes(u.role)) {
    await deny(req, { entityType, entityId, clinicId, reason: "role cannot change rosters" });
    throw forbidden();
  }
  if (clinicId) {
    await assertClinicAccess(req, clinicId, { entityType, entityId });
    return;
  }
  const allowed = allowedClinicIds(u);
  if (allowed === null) return;
  if (!(provider.clinicIds || []).map(String).some((c) => allowed.includes(c))) {
    await deny(req, { entityType, entityId: entityId || provider._id, reason: "provider outside clinic scope" });
    throw forbidden("This provider works at clinics outside your assignment");
  }
}

async function loadProvider(providerId) {
  const p = await Provider.findById(providerId).lean();
  if (!p) throw badRequest("Please check the highlighted fields", { providerId: "Provider not found" });
  return p;
}

// Shape rules for a full roster row. Throws 400 with field errors.
function checkRosterShape(r) {
  const fields = {};
  const s = parseHHMM(r.start);
  const e = parseHHMM(r.end);
  if (!(s < e)) fields.end = "End time must be after start time";
  // Field keys use the index the client sent (breaks.<i>.start / .end).
  const breaks = (r.breaks || []).map((b, i) => ({ b, i })).sort((x, y) => parseHHMM(x.b.start) - parseHHMM(y.b.start));
  breaks.forEach(({ b, i }, k) => {
    const bs = parseHHMM(b.start);
    const be = parseHHMM(b.end);
    if (!(bs < be)) fields[`breaks.${i}.end`] = "Break end must be after break start";
    else if (bs < s || be > e) fields[`breaks.${i}.start`] = `Break ${b.start}-${b.end} must be inside ${r.start}-${r.end}`;
    else if (k > 0 && bs < parseHHMM(breaks[k - 1].b.end)) fields[`breaks.${i}.start`] = "Breaks must not overlap";
  });
  if (r.effectiveFrom && r.effectiveTo && toYMD(r.effectiveTo) < toYMD(r.effectiveFrom)) {
    fields.effectiveTo = "Effective to must be on or after effective from";
  }
  if (Object.keys(fields).length) throw badRequest("Please check the highlighted fields", fields);
}

// A provider cannot have two active blocks on the same weekday that overlap in time and effective dates.
async function assertNoOverlappingBlock(r, excludeId) {
  const q = { providerId: r.providerId, weekday: r.weekday, isActive: true };
  if (excludeId) q._id = { $ne: excludeId };
  const others = await RosterTemplate.find(q).lean();
  const from = toYMD(r.effectiveFrom);
  const to = r.effectiveTo ? toYMD(r.effectiveTo) : "9999-12-31";
  const clash = others.find((o) => parseHHMM(o.start) < parseHHMM(r.end) && parseHHMM(r.start) < parseHHMM(o.end)
    && toYMD(o.effectiveFrom) <= to && from <= (o.effectiveTo ? toYMD(o.effectiveTo) : "9999-12-31"));
  if (clash) {
    throw conflict(`This overlaps an existing ${WEEKDAY_NAMES[r.weekday]} block ${clash.start}-${clash.end} for this provider`);
  }
}

async function assertRosterRefs(r, provider) {
  const fields = {};
  if (!(provider.clinicIds || []).map(String).includes(String(r.clinicId))) fields.clinicId = "Provider is not assigned to this clinic";
  if (r.serviceIds?.length) {
    const n = await Service.countDocuments({ _id: { $in: r.serviceIds } });
    if (n !== new Set(r.serviceIds.map(String)).size) fields.serviceIds = "One or more services do not exist";
  }
  if (Object.keys(fields).length) throw badRequest("Please check the highlighted fields", fields);
}

// ---------------- Exceptions (declared before /:id routes) ----------------

const exListQuery = z.object({
  providerId: objectId.optional(),
  clinicId: objectId.optional(),
  from: dateTimeInput().optional(),
  to: dateTimeInput(true).optional(),
});

router.get("/exceptions", authorize(...ROLE_GROUPS.staff), validate(exListQuery, "query"), asyncHandler(async (req, res) => {
  const { providerId, clinicId, from, to } = req.valid.query;
  const u = req.user;
  const filter = {};
  if (u.role === "Provider") {
    if (providerId && String(providerId) !== String(u.providerId)) {
      await deny(req, { entityType: "RosterException", entityId: providerId, reason: "provider can only read own exceptions" });
      throw forbidden("You can only view your own availability");
    }
    filter.providerId = u.providerId;
  } else {
    const allowed = allowedClinicIds(u);
    if (clinicId) await assertClinicAccess(req, clinicId, { entityType: "Clinic", entityId: clinicId });
    if (providerId) {
      const p = await Provider.findById(providerId).lean();
      if (!p) throw notFoundError("Provider");
      if (allowed !== null && !(p.clinicIds || []).map(String).some((c) => allowed.includes(c))) {
        await deny(req, { entityType: "Provider", entityId: providerId, reason: "provider outside clinic scope" });
        throw forbidden("This provider works at clinics outside your assignment");
      }
      filter.providerId = providerId;
    } else if (clinicId || allowed !== null) {
      const pq = clinicId ? { clinicIds: clinicId } : { clinicIds: { $in: allowed } };
      filter.providerId = { $in: (await Provider.find(pq, "_id").lean()).map((p) => p._id) };
    }
  }
  if (clinicId) filter.$or = [{ clinicId: null }, { clinicId }];
  filter.endAt = { $gt: from || dayStart(new Date()) };
  if (to) filter.startAt = { $lt: to };
  const rows = await RosterException.find(filter).populate(POPULATE).sort("startAt").limit(500).lean();
  res.json({ data: rows.map(toExceptionDTO), total: rows.length });
}));

const exCreateSchema = z.object({
  providerId: objectId,
  clinicId: objectId.nullable().optional(),
  type: z.enum(["leave", "blocked"]).default("leave"),
  startAt: dateTimeInput(),
  endAt: dateTimeInput(true),
  reason: z.string().trim().max(200).optional(),
}).refine((v) => v.endAt > v.startAt, { path: ["endAt"], message: "End must be after start" });

router.post("/exceptions", authorize(...WRITERS), validate(exCreateSchema), asyncHandler(async (req, res) => {
  const body = req.body;
  const provider = await loadProvider(body.providerId);
  await assertCanManage(req, { provider, clinicId: body.clinicId, entityType: "RosterException" });
  if (body.clinicId && !(provider.clinicIds || []).map(String).includes(String(body.clinicId))) {
    throw badRequest("Please check the highlighted fields", { clinicId: "Provider is not assigned to this clinic" });
  }
  const x = await RosterException.create({ ...body, clinicId: body.clinicId || null, createdBy: req.user._id });
  await logAudit(req, {
    action: "roster_exception.create", entityType: "RosterException", entityId: x._id, clinicId: x.clinicId || provider.clinicIds?.[0] || null,
    details: { providerId: String(provider._id), type: x.type, startAt: x.startAt, endAt: x.endAt, reason: x.reason, clinicId: x.clinicId ? String(x.clinicId) : null },
  });
  const conflicts = await flagConflicts({ providerId: provider._id, from: x.startAt, to: x.endAt, req });
  notifyLeaveChanged({ exception: x.toObject(), provider, req, action: "added" });
  const full = await RosterException.findById(x._id).populate(POPULATE).lean();
  res.status(201).json({ data: toExceptionDTO(full), conflicts });
}));

router.delete("/exceptions/:id", authorize(...WRITERS), asyncHandler(async (req, res) => {
  const x = await RosterException.findById(req.params.id).lean();
  if (!x) throw notFoundError("Exception");
  const provider = await loadProvider(x.providerId);
  await assertCanManage(req, { provider, clinicId: x.clinicId, entityType: "RosterException", entityId: x._id });
  await RosterException.deleteOne({ _id: x._id });
  await logAudit(req, {
    action: "roster_exception.delete", entityType: "RosterException", entityId: x._id, clinicId: x.clinicId || provider.clinicIds?.[0] || null,
    details: { providerId: String(x.providerId), type: x.type, startAt: x.startAt, endAt: x.endAt, reason: x.reason },
  });
  const conflicts = await flagConflicts({ providerId: provider._id, from: x.startAt, to: x.endAt, req });
  notifyLeaveChanged({ exception: x, provider, req, action: "removed" });
  res.json({ data: { _id: String(x._id), deleted: true }, conflicts });
}));

// ---------------- Roster templates ----------------

const listQuery = z.object({
  providerId: objectId.optional(),
  clinicId: objectId.optional(),
  weekday: z.coerce.number().int().min(0).max(6).optional(),
  includeInactive: z.enum(["true", "false"]).optional(),
});

router.get("/", authorize(...ROLE_GROUPS.staff), validate(listQuery, "query"), asyncHandler(async (req, res) => {
  const { providerId, clinicId, weekday, includeInactive } = req.valid.query;
  const u = req.user;
  const filter = {};
  if (u.role === "Provider") {
    if (providerId && String(providerId) !== String(u.providerId)) {
      await deny(req, { entityType: "RosterTemplate", entityId: providerId, reason: "provider can only read own roster" });
      throw forbidden("You can only view your own roster");
    }
    filter.providerId = u.providerId;
    if (clinicId) filter.clinicId = clinicId;
  } else {
    if (providerId) filter.providerId = providerId;
    if (clinicId) {
      await assertClinicAccess(req, clinicId, { entityType: "Clinic", entityId: clinicId });
      filter.clinicId = clinicId;
    } else {
      const allowed = allowedClinicIds(u);
      if (allowed !== null) filter.clinicId = { $in: allowed };
    }
  }
  if (weekday !== undefined) filter.weekday = weekday;
  if (includeInactive !== "true") filter.isActive = true;
  const rows = await RosterTemplate.find(filter).populate(POPULATE).sort({ weekday: 1, start: 1 }).lean();
  res.json({ data: rows.map(toRosterDTO), total: rows.length });
}));

router.get("/:id", authorize(...ROLE_GROUPS.staff), asyncHandler(async (req, res) => {
  const r = await RosterTemplate.findById(req.params.id).populate(POPULATE).lean();
  if (!r) throw notFoundError("Roster");
  if (req.user.role === "Provider") {
    if (String(idStr(r.providerId)) !== String(req.user.providerId)) {
      await deny(req, { entityType: "RosterTemplate", entityId: r._id, reason: "provider can only read own roster" });
      throw forbidden("You can only view your own roster");
    }
  } else {
    await assertClinicAccess(req, idStr(r.clinicId), { entityType: "RosterTemplate", entityId: r._id });
  }
  res.json({ data: toRosterDTO(r) });
}));

const breakSchema = z.object({ start: hhmm, end: hhmm, label: z.string().trim().max(40).optional() });
const rosterFields = {
  providerId: objectId,
  clinicId: objectId,
  weekday: z.coerce.number().int().min(0, "Weekday 0-6 (0 = Sunday)").max(6, "Weekday 0-6 (0 = Sunday)"),
  start: hhmm,
  end: hhmm,
  breaks: z.array(breakSchema).max(6).default([]),
  serviceIds: z.array(objectId).default([]),
  effectiveFrom: dayInput.optional(),
  effectiveTo: dayInput.nullable().optional(),
};
const createSchema = z.object(rosterFields);
const patchSchema = z.object({ ...rosterFields, isActive: z.boolean() }).partial();

router.post("/", authorize(...WRITERS), validate(createSchema), asyncHandler(async (req, res) => {
  const body = { ...req.body, effectiveFrom: req.body.effectiveFrom || dayStart(new Date()), effectiveTo: req.body.effectiveTo || null };
  const provider = await loadProvider(body.providerId);
  await assertCanManage(req, { provider, clinicId: body.clinicId });
  checkRosterShape(body);
  await assertRosterRefs(body, provider);
  await assertNoOverlappingBlock(body);
  const r = await RosterTemplate.create({ ...body, updatedBy: req.user._id });
  await logAudit(req, {
    action: "roster.create", entityType: "RosterTemplate", entityId: r._id, clinicId: r.clinicId,
    details: { providerId: String(r.providerId), weekday: r.weekday, start: r.start, end: r.end, breaks: body.breaks, effectiveFrom: r.effectiveFrom, effectiveTo: r.effectiveTo },
  });
  const conflicts = await flagConflicts({ providerId: provider._id, req });
  const full = await RosterTemplate.findById(r._id).populate(POPULATE).lean();
  res.status(201).json({ data: toRosterDTO(full), conflicts });
}));

router.patch("/:id", authorize(...WRITERS), validate(patchSchema), asyncHandler(async (req, res) => {
  const r = await RosterTemplate.findById(req.params.id);
  if (!r) throw notFoundError("Roster");
  const oldProvider = await loadProvider(r.providerId);
  await assertCanManage(req, { provider: oldProvider, clinicId: r.clinicId, entityId: r._id });
  const before = toRosterDTO(r.toObject());
  const next = { ...r.toObject(), ...req.body };
  const provider = String(next.providerId) === String(oldProvider._id) ? oldProvider : await loadProvider(next.providerId);
  if (provider !== oldProvider || String(next.clinicId) !== String(r.clinicId)) {
    await assertCanManage(req, { provider, clinicId: next.clinicId, entityId: r._id });
  }
  checkRosterShape(next);
  await assertRosterRefs(next, provider);
  if (next.isActive !== false) await assertNoOverlappingBlock(next, r._id);
  Object.assign(r, req.body, { updatedBy: req.user._id });
  await r.save();
  await logAudit(req, {
    action: "roster.update", entityType: "RosterTemplate", entityId: r._id, clinicId: r.clinicId,
    details: { before: { weekday: before.weekday, start: before.start, end: before.end, breaks: before.breaks, effectiveFrom: before.effectiveFrom, effectiveTo: before.effectiveTo, isActive: before.isActive }, changes: req.body },
  });
  const conflicts = await flagConflicts({ providerId: r.providerId, req });
  if (String(oldProvider._id) !== String(r.providerId)) {
    const more = await flagConflicts({ providerId: oldProvider._id, req });
    conflicts.flagged += more.flagged;
    conflicts.appointmentIds.push(...more.appointmentIds);
    conflicts.cleared += more.cleared;
    conflicts.clearedIds.push(...more.clearedIds);
  }
  const full = await RosterTemplate.findById(r._id).populate(POPULATE).lean();
  res.json({ data: toRosterDTO(full), conflicts });
}));

router.delete("/:id", authorize(...WRITERS), asyncHandler(async (req, res) => {
  const r = await RosterTemplate.findById(req.params.id);
  if (!r) throw notFoundError("Roster");
  const provider = await loadProvider(r.providerId);
  await assertCanManage(req, { provider, clinicId: r.clinicId, entityId: r._id });
  r.isActive = false;
  r.updatedBy = req.user._id;
  await r.save();
  await logAudit(req, {
    action: "roster.delete", entityType: "RosterTemplate", entityId: r._id, clinicId: r.clinicId,
    details: { providerId: String(r.providerId), weekday: r.weekday, start: r.start, end: r.end, soft: true },
  });
  const conflicts = await flagConflicts({ providerId: r.providerId, req });
  const full = await RosterTemplate.findById(r._id).populate(POPULATE).lean();
  res.json({ data: toRosterDTO(full), conflicts });
}));

export default router;
