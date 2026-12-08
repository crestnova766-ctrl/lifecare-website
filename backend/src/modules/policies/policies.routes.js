// /api/v1/policies: booking/cancellation/reminder policy. One global doc plus sparse per-clinic overrides.
// A clinic override stores only the fields it overrides; omitted fields inherit the global value (see services/policy.js).
import { Router } from "express";
import { z } from "zod";
import { Policy, Clinic, REMINDER_CHANNELS } from "../../models/index.js";
import { asyncHandler, badRequest, notFoundError } from "../../middleware/errors.js";
import { authorize, assertClinicAccess, clinicScopeFilter, ROLE_GROUPS } from "../../middleware/auth.js";
import { logAudit } from "../../utils/audit.js";
import { getPolicy, DEFAULT_POLICY } from "../../services/policy.js";
import { notifyPolicyUpdated } from "../../services/notificationEvents.js";

// Field names whose value differs between two policy snapshots.
const changedFields = (before = {}, after = {}) => POLICY_FIELDS.filter((f) => JSON.stringify(before?.[f] ?? null) !== JSON.stringify(after?.[f] ?? null));

const router = Router();

const OBJECT_ID = /^[a-f\d]{24}$/i;
// Editable fields. slotGranularityMin is fixed at 5 and not editable.
export const POLICY_FIELDS = ["lateCancelWindowHours", "reminderOffsetsHours", "bookingHorizonDays", "noShowGraceMinutes", "defaultReminderChannel"];

const intRange = (min, max, unit) => z.coerce.number({ invalid_type_error: `Enter a number of ${unit}` })
  .int(`Use whole ${unit}`)
  .min(min, `Minimum ${min} ${unit}`)
  .max(max, `Maximum ${max} ${unit}`);

const offsetsRule = z.array(intRange(1, 168, "hours"))
  .min(1, "Add at least one reminder")
  .max(3, "At most 3 reminders")
  .refine((a) => new Set(a).size === a.length, "Reminder offsets must be different")
  .transform((a) => [...a].sort((x, y) => y - x));

const RULES = {
  lateCancelWindowHours: intRange(0, 168, "hours"),
  reminderOffsetsHours: offsetsRule,
  bookingHorizonDays: intRange(1, 365, "days"),
  noShowGraceMinutes: intRange(0, 240, "minutes"),
  defaultReminderChannel: z.enum(REMINDER_CHANNELS, { errorMap: () => ({ message: `Use ${REMINDER_CHANNELS.join(" or ")}` }) }),
};

// Blank ("" or null) is treated as "not provided" (z.coerce would otherwise turn it into 0).
const inherit = (v) => (v === "" || v === null ? undefined : v);
// Global: every field optional (omitted or blank = keep current value).
const globalSchema = z.object(Object.fromEntries(POLICY_FIELDS.map((f) => [f, z.preprocess(inherit, RULES[f].optional())])));
// Clinic: the body is the full override set; omitted, null or "" = inherit from global.
const clinicSchema = z.object(Object.fromEntries(POLICY_FIELDS.map((f) => [f, z.preprocess(inherit, RULES[f].optional())])));

function parseBody(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    const fields = {};
    for (const issue of result.error.issues) fields[issue.path.join(".") || "_"] = issue.message;
    throw badRequest("Please check the highlighted fields", fields);
  }
  return result.data;
}

const pick = (doc) => Object.fromEntries(POLICY_FIELDS.filter((f) => doc?.[f] !== undefined && doc?.[f] !== null).map((f) => [f, doc[f]]));

function policyDTO(doc) {
  return {
    _id: doc?._id ? String(doc._id) : null,
    clinicId: doc?.clinicId ? String(doc.clinicId) : null,
    ...DEFAULT_POLICY,
    ...pick(doc),
    updatedAt: doc?.updatedAt || null,
    updatedBy: doc?.updatedBy ? String(doc.updatedBy) : null,
  };
}

