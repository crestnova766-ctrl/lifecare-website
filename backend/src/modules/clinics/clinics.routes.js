// /api/v1/clinics: clinic master data (opening hours, services offered).
// Read: any staff (non-Admin only their own clinics). Create: Admin. Update: Admin, or ClinicManager for own clinic (limited fields).
import { Router } from "express";
import { z } from "zod";
import { Clinic, Service } from "../../models/index.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, badRequest, forbidden, notFoundError, HttpError } from "../../middleware/errors.js";
import { authorize, assertClinicAccess, clinicScopeFilter, ROLE_GROUPS } from "../../middleware/auth.js";
import { logAudit } from "../../utils/audit.js";

const router = Router();

const OBJECT_ID = /^[a-f\d]{24}$/i;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const objectId = z.string().regex(OBJECT_ID, "Invalid id");
const blankToUndef = (v) => (v === "" ? undefined : v);
const opt = (schema) => z.preprocess(blankToUndef, schema.optional());
const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

router.param("id", (req, res, next, id) => (OBJECT_ID.test(id) ? next() : next(notFoundError("Clinic"))));

// Same error shape as validate(): 400 VALIDATION_ERROR with field messages.
function parseBody(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    const fields = {};
    for (const issue of result.error.issues) fields[issue.path.join(".") || "_"] = issue.message;
    throw badRequest("Please check the highlighted fields", fields);
  }
  return result.data;
}

const openingHoursRule = z.array(z.object({
  weekday: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.number({ required_error: "Choose a weekday", invalid_type_error: "Choose a weekday" }).int().min(0, "Weekday is 0 (Sun) to 6 (Sat)").max(6, "Weekday is 0 (Sun) to 6 (Sat)")),
  open: z.string().regex(HHMM, "Use HH:MM"),
  close: z.string().regex(HHMM, "Use HH:MM"),
}).refine((h) => toMin(h.open) < toMin(h.close), { message: "Opening time must be before closing time", path: ["close"] }))
  .max(7)
  .superRefine((rows, ctx) => {
    const seen = new Set();
    rows.forEach((r, i) => {
      if (seen.has(r.weekday)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Only one entry per weekday", path: [i, "weekday"] });
      seen.add(r.weekday);
    });
  });

const codeRule = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,19}$/, "Use 2-20 letters, digits, - or _");
const nameRule = z.string().trim().min(2, "Name is too short").max(120);
const addressRule = z.string().trim().max(200);
const phoneRule = z.string().trim().max(30).regex(/^[0-9+\-() ]*$/, "Use digits, spaces, +, - or ()");
const serviceIdsRule = z.array(objectId).max(100);

const createSchema = z.object({
  code: codeRule,
  name: nameRule,
  address: opt(addressRule),
  phone: opt(phoneRule),
  openingHours: openingHoursRule.default([]),
  serviceIds: serviceIdsRule.default([]),
  isActive: z.boolean().optional(),
});

const managerPatchSchema = z.object({
  name: opt(nameRule),
  address: addressRule.optional(),
  phone: phoneRule.optional(),
  openingHours: openingHoursRule.optional(),
  serviceIds: serviceIdsRule.optional(),
});
const adminPatchSchema = managerPatchSchema.extend({
  code: opt(codeRule),
  isActive: z.boolean().optional(),
});

const sortHours = (rows) => [...rows].sort((a, b) => a.weekday - b.weekday || toMin(a.open) - toMin(b.open));

async function assertServicesExist(serviceIds) {
  const ids = [...new Set(serviceIds.map(String))];
  if (!ids.length) return ids;
  const found = await Service.countDocuments({ _id: { $in: ids } });
  if (found !== ids.length) throw badRequest("One or more services do not exist", { serviceIds: "One or more services do not exist" });
  return ids;
}

const POPULATE_SERVICES = { path: "serviceIds", select: "code name durationMin color isActive" };

