// /api/v1/unmet-requests (owner: B3): demand that could not be booked (feeds capacity planning).
// Front desk + management (Admin, ClinicManager, Receptionist), clinic scoped.
import { Router } from "express";
import { z } from "zod";
import { UnmetRequest, Service, Provider, Clinic } from "../../models/index.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, badRequest, notFoundError } from "../../middleware/errors.js";
import { authorize, assertClinicAccess, clinicScopeFilter, ROLE_GROUPS } from "../../middleware/auth.js";
import { logAudit } from "../../utils/audit.js";
import { notifyUnmet } from "../../services/notificationEvents.js";
import { dayStart, addDays } from "../../utils/time.js";

const router = Router();
router.use(authorize(...ROLE_GROUPS.frontDesk));

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const dateLike = z.string().trim().refine((s) => !Number.isNaN(new Date(YMD.test(s) ? `${s}T00:00:00` : s).getTime()), "Invalid date");
const REASONS = ["no_slot", "provider_unavailable", "outside_hours", "other"];

const createSchema = z.object({
  clinicId: objectId,
  serviceId: objectId,
  providerId: z.preprocess((v) => (v === "" || v === null ? undefined : v), objectId.optional()),
  requestedDate: dateLike,
  reason: z.enum(REASONS).default("no_slot"),
  note: z.string().trim().max(200, "Note is limited to 200 characters").optional(),
});

const listSchema = z.object({
  clinicId: objectId.optional(),
  serviceId: objectId.optional(),
  from: dateLike.optional(),
  to: dateLike.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

const parseDay = (s) => (YMD.test(s) ? dayStart(s) : new Date(s));

function toUnmetDTO(u) {
  const ref = (v, fields) => {
    if (!v) return null;
    const out = { _id: String(v._id || v) };
    for (const f of fields) out[f] = v[f] ?? null;
    return out;
  };
  return {
    _id: String(u._id),
    clinic: ref(u.clinicId, ["code", "name"]),
    service: ref(u.serviceId, ["code", "name"]),
    provider: ref(u.providerId, ["code", "displayName"]),
    requestedDate: u.requestedDate ? new Date(u.requestedDate).toISOString() : null,
    reason: u.reason,
    note: u.note || null,
    createdBy: u.createdBy ? { _id: String(u.createdBy._id || u.createdBy), name: u.createdBy.name || null } : null,
    createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : null,
  };
}

const POPULATE = [
  { path: "clinicId", select: "code name" },
  { path: "serviceId", select: "code name" },
  { path: "providerId", select: "code displayName" },
  { path: "createdBy", select: "name" },
];

router.post("/", validate(createSchema), asyncHandler(async (req, res) => {
  const b = req.body;
  await assertClinicAccess(req, b.clinicId, { entityType: "Clinic", entityId: b.clinicId });
  if (!(await Clinic.exists({ _id: b.clinicId }))) throw notFoundError("Clinic");
  if (!(await Service.exists({ _id: b.serviceId }))) throw badRequest("Please check the highlighted fields", { serviceId: "Unknown service" });
  if (b.providerId && !(await Provider.exists({ _id: b.providerId }))) {
    throw badRequest("Please check the highlighted fields", { providerId: "Unknown provider" });
  }
  const created = await UnmetRequest.create({
    clinicId: b.clinicId,
    serviceId: b.serviceId,
    providerId: b.providerId || undefined,
    requestedDate: parseDay(b.requestedDate),
    reason: b.reason,
    note: b.note || undefined,
    createdBy: req.user._id,
  });
  await logAudit(req, {
    action: "unmet.create",
    entityType: "UnmetRequest",
    entityId: created._id,
    clinicId: b.clinicId,
    details: { serviceId: b.serviceId, providerId: b.providerId, requestedDate: b.requestedDate, reason: b.reason },
  });
  const out = await UnmetRequest.findById(created._id).populate(POPULATE).lean();
  notifyUnmet({ ...out, clinic: out.clinicId, service: out.serviceId, clinicId: out.clinicId?._id || b.clinicId }, req);
  res.status(201).json({ data: toUnmetDTO(out) });
}));

router.get("/", validate(listSchema, "query"), asyncHandler(async (req, res) => {
  const q = req.valid.query;
  const filter = {};
  if (q.clinicId) {
    await assertClinicAccess(req, q.clinicId, { entityType: "Clinic", entityId: q.clinicId });
    filter.clinicId = q.clinicId;
  } else {
    Object.assign(filter, clinicScopeFilter(req.user));
  }
  if (q.serviceId) filter.serviceId = q.serviceId;
  const range = {};
  if (q.from) range.$gte = parseDay(q.from);
  if (q.to) range.$lt = YMD.test(q.to) ? addDays(dayStart(q.to), 1) : new Date(q.to);
  if (Object.keys(range).length) filter.requestedDate = range;
  const [rows, total] = await Promise.all([
    UnmetRequest.find(filter).sort({ requestedDate: -1, _id: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).populate(POPULATE).lean(),
    UnmetRequest.countDocuments(filter),
  ]);
  res.json({ data: rows.map(toUnmetDTO), total, page: q.page, limit: q.limit });
}));

export default router;