// Read the global doc; create it with defaults only when missing (no write on a normal read).
async function ensureGlobal() {
  const existing = await Policy.findOne({ clinicId: null }).lean();
  if (existing) return existing;
  return Policy.findOneAndUpdate(
    { clinicId: null },
    { $setOnInsert: { clinicId: null } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
}

function clinicEntry(clinic, override, globalDto) {
  const overrides = pick(override);
  const effective = { ...DEFAULT_POLICY };
  for (const f of Object.keys(DEFAULT_POLICY)) if (globalDto[f] !== undefined && globalDto[f] !== null) effective[f] = globalDto[f];
  Object.assign(effective, overrides);
  return {
    clinicId: String(clinic._id),
    clinic: { _id: String(clinic._id), code: clinic.code, name: clinic.name },
    overrides,
    effective,
    updatedAt: override?.updatedAt || null,
    updatedBy: override?.updatedBy ? String(override.updatedBy) : null,
  };
}

// GET /policies -> { data: { global, clinics: [{clinicId, clinic:{_id,code,name}, overrides, effective, updatedAt, updatedBy}] } }
router.get("/", authorize(...ROLE_GROUPS.management), asyncHandler(async (req, res) => {
  const global = policyDTO(await ensureGlobal());
  const clinics = await Clinic.find(clinicScopeFilter(req.user, "_id"), "code name").sort({ code: 1 }).lean();
  const overrides = await Policy.find({ clinicId: { $in: clinics.map((c) => c._id) } }).lean();
  const byClinic = new Map(overrides.map((o) => [String(o.clinicId), o]));
  res.json({ data: { global, clinics: clinics.map((c) => clinicEntry(c, byClinic.get(String(c._id)), global)) } });
}));

// GET /policies/effective?clinicId= -> { data: policy } (global when clinicId omitted)
router.get("/effective", authorize(...ROLE_GROUPS.staff), asyncHandler(async (req, res) => {
  const clinicId = typeof req.query.clinicId === "string" && req.query.clinicId !== "" ? req.query.clinicId : null;
  if (clinicId) {
    if (!OBJECT_ID.test(clinicId)) throw badRequest("Invalid clinic id", { clinicId: "Invalid id" });
    await assertClinicAccess(req, clinicId, { entityType: "Policy", entityId: clinicId });
  }
  const policy = await getPolicy(clinicId);
  res.json({ data: { clinicId, ...policy } });
}));

// PUT /policies/global (Admin): provided fields replace the global values.
router.put("/global", authorize("Admin"), asyncHandler(async (req, res) => {
  const body = parseBody(globalSchema, req.body);
  const beforeDoc = await ensureGlobal();
  const set = { ...pick(body), updatedBy: req.user._id };
  const doc = await Policy.findOneAndUpdate({ clinicId: null }, { $set: set }, { new: true, runValidators: true }).lean();
  const before = pick(policyDTO(beforeDoc));
  const after = pick(policyDTO(doc));
  await logAudit(req, {
    action: "policy.update",
    entityType: "Policy",
    entityId: doc._id,
    details: { scope: "global", before, after },
  });
  const changedGlobal = changedFields(before, after);
  if (changedGlobal.length) notifyPolicyUpdated({ clinic: null, req, changed: changedGlobal });
  res.json({ data: policyDTO(doc) });
}));

// PUT /policies/clinic/:clinicId (Admin, or ClinicManager for own clinic): body = full override set.
router.put("/clinic/:clinicId", authorize(...ROLE_GROUPS.management), asyncHandler(async (req, res) => {
  const { clinicId } = req.params;
  if (!OBJECT_ID.test(clinicId)) throw notFoundError("Clinic");
  await assertClinicAccess(req, clinicId, { entityType: "Policy", entityId: clinicId });
  const clinic = await Clinic.findById(clinicId, "code name").lean();
  if (!clinic) throw notFoundError("Clinic");
  const body = parseBody(clinicSchema, req.body);

  const existing = await Policy.findOne({ clinicId }).lean();
  const before = pick(existing);
  const set = pick(body);
  const unset = Object.fromEntries(POLICY_FIELDS.filter((f) => set[f] === undefined).map((f) => [f, 1]));
  let doc = null;
  if (Object.keys(set).length === 0) {
    await Policy.deleteOne({ clinicId }); // no overrides left: clinic inherits everything
  } else {
    doc = await Policy.findOneAndUpdate(
      { clinicId },
      { $set: { ...set, updatedBy: req.user._id }, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: false },
    ).lean();
  }
  await logAudit(req, {
    action: "policy.update",
    entityType: "Policy",
    entityId: doc?._id || existing?._id || clinicId,
    clinicId,
    details: { scope: "clinic", clinicCode: clinic.code, before, after: pick(doc) },
  });
  const changedClinic = changedFields(before, pick(doc));
  if (changedClinic.length) notifyPolicyUpdated({ clinic, req, changed: changedClinic });
  const global = policyDTO(await ensureGlobal());
  res.json({ data: clinicEntry(clinic, doc, global) });
}));

export default router;
