// /api/v1/services: bookable service types and their durations. Read: staff. Write: Admin, ClinicManager.
import { Router } from "express";
import { z } from "zod";
import { Service, Clinic } from "../../models/index.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, notFoundError, HttpError } from "../../middleware/errors.js";
import { authorize, ROLE_GROUPS } from "../../middleware/auth.js";
import { logAudit } from "../../utils/audit.js";

const router = Router();

const OBJECT_ID = /^[a-f\d]{24}$/i;
const objectId = z.string().regex(OBJECT_ID, "Invalid id");
const blankToUndef = (v) => (v === "" ? undefined : v);
const opt = (schema) => z.preprocess(blankToUndef, schema.optional());

router.param("id", (req, res, next, id) => (OBJECT_ID.test(id) ? next() : next(notFoundError("Service"))));

const codeRule = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,19}$/, "Use 2-20 letters, digits, - or _");
const nameRule = z.string().trim().min(2, "Name is too short").max(80);
const durationRule = z.coerce.number({ invalid_type_error: "Enter a duration in minutes" })
  .int("Use whole minutes")
  .min(5, "Minimum 5 minutes")
  .max(240, "Maximum 240 minutes")
  .refine((n) => n % 5 === 0, "Use a multiple of 5 minutes");
const colorRule = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #2E7D32");

const createSchema = z.object({
  code: codeRule,
  name: nameRule,
  durationMin: durationRule,
  color: opt(colorRule),
  isActive: z.boolean().optional(),
});
const patchSchema = z.object({
  code: opt(codeRule),
  name: opt(nameRule),
  durationMin: opt(durationRule),
  color: opt(colorRule),
  isActive: z.boolean().optional(),
});

export const serviceDTO = (s) => ({
  _id: String(s._id),
  code: s.code,
  name: s.name,
  durationMin: s.durationMin,
  color: s.color,
  isActive: s.isActive !== false,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
});
const snapshot = (s) => ({ code: s.code, name: s.name, durationMin: s.durationMin, color: s.color, isActive: s.isActive !== false });

// GET /services?active=true&clinicId=<id> (clinicId: only services offered at that clinic)
const listQuery = z.object({
  active: opt(z.enum(["true", "false", "all"])),
  clinicId: opt(objectId),
});

router.get("/", authorize(...ROLE_GROUPS.staff), validate(listQuery, "query"), asyncHandler(async (req, res) => {
  const { active, clinicId } = req.valid.query;
  const filter = {};
  if (active === "true") filter.isActive = true;
  if (active === "false") filter.isActive = false;
  if (clinicId) {
    const clinic = await Clinic.findById(clinicId, "serviceIds").lean();
    if (!clinic) throw notFoundError("Clinic");
    filter._id = { $in: clinic.serviceIds || [] };
  }
  const rows = await Service.find(filter).sort({ name: 1 }).lean();
  res.json({ data: rows.map(serviceDTO), total: rows.length });
}));

router.get("/:id", authorize(...ROLE_GROUPS.staff), asyncHandler(async (req, res) => {
  const svc = await Service.findById(req.params.id).lean();
  if (!svc) throw notFoundError("Service");
  res.json({ data: serviceDTO(svc) });
}));

const duplicate = () => new HttpError(409, "DUPLICATE", "A service with this code already exists", { code: "A service with this code already exists" });

router.post("/", authorize(...ROLE_GROUPS.management), validate(createSchema), asyncHandler(async (req, res) => {
  if (await Service.exists({ code: req.body.code })) throw duplicate();
  const svc = await Service.create(req.body);
  await logAudit(req, { action: "service.create", entityType: "Service", entityId: svc._id, details: { after: snapshot(svc) } });
  res.status(201).json({ data: serviceDTO(svc) });
}));

router.patch("/:id", authorize(...ROLE_GROUPS.management), validate(patchSchema), asyncHandler(async (req, res) => {
  const svc = await Service.findById(req.params.id);
  if (!svc) throw notFoundError("Service");
  const body = req.body;
  if (body.code && body.code !== svc.code && await Service.exists({ code: body.code, _id: { $ne: svc._id } })) throw duplicate();
  const before = snapshot(svc);
  for (const [k, v] of Object.entries(body)) if (v !== undefined) svc.set(k, v);
  await svc.save();
  const after = snapshot(svc);
  const changed = Object.keys(after).filter((k) => before[k] !== after[k]);
  await logAudit(req, {
    action: "service.update",
    entityType: "Service",
    entityId: svc._id,
    details: { changed, before, after },
  });
  res.json({ data: serviceDTO(svc) });
}));

export default router;
