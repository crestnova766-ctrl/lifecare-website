// /api/v1/patients (owner: B3). Fictional patient references only: refCode + alias + simulated contact.
// Front desk + management only; Provider gets 403. Appointment history is filtered to the caller's clinics.
import { Router } from "express";
import { z } from "zod";
import mongoose from "mongoose";
import { Patient, Appointment, Clinic, REMINDER_CHANNELS } from "../../models/index.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, badRequest, notFoundError, conflict } from "../../middleware/errors.js";
import { authorize, clinicScopeFilter, ROLE_GROUPS } from "../../middleware/auth.js";
import { logAudit } from "../../utils/audit.js";
import { APPOINTMENT_POPULATE, toAppointmentDTO } from "../../services/appointmentDto.js";

const router = Router();
router.use(authorize(...ROLE_GROUPS.frontDesk));

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const emptyToNull = (v) => (typeof v === "string" && v.trim() === "" ? null : v);
const optionalEmail = z.preprocess(emptyToNull, z.string().trim().toLowerCase().email("Enter a valid email").max(120).nullable().optional());
const optionalPhone = z.preprocess(emptyToNull, z.string().trim().max(30, "Phone is too long").nullable().optional());
const optionalClinic = z.preprocess(emptyToNull, objectId.nullable().optional());

const listSchema = z.object({
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  active: z.enum(["true", "false", "all"]).optional(),
});

const createSchema = z.object({
  refCode: z.preprocess(emptyToNull, z.string().trim().toUpperCase().regex(/^PT-\d{4,6}$/, "Use the format PT-0001").nullable().optional()),
  alias: z.string().trim().min(1, "Enter an alias").max(80, "Alias is too long"),
  simEmail: optionalEmail,
  simPhone: optionalPhone,
  preferredChannel: z.enum(REMINDER_CHANNELS).optional(),
  reminderOptIn: z.boolean().optional(),
  homeClinicId: optionalClinic,
});

const updateSchema = z.object({
  alias: z.string().trim().min(1, "Enter an alias").max(80, "Alias is too long").optional(),
  simEmail: optionalEmail,
  simPhone: optionalPhone,
  preferredChannel: z.enum(REMINDER_CHANNELS).optional(),
  reminderOptIn: z.boolean().optional(),
  homeClinicId: optionalClinic,
  isActive: z.boolean().optional(),
});

export function toPatientDTO(p) {
  if (!p) return null;
  const home = p.homeClinicId && typeof p.homeClinicId === "object" && p.homeClinicId.code !== undefined ? p.homeClinicId : null;
  return {
    _id: String(p._id),
    refCode: p.refCode,
    alias: p.alias,
    simEmail: p.simEmail || "",
    simPhone: p.simPhone || "",
    preferredChannel: p.preferredChannel || "email_sim",
    reminderOptIn: p.reminderOptIn !== false,
    homeClinicId: p.homeClinicId ? String(p.homeClinicId._id || p.homeClinicId) : null,
    homeClinic: home ? { _id: String(home._id), code: home.code, name: home.name } : null,
    isActive: p.isActive !== false,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export async function nextPatientRef() {
  const [row] = await Patient.aggregate([
    { $match: { refCode: { $regex: /^PT-\d+$/ } } },
    { $project: { n: { $toInt: { $substrCP: ["$refCode", 3, 10] } } } },
    { $group: { _id: null, max: { $max: "$n" } } },
  ]);
  const next = (row?.max || 0) + 1;
  return `PT-${String(next).padStart(4, "0")}`;
}

async function assertClinicExists(clinicId) {
  if (clinicId && !(await Clinic.exists({ _id: clinicId }))) {
    throw badRequest("Please check the highlighted fields", { homeClinicId: "Unknown clinic" });
  }
}

const isDup = (err) => err?.code === 11000;

router.get("/", validate(listSchema, "query"), asyncHandler(async (req, res) => {
  const { q, page, limit, active } = req.valid.query;
  const filter = {};
  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ refCode: rx }, { alias: rx }];
  }
  if (active === "true") filter.isActive = { $ne: false };
  else if (active === "false") filter.isActive = false;
  const [rows, total] = await Promise.all([
    Patient.find(filter).sort({ refCode: 1 }).skip((page - 1) * limit).limit(limit).populate("homeClinicId", "code name").lean(),
    Patient.countDocuments(filter),
  ]);
  res.json({ data: rows.map(toPatientDTO), total, page, limit });
}));

router.post("/", validate(createSchema), asyncHandler(async (req, res) => {
  const body = req.body;
  await assertClinicExists(body.homeClinicId);
  const doc = {
    alias: body.alias,
    simEmail: body.simEmail || undefined,
    simPhone: body.simPhone || undefined,
    preferredChannel: body.preferredChannel,
    reminderOptIn: body.reminderOptIn,
    homeClinicId: body.homeClinicId || undefined,
    createdBy: req.user._id,
  };
  let created = null;
  if (body.refCode) {
    try {
      created = await Patient.create({ ...doc, refCode: body.refCode });
    } catch (err) {
      if (isDup(err)) throw conflict(`Reference ${body.refCode} is already in use`, "DUPLICATE");
      throw err;
    }
  } else {
    for (let attempt = 0; attempt < 5 && !created; attempt += 1) {
      try {
        created = await Patient.create({ ...doc, refCode: await nextPatientRef() });
      } catch (err) {
        if (!isDup(err)) throw err;
      }
    }
    if (!created) throw conflict("Could not allocate a patient reference. Please try again.", "DUPLICATE");
  }
  await logAudit(req, {
    action: "patient.create",
    entityType: "Patient",
    entityId: created._id,
    clinicId: created.homeClinicId || null,
    details: { refCode: created.refCode },
  });
  const out = await Patient.findById(created._id).populate("homeClinicId", "code name").lean();
  res.status(201).json({ data: toPatientDTO(out) });
}));

router.get("/:id", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw notFoundError("Patient");
  const patient = await Patient.findById(req.params.id).populate("homeClinicId", "code name").lean();
  if (!patient) throw notFoundError("Patient");
  const appts = await Appointment.find({ patientId: patient._id, ...clinicScopeFilter(req.user) })
    .sort({ startAt: -1 })
    .limit(20)
    .populate(APPOINTMENT_POPULATE)
    .lean();
  res.json({ data: { ...toPatientDTO(patient), appointments: appts.map((a) => toAppointmentDTO(a)) } });
}));

router.patch("/:id", validate(updateSchema), asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw notFoundError("Patient");
  const patient = await Patient.findById(req.params.id);
  if (!patient) throw notFoundError("Patient");
  const body = req.body;
  await assertClinicExists(body.homeClinicId);
  const changed = [];
  for (const [k, v] of Object.entries(body)) {
    if (v === undefined) continue;
    patient[k] = v === null ? undefined : v;
    changed.push(k);
  }
  if (!changed.length) throw badRequest("Nothing to update");
  await patient.save();
  await logAudit(req, {
    action: "patient.update",
    entityType: "Patient",
    entityId: patient._id,
    clinicId: patient.homeClinicId || null,
    details: { refCode: patient.refCode, fields: changed },
  });
  const out = await Patient.findById(patient._id).populate("homeClinicId", "code name").lean();
  res.json({ data: toPatientDTO(out) });
}));

export default router;
