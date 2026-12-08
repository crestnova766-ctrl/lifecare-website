// /api/v1/audit (owner B6): read-only view of the append-only audit log.
// Admin sees every event; ClinicManager only events whose clinicId is one of their clinics; others 403.
// There are deliberately no update or delete routes.
import { Router } from "express";
import { z } from "zod";
import mongoose from "mongoose";
import { AuditEvent } from "../../models/index.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../middleware/errors.js";
import { authorize, allowedClinicIds, assertClinicAccess, canAccessClinic, ROLE_GROUPS } from "../../middleware/auth.js";
import { addDays, dayStart } from "../../utils/time.js";

const router = Router();
router.use(authorize(...ROLE_GROUPS.management));

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const objectId = z.string().trim().regex(/^[a-f\d]{24}$/i, "Invalid id");
const blankToUndef = (v) => (v === "" || v === null ? undefined : v);
const dateParam = z.preprocess(blankToUndef, z.string().trim().refine((v) => !Number.isNaN(Date.parse(v)), "Use a date like 2026-11-01").optional());

const listSchema = z.object({
  action: z.preprocess(blankToUndef, z.string().trim().max(80).optional()),
  outcome: z.preprocess(blankToUndef, z.enum(["success", "denied", "failure"]).optional()),
  actorUserId: z.preprocess(blankToUndef, objectId.optional()),
  clinicId: z.preprocess(blankToUndef, objectId.optional()),
  entityType: z.preprocess(blankToUndef, z.string().trim().max(60).optional()),
  entityId: z.preprocess(blankToUndef, z.string().trim().max(60).optional()),
  from: dateParam,
  to: dateParam,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const oid = (id) => new mongoose.Types.ObjectId(String(id));

// Scope: null (Admin) or a filter fragment limiting clinicId to the manager's clinics.
function scopeFilter(user) {
  const allowed = allowedClinicIds(user);
  if (allowed === null) return {};
  return { clinicId: { $in: allowed.map(oid) } };
}

function toDTO(e) {
  const actor = e.actorUserId && typeof e.actorUserId === "object" && e.actorUserId.name !== undefined ? e.actorUserId : null;
  const clinic = e.clinicId && typeof e.clinicId === "object" && e.clinicId.code !== undefined ? e.clinicId : null;
  return {
    _id: String(e._id),
    occurredAt: e.occurredAt,
    action: e.action,
    outcome: e.outcome,
    actorUserId: e.actorUserId ? String(actor ? actor._id : e.actorUserId) : null,
    actor: actor ? { _id: String(actor._id), name: actor.name, email: actor.email, role: actor.role } : null,
    actorEmail: e.actorEmail || actor?.email || null,
    actorRole: e.actorRole || actor?.role || null,
    entityType: e.entityType || null,
    entityId: e.entityId || null,
    clinicId: e.clinicId ? String(clinic ? clinic._id : e.clinicId) : null,
    clinic: clinic ? { _id: String(clinic._id), code: clinic.code, name: clinic.name } : null,
    details: e.details ?? null,
    ip: e.ip || null,
  };
}

// GET /audit -> { data: [...], total, page, limit } newest first
router.get("/", validate(listSchema, "query"), asyncHandler(async (req, res) => {
  const q = req.valid.query;
  const filter = { ...scopeFilter(req.user) };
  if (q.clinicId) {
    if (!canAccessClinic(req.user, q.clinicId)) await assertClinicAccess(req, q.clinicId, { entityType: "AuditEvent" });
    filter.clinicId = oid(q.clinicId);
  }
  if (q.action) filter.action = q.action;
  if (q.outcome) filter.outcome = q.outcome;
  if (q.actorUserId) filter.actorUserId = oid(q.actorUserId);
  if (q.entityType) filter.entityType = q.entityType;
  if (q.entityId) filter.entityId = q.entityId;
  if (q.from || q.to) {
    filter.occurredAt = {};
    // "YYYY-MM-DD" = whole local day (to inclusive); ISO instants are used as given (both inclusive).
    if (q.from) filter.occurredAt.$gte = YMD.test(q.from) ? dayStart(q.from) : new Date(q.from);
    if (q.to) {
      if (YMD.test(q.to)) filter.occurredAt.$lt = addDays(dayStart(q.to), 1);
      else filter.occurredAt.$lte = new Date(q.to);
    }
  }
  const [rows, total] = await Promise.all([
    AuditEvent.find(filter)
      .sort({ occurredAt: -1, _id: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .populate({ path: "actorUserId", select: "name email role" })
      .populate({ path: "clinicId", select: "code name" })
      .lean(),
    AuditEvent.countDocuments(filter),
  ]);
  res.json({ data: rows.map(toDTO), total, page: q.page, limit: q.limit });
}));

// GET /audit/actions -> { data: ["access.denied", "auth.login", ...] } (distinct, within scope)
router.get("/actions", asyncHandler(async (req, res) => {
  const actions = await AuditEvent.distinct("action", scopeFilter(req.user));
  res.json({ data: actions.filter(Boolean).sort() });
}));

export default router;
