// /api/v1/providers (owner B2): list/read for staff (clinic scoped), create/update for management (scoped).
import { Router } from "express";
import { z } from "zod";
import { Clinic, Provider, Service } from "../../models/index.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, badRequest, forbidden, notFoundError } from "../../middleware/errors.js";
import { allowedClinicIds, assertClinicAccess, authorize, ROLE_GROUPS } from "../../middleware/auth.js";
import { logAudit } from "../../utils/audit.js";

const router = Router();
const objectId = z.string().trim().regex(/^[a-f\d]{24}$/i, "Invalid id");
const boolish = z.enum(["true", "false", "all"]).optional();

const PROVIDER_POPULATE = [
  { path: "clinicIds", select: "code name" },
  { path: "serviceIds", select: "code name durationMin color isActive" },
];

export function toProviderDTO(p) {
  const id = (v) => (v && v._id ? String(v._id) : String(v));
  const clinics = (p.clinicIds || []).filter((c) => c && c._id && c.code);
  const services = (p.serviceIds || []).filter((s) => s && s._id && s.code);
  return {
    _id: String(p._id),
    code: p.code,
    displayName: p.displayName,
    specialty: p.specialty || "",
    clinicIds: (p.clinicIds || []).map(id),
    serviceIds: (p.serviceIds || []).map(id),
    clinics: clinics.map((c) => ({ _id: String(c._id), code: c.code, name: c.name })),
    services: services.map((s) => ({ _id: String(s._id), code: s.code, name: s.name, durationMin: s.durationMin, color: s.color, isActive: s.isActive })),
    userId: p.userId ? String(p.userId) : null,
    isActive: p.isActive !== false,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

// Non-admins see a provider when it works at one of their clinics.
async function assertProviderVisible(req, provider) {
  const allowed = allowedClinicIds(req.user);
  if (allowed === null) return;
  const ids = (provider.clinicIds || []).map((c) => (c && c._id ? String(c._id) : String(c)));
  if (ids.some((c) => allowed.includes(c))) return;
  await logAudit(req, {
    action: "access.denied", outcome: "denied", entityType: "Provider", entityId: provider._id,
    details: { method: req.method, path: req.originalUrl, reason: "provider outside clinic scope" },
  });
  throw forbidden("This provider works at clinics outside your assignment");
}

async function assertRefsExist({ clinicIds, serviceIds }) {
  const fields = {};
  if (clinicIds?.length && (await Clinic.countDocuments({ _id: { $in: clinicIds } })) !== new Set(clinicIds).size) {
    fields.clinicIds = "One or more clinics do not exist";
  }
  if (serviceIds?.length && (await Service.countDocuments({ _id: { $in: serviceIds } })) !== new Set(serviceIds).size) {
    fields.serviceIds = "One or more services do not exist";
  }
  if (Object.keys(fields).length) throw badRequest("Please check the highlighted fields", fields);
}

const listQuery = z.object({
  clinicId: objectId.optional(),
  serviceId: objectId.optional(),
  active: boolish,
  q: z.string().trim().max(80).optional(),
});

router.get("/", authorize(...ROLE_GROUPS.staff), validate(listQuery, "query"), asyncHandler(async (req, res) => {
  const { clinicId, serviceId, active, q } = req.valid.query;
  const and = [];
  if (clinicId) {
    await assertClinicAccess(req, clinicId, { entityType: "Clinic", entityId: clinicId });
    and.push({ clinicIds: clinicId });
  } else {
    const allowed = allowedClinicIds(req.user);
    if (allowed !== null) and.push({ clinicIds: { $in: allowed } });
  }
  if (serviceId) and.push({ $or: [{ serviceIds: serviceId }, { serviceIds: { $size: 0 } }] });
  if (active === "true") and.push({ isActive: true });
  if (active === "false") and.push({ isActive: false });
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    and.push({ $or: [{ displayName: rx }, { code: rx }, { specialty: rx }] });
  }
  const filter = and.length ? { $and: and } : {};
  const rows = await Provider.find(filter).populate(PROVIDER_POPULATE).sort("displayName").lean();
  res.json({ data: rows.map(toProviderDTO), total: rows.length });
}));

router.get("/:id", authorize(...ROLE_GROUPS.staff), asyncHandler(async (req, res) => {
  const p = await Provider.findById(req.params.id).populate(PROVIDER_POPULATE).lean();
  if (!p) throw notFoundError("Provider");
  await assertProviderVisible(req, p);
  res.json({ data: toProviderDTO(p) });
}));

const createSchema = z.object({
  code: z.string().trim().min(2, "Code is required").max(20).toUpperCase(),
  displayName: z.string().trim().min(2, "Name is required").max(80),
  specialty: z.string().trim().max(80).optional(),
  clinicIds: z.array(objectId).min(1, "Assign at least one clinic"),
  serviceIds: z.array(objectId).default([]),
  isActive: z.boolean().optional(),
});
const patchSchema = createSchema.partial().refine((v) => Object.keys(v).length > 0, "Nothing to update");

router.post("/", authorize(...ROLE_GROUPS.management), validate(createSchema), asyncHandler(async (req, res) => {
  const body = req.body;
  for (const c of body.clinicIds) await assertClinicAccess(req, c, { entityType: "Clinic", entityId: c });
  await assertRefsExist(body);
  const p = await Provider.create(body);
  await logAudit(req, {
    action: "provider.create", entityType: "Provider", entityId: p._id, clinicId: body.clinicIds[0],
    details: { code: p.code, displayName: p.displayName, clinicIds: body.clinicIds, serviceIds: body.serviceIds },
  });
  const full = await Provider.findById(p._id).populate(PROVIDER_POPULATE).lean();
  res.status(201).json({ data: toProviderDTO(full) });
}));

router.patch("/:id", authorize(...ROLE_GROUPS.management), validate(patchSchema), asyncHandler(async (req, res) => {
  const p = await Provider.findById(req.params.id);
  if (!p) throw notFoundError("Provider");
  await assertProviderVisible(req, p);
  const body = { ...req.body };
  const allowed = allowedClinicIds(req.user);
  if (body.clinicIds) {
    for (const c of body.clinicIds) await assertClinicAccess(req, c, { entityType: "Provider", entityId: p._id });
    if (allowed !== null) {
      // A ClinicManager only changes assignments inside their clinics; other clinics are kept.
      const kept = p.clinicIds.map(String).filter((c) => !allowed.includes(c));
      body.clinicIds = [...new Set([...kept, ...body.clinicIds])];
    }
    if (!body.clinicIds.length) throw badRequest("Please check the highlighted fields", { clinicIds: "Assign at least one clinic" });
  }
  await assertRefsExist(body);
  const before = { displayName: p.displayName, specialty: p.specialty, clinicIds: p.clinicIds.map(String), serviceIds: p.serviceIds.map(String), isActive: p.isActive };
  Object.assign(p, body);
  await p.save();
  await logAudit(req, {
    action: "provider.update", entityType: "Provider", entityId: p._id, clinicId: p.clinicIds[0] || null,
    details: { before, changes: req.body },
  });
  const full = await Provider.findById(p._id).populate(PROVIDER_POPULATE).lean();
  res.json({ data: toProviderDTO(full) });
}));

export default router;
