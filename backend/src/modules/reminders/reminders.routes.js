// /api/v1/reminders (owner: B4). Simulated reminder queue: list, run due reminders now, retry a failed one.
// No real email/SMS is ever sent (see services/reminders.js).
import { Router } from "express";
import { z } from "zod";
import mongoose from "mongoose";
import { Reminder, Appointment, REMINDER_STATUSES } from "../../models/index.js";
import { authorize, assertClinicAccess, clinicScopeFilter, allowedClinicIds, ROLE_GROUPS } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, badRequest, notFoundError, conflict, HttpError } from "../../middleware/errors.js";
import { logAudit } from "../../utils/audit.js";
import { dayStart, addDays } from "../../utils/time.js";
import { processDueReminders, REMINDER_ACTIVE_APPOINTMENT_STATUSES } from "../../services/reminders.js";

const router = Router();
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const objectId = (label) => z.string().refine((v) => mongoose.isValidObjectId(v), `Invalid ${label}`);

const listSchema = z.object({
  status: z.string().optional(), // csv of REMINDER_STATUSES
  clinicId: objectId("clinic").optional(),
  appointmentId: objectId("appointment").optional(),
  from: z.string().regex(YMD, "Use YYYY-MM-DD").optional(),
  to: z.string().regex(YMD, "Use YYYY-MM-DD").optional(),
  sort: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
}).passthrough();

const iso = (d) => (d ? new Date(d).toISOString() : null);
const idStr = (v) => (v && typeof v === "object" && v._id !== undefined ? String(v._id) : v ? String(v) : null);

export function toReminderRow(r) {
  const appt = r.appointmentId && typeof r.appointmentId === "object" && r.appointmentId._id ? r.appointmentId : null;
  const patient = r.patientId && typeof r.patientId === "object" && r.patientId._id ? r.patientId : null;
  const clinic = r.clinicId && typeof r.clinicId === "object" && r.clinicId._id ? r.clinicId : null;
  return {
    _id: String(r._id),
    appointmentId: idStr(r.appointmentId),
    appointment: appt ? { _id: String(appt._id), refCode: appt.refCode || null, startAt: iso(appt.startAt), status: appt.status || null } : null,
    patientId: idStr(r.patientId),
    patient: patient ? { _id: String(patient._id), refCode: patient.refCode || null, alias: patient.alias || null } : null,
    clinicId: idStr(r.clinicId),
    clinic: clinic ? { _id: String(clinic._id), code: clinic.code || null, name: clinic.name || null } : null,
    channel: r.channel,
    offsetHours: r.offsetHours,
    scheduledFor: iso(r.scheduledFor),
    status: r.status,
    sentAt: iso(r.sentAt),
    failureReason: r.failureReason || null,
    message: r.message || null,
    attempts: r.attempts || 0,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
  };
}

const ROW_POPULATE = [
  { path: "appointmentId", select: "refCode startAt status" },
  { path: "patientId", select: "refCode alias" },
  { path: "clinicId", select: "code name" },
];

// GET /reminders?status&clinicId&from&to&appointmentId&page&limit&sort
router.get("/", authorize(...ROLE_GROUPS.frontDesk), validate(listSchema, "query"), asyncHandler(async (req, res) => {
  const q = req.valid.query;
  const base = { ...clinicScopeFilter(req.user) };
  if (q.clinicId) {
    await assertClinicAccess(req, q.clinicId, { entityType: "Clinic", entityId: q.clinicId });
    base.clinicId = new mongoose.Types.ObjectId(q.clinicId);
  } else if (base.clinicId) {
    base.clinicId = { $in: base.clinicId.$in.map((id) => new mongoose.Types.ObjectId(id)) };
  }
  if (q.appointmentId) base.appointmentId = new mongoose.Types.ObjectId(q.appointmentId);
  if (q.from || q.to) {
    base.scheduledFor = {};
    if (q.from) base.scheduledFor.$gte = dayStart(q.from);
    if (q.to) base.scheduledFor.$lt = addDays(dayStart(q.to), 1);
  }
  const filter = { ...base };
  if (q.status) {
    const statuses = q.status.split(",").map((s) => s.trim()).filter(Boolean);
    const bad = statuses.filter((s) => !REMINDER_STATUSES.includes(s));
    if (bad.length) throw badRequest("Unknown reminder status", { status: `Use one of: ${REMINDER_STATUSES.join(", ")}` });
    if (statuses.length) filter.status = { $in: statuses };
  }
  const page = q.page || 1;
  const limit = q.limit || 50;
  const [rows, total, counts] = await Promise.all([
    Reminder.find(filter)
      .sort({ scheduledFor: q.sort === "asc" ? 1 : -1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate(ROW_POPULATE)
      .lean(),
    Reminder.countDocuments(filter),
    Reminder.aggregate([{ $match: base }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
  ]);
  const summary = Object.fromEntries(REMINDER_STATUSES.map((s) => [s, 0]));
  for (const c of counts) if (c._id in summary) summary[c._id] = c.n;
  res.json({ data: rows.map(toReminderRow), total, page, limit, summary });
}));

// POST /reminders/run  process due reminders now (ClinicManager: own clinics only)
router.post("/run", authorize(...ROLE_GROUPS.management), asyncHandler(async (req, res) => {
  const clinicIds = allowedClinicIds(req.user); // null = all (Admin)
  const result = await processDueReminders(new Date(), clinicIds === null ? {} : { clinicIds: clinicIds.map((id) => new mongoose.Types.ObjectId(id)) });
  await logAudit(req, {
    action: "reminder.run",
    entityType: "Reminder",
    details: { ...result, scope: clinicIds === null ? "all" : clinicIds },
  });
  res.json({ data: result });
}));

// POST /reminders/:id/retry  failed -> queued (scheduledFor = now); the reminder job sends it within a minute
router.post("/:id/retry", authorize(...ROLE_GROUPS.frontDesk), asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) throw notFoundError("Reminder");
  const reminder = await Reminder.findById(id).lean();
  if (!reminder) throw notFoundError("Reminder");
  await assertClinicAccess(req, reminder.clinicId, { entityType: "Reminder", entityId: reminder._id });
  if (reminder.status !== "failed") {
    throw new HttpError(422, "INVALID_TRANSITION", "Only failed reminders can be retried.");
  }
  const appt = await Appointment.findById(reminder.appointmentId, "status startAt").lean();
  if (!appt || !REMINDER_ACTIVE_APPOINTMENT_STATUSES.includes(appt.status) || new Date(appt.startAt) <= new Date()) {
    throw new HttpError(422, "INVALID_TRANSITION", "This appointment is no longer upcoming, so the reminder cannot be retried.");
  }
  const updated = await Reminder.findOneAndUpdate(
    { _id: reminder._id, status: "failed" },
    { $set: { status: "queued", scheduledFor: new Date() }, $unset: { failureReason: 1 } },
    { new: true },
  ).populate(ROW_POPULATE).lean();
  if (!updated) throw conflict("This reminder was changed by someone else. Refresh and try again.");
  await logAudit(req, {
    action: "reminder.retry",
    entityType: "Reminder",
    entityId: reminder._id,
    clinicId: reminder.clinicId,
    details: { appointmentId: String(reminder.appointmentId), attempts: reminder.attempts, previousFailure: reminder.failureReason },
  });
  res.json({ data: toReminderRow(updated) });
}));

export default router;