export function clinicDTO(c) {
  const services = (c.serviceIds || []).filter((s) => s && typeof s === "object" && s.code);
  return {
    _id: String(c._id),
    code: c.code,
    name: c.name,
    address: c.address || "",
    phone: c.phone || "",
    openingHours: (c.openingHours || []).map((h) => ({ weekday: h.weekday, open: h.open, close: h.close })),
    serviceIds: (c.serviceIds || []).map((s) => String(s?._id || s)),
    services: services.map((s) => ({ _id: String(s._id), code: s.code, name: s.name, durationMin: s.durationMin, color: s.color, isActive: s.isActive })),
    isActive: c.isActive !== false,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

const snapshot = (c) => ({
  code: c.code,
  name: c.name,
  address: c.address || "",
  phone: c.phone || "",
  openingHours: (c.openingHours || []).map((h) => ({ weekday: h.weekday, open: h.open, close: h.close })),
  serviceIds: (c.serviceIds || []).map((s) => String(s?._id || s)),
  isActive: c.isActive !== false,
});

// ---------- list / read ----------
const listQuery = z.object({ active: opt(z.enum(["true", "false", "all"])) });

router.get("/", authorize(...ROLE_GROUPS.staff), validate(listQuery, "query"), asyncHandler(async (req, res) => {
  const filter = { ...clinicScopeFilter(req.user, "_id") };
  if (req.valid.query.active === "true") filter.isActive = true;
  if (req.valid.query.active === "false") filter.isActive = false;
  const rows = await Clinic.find(filter).sort({ code: 1 }).populate(POPULATE_SERVICES).lean();
  res.json({ data: rows.map(clinicDTO), total: rows.length });
}));

router.get("/:id", authorize(...ROLE_GROUPS.staff), asyncHandler(async (req, res) => {
  await assertClinicAccess(req, req.params.id, { entityType: "Clinic", entityId: req.params.id });
  const clinic = await Clinic.findById(req.params.id).populate(POPULATE_SERVICES).lean();
  if (!clinic) throw notFoundError("Clinic");
  res.json({ data: clinicDTO(clinic) });
}));

// ---------- create (Admin) ----------
router.post("/", authorize("Admin"), validate(createSchema), asyncHandler(async (req, res) => {
  const body = req.body;
  if (await Clinic.exists({ code: body.code })) {
    throw new HttpError(409, "DUPLICATE", "A clinic with this code already exists", { code: "A clinic with this code already exists" });
  }
  const serviceIds = await assertServicesExist(body.serviceIds);
  const clinic = await Clinic.create({ ...body, openingHours: sortHours(body.openingHours), serviceIds });
  await logAudit(req, {
    action: "clinic.create",
    entityType: "Clinic",
    entityId: clinic._id,
    clinicId: clinic._id,
    details: { after: snapshot(clinic) },
  });
  const out = await Clinic.findById(clinic._id).populate(POPULATE_SERVICES).lean();
  res.status(201).json({ data: clinicDTO(out) });
}));

// ---------- update (Admin any; ClinicManager own clinic, limited fields) ----------
// Scope is checked before the body is validated so an out-of-scope request is always 403 (+ audit).
router.patch("/:id", authorize(...ROLE_GROUPS.management), asyncHandler(async (req, res) => {
  await assertClinicAccess(req, req.params.id, { entityType: "Clinic", entityId: req.params.id });
  const clinic = await Clinic.findById(req.params.id);
  if (!clinic) throw notFoundError("Clinic");
  const isAdmin = req.user.role === "Admin";

  if (!isAdmin) {
    // Managers may resend the whole clinic object; only reject real attempts to change admin-only fields.
    const raw = req.body || {};
    const codeChange = raw.code !== undefined && String(raw.code).trim().toUpperCase() !== clinic.code;
    const activeChange = raw.isActive !== undefined && Boolean(raw.isActive) !== (clinic.isActive !== false);
    if (codeChange || activeChange) {
      await logAudit(req, {
        action: "access.denied",
        outcome: "denied",
        entityType: "Clinic",
        entityId: clinic._id,
        clinicId: clinic._id,
        details: { method: req.method, path: req.originalUrl, reason: "admin-only clinic field", fields: [codeChange && "code", activeChange && "isActive"].filter(Boolean) },
      });
      throw forbidden("Only an administrator can change the clinic code or active status");
    }
  }
  const body = parseBody(isAdmin ? adminPatchSchema : managerPatchSchema, req.body);

  if (body.code && body.code !== clinic.code && await Clinic.exists({ code: body.code, _id: { $ne: clinic._id } })) {
    throw new HttpError(409, "DUPLICATE", "A clinic with this code already exists", { code: "A clinic with this code already exists" });
  }
  if (body.serviceIds) body.serviceIds = await assertServicesExist(body.serviceIds);
  if (body.openingHours) body.openingHours = sortHours(body.openingHours);

  const before = snapshot(clinic);
  for (const [k, v] of Object.entries(body)) {
    if (v !== undefined) clinic.set(k, v);
  }
  await clinic.save();
  const after = snapshot(clinic);
  const changed = Object.keys(after).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
  await logAudit(req, {
    action: "clinic.update",
    entityType: "Clinic",
    entityId: clinic._id,
    clinicId: clinic._id,
    details: {
      changed,
      before: Object.fromEntries(changed.map((k) => [k, before[k]])),
      after: Object.fromEntries(changed.map((k) => [k, after[k]])),
    },
  });
  const out = await Clinic.findById(clinic._id).populate(POPULATE_SERVICES).lean();
  res.json({ data: clinicDTO(out) });
}));

export default router;
