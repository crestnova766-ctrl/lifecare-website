// /api/v1/scenarios (owner B6): capacity what-if scenarios. Admin + ClinicManager only, clinic scoped.
// Every result is labelled "Estimate - not a verified clinical improvement."; overbooking is "Simulation only".
import { Router } from "express";
import { z } from "zod";
import mongoose from "mongoose";
import { Scenario, Clinic } from "../../models/index.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, notFoundError, badRequest } from "../../middleware/errors.js";
import { authorize, assertClinicAccess, allowedClinicIds, canAccessClinic, ROLE_GROUPS } from "../../middleware/auth.js";
import { logAudit } from "../../utils/audit.js";
import { toYMD } from "../../utils/time.js";
import { runScenario, SCENARIO_LABEL, SIMULATION_LABEL, computeDeltas } from "../../services/scenarioEngine.js";

const router = Router();
router.use(authorize(...ROLE_GROUPS.management));

const objectId = z.string().trim().regex(/^[a-f\d]{24}$/i, "Invalid id");
const dateStr = z.string().trim().refine((v) => !Number.isNaN(Date.parse(v)), "Use a date like 2026-08-01");
const pct = (max) => z.preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.number().min(0, "Must be 0 or more").max(max, `Must be ${max} or less`).optional());

const assumptionsSchema = z.object({
  reminderCoveragePct: pct(100),
  appointmentLengthByService: z.record(
    z.coerce.number().int("Whole minutes only").min(5, "At least 5 minutes").max(240, "At most 240 minutes")
      .refine((v) => v % 5 === 0, "Use multiples of 5 minutes"),
  ).optional().default({}),
  reservedSlotsPct: pct(50),
  overbookingPct: pct(20),
}).default({});

const previewSchema = z.object({
  clinicId: z.preprocess((v) => (v === "" || v === "all" ? null : v), objectId.nullable().optional()),
  baselineFrom: dateStr,
  baselineTo: dateStr,
  assumptions: assumptionsSchema,
}).refine((b) => new Date(b.baselineFrom) <= new Date(b.baselineTo), { message: "Baseline start must be on or before its end", path: ["baselineTo"] })
  .refine((b) => (new Date(b.baselineTo) - new Date(b.baselineFrom)) / 86400000 <= 400, { message: "Baseline period can be at most 400 days", path: ["baselineFrom"] });

const saveSchema = z.object({ name: z.string().trim().min(2, "Give the scenario a name").max(120, "At most 120 characters") }).passthrough();

// Strip a time component from an ISO date so the engine always works on whole local days.
const ymdOf = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : toYMD(new Date(v)));

async function scopeFor(req, clinicId) {
  if (clinicId) {
    const clinic = await Clinic.findById(clinicId, "code name").lean();
    if (!clinic) throw notFoundError("Clinic");
    await assertClinicAccess(req, clinicId, { entityType: "Scenario" });
    return [String(clinicId)];
  }
  return allowedClinicIds(req.user); // null = all clinics (Admin)
}

async function computePreview(req) {
  const { clinicId = null, baselineFrom, baselineTo, assumptions } = req.body;
  const clinicIds = await scopeFor(req, clinicId);
  const out = await runScenario({ clinicIds, baselineFrom: ymdOf(baselineFrom), baselineTo: ymdOf(baselineTo), assumptions });
  return { ...out, clinicId: clinicId || null };
}

async function toDTO(s) {
  const doc = s.toObject ? s.toObject({ flattenMaps: true }) : s;
  const clinic = doc.clinicId && doc.clinicId.code !== undefined ? doc.clinicId : null;
  const creator = doc.createdBy && doc.createdBy.name !== undefined ? doc.createdBy : null;
  const assumptions = { ...(doc.assumptions || {}) };
  if (assumptions.appointmentLengthByService instanceof Map) assumptions.appointmentLengthByService = Object.fromEntries(assumptions.appointmentLengthByService);
  const results = doc.results || {};
  const metrics = results.metrics || results;
  const simulationOnly = (doc.assumptions?.overbookingPct || 0) > 0;
  return {
    _id: String(doc._id),
    name: doc.name,
    clinicId: doc.clinicId ? String(clinic ? clinic._id : doc.clinicId) : null,
    clinic: clinic ? { _id: String(clinic._id), code: clinic.code, name: clinic.name } : null,
    baselineFrom: doc.baselineFrom ? toYMD(doc.baselineFrom) : null, // inclusive local days, same as preview
    baselineTo: doc.baselineTo ? toYMD(doc.baselineTo) : null,
    assumptions,
    baseline: doc.baseline,
    results: metrics,
    deltas: results.deltas || (doc.baseline ? computeDeltas(doc.baseline, metrics) : {}),
    notes: results.notes || [],
    label: doc.label || SCENARIO_LABEL,
    simulationOnly,
    ...(simulationOnly ? { simulationLabel: SIMULATION_LABEL } : {}),
    createdBy: creator ? { _id: String(creator._id), name: creator.name } : doc.createdBy ? { _id: String(doc.createdBy), name: null } : null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

const POPULATE = [{ path: "clinicId", select: "code name" }, { path: "createdBy", select: "name" }];

// Who may read a saved scenario: Admin all; ClinicManager scenarios of their clinics, plus their own.
function scenarioFilter(user) {
  const allowed = allowedClinicIds(user);
  if (allowed === null) return {};
  return { $or: [{ clinicId: { $in: allowed.map((id) => new mongoose.Types.ObjectId(id)) } }, { createdBy: user._id }] };
}

// POST /scenarios/preview -> { data: { baseline, results, deltas, label, simulationOnly, ... } }
router.post("/preview", validate(previewSchema), asyncHandler(async (req, res) => {
  const data = await computePreview(req);
  res.json({ data });
}));

// POST /scenarios -> saves the computed scenario (audit scenario.create)
router.post("/", validate(saveSchema), asyncHandler(async (req, res) => {
  const parsed = previewSchema.safeParse(req.body);
  if (!parsed.success) {
    const fields = {};
    for (const issue of parsed.error.issues) fields[issue.path.join(".") || "_"] = issue.message;
    throw badRequest("Please check the highlighted fields", fields);
  }
  req.body = { ...parsed.data, name: req.body.name };
  const out = await computePreview(req);
  const scenario = await Scenario.create({
    name: req.body.name,
    clinicId: out.clinicId,
    baselineFrom: new Date(`${out.baselineFrom}T00:00:00`),
    baselineTo: new Date(`${out.baselineTo}T00:00:00`),
    assumptions: out.assumptions,
    baseline: out.baseline,
    results: { metrics: out.results, deltas: out.deltas, notes: out.notes },
    label: SCENARIO_LABEL,
    createdBy: req.user._id,
  });
  await logAudit(req, {
    action: "scenario.create",
    entityType: "Scenario",
    entityId: scenario._id,
    clinicId: out.clinicId,
    details: { name: scenario.name, baselineFrom: out.baselineFrom, baselineTo: out.baselineTo, assumptions: out.assumptions, simulationOnly: out.simulationOnly },
  });
  const saved = await Scenario.findById(scenario._id).populate(POPULATE).lean({ flattenMaps: true });
  res.status(201).json({ data: await toDTO(saved) });
}));

// GET /scenarios?clinicId&page&limit -> newest first, scoped
const listSchema = z.object({
  clinicId: objectId.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
router.get("/", validate(listSchema, "query"), asyncHandler(async (req, res) => {
  const { clinicId, page, limit } = req.valid.query;
  const filter = { ...scenarioFilter(req.user) };
  if (clinicId) {
    if (!canAccessClinic(req.user, clinicId)) await assertClinicAccess(req, clinicId, { entityType: "Scenario" });
    filter.clinicId = clinicId;
  }
  const [rows, total] = await Promise.all([
    Scenario.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate(POPULATE).lean({ flattenMaps: true }),
    Scenario.countDocuments(filter),
  ]);
  res.json({ data: await Promise.all(rows.map(toDTO)), total });
}));

// GET /scenarios/:id
router.get("/:id", asyncHandler(async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) throw notFoundError("Scenario");
  const s = await Scenario.findById(req.params.id).populate(POPULATE).lean({ flattenMaps: true });
  if (!s) throw notFoundError("Scenario");
  const ownClinic = s.clinicId && canAccessClinic(req.user, s.clinicId._id || s.clinicId);
  const own = String(s.createdBy?._id || s.createdBy) === String(req.user._id);
  if (allowedClinicIds(req.user) !== null && !ownClinic && !own) {
    await assertClinicAccess(req, s.clinicId?._id || s.clinicId || null, { entityType: "Scenario", entityId: s._id });
  }
  res.json({ data: await toDTO(s) });
}));

export default router;
