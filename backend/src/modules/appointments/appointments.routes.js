// /api/v1/appointments (owner: B3): list, detail, book, reschedule, cancel.
// NOTE: outcomes.routes.js (B4) is mounted on the same path AFTER this router, so this router must not
// use router-level middleware or a catch-all: every check is per route.
import { Router } from "express";
import { z } from "zod";
import mongoose from "mongoose";
import { Appointment, AppointmentEvent, APPOINTMENT_STATUSES } from "../../models/index.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, badRequest, notFoundError, forbidden } from "../../middleware/errors.js";
import { authorize, assertClinicAccess, clinicScopeFilter, ROLE_GROUPS } from "../../middleware/auth.js";
import { logAudit } from "../../utils/audit.js";
import { dayStart, addDays } from "../../utils/time.js";
import { APPOINTMENT_POPULATE, toAppointmentDTO } from "../../services/appointmentDto.js";
import { bookAppointment, rescheduleAppointment, cancelAppointment } from "../../services/booking.js";

const router = Router();

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const dateLike = z.string().trim().refine((s) => !Number.isNaN(new Date(YMD.test(s) ? `${s}T00:00:00` : s).getTime()), "Invalid date");

const listSchema = z.object({
  clinicId: objectId.optional(),
  providerId: objectId.optional(),
  patientId: objectId.optional(),
  status: z.string().trim().optional().refine(
    (s) => !s || s.split(",").map((x) => x.trim()).filter(Boolean).every((x) => APPOINTMENT_STATUSES.includes(x)),
    `Status must be one of: ${APPOINTMENT_STATUSES.join(", ")}`,
  ),
  date: z.string().regex(YMD, "Use YYYY-MM-DD").optional(),
  from: dateLike.optional(),
  to: dateLike.optional(),
  needsReassignment: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
  sort: z.enum(["asc", "desc"]).optional(),
});

const bookSchema = z.object({
  clinicId: objectId,
  providerId: objectId,
  serviceId: objectId,
  patientId: objectId,
  startAt: z.coerce.date({ errorMap: () => ({ message: "Choose a valid start time" }) }),
  notes: z.string().trim().max(200, "Notes are limited to 200 characters").optional(),
});

const rescheduleSchema = z.object({
  startAt: z.coerce.date({ errorMap: () => ({ message: "Choose a valid start time" }) }),
  providerId: z.preprocess((v) => (v === "" || v === null ? undefined : v), objectId.optional()),
  reason: z.string().trim().max(200, "Reason is limited to 200 characters").optional(),
  notifyPatient: z.boolean().optional(), // email the patient (portal patients only); default yes
});

const cancelSchema = z.object({
  reasonCode: z.string().trim().min(1, "Choose a cancellation reason").max(40),
  note: z.string().trim().max(200, "Note is limited to 200 characters").optional(),
  notifyPatient: z.boolean().optional(), // email the patient (portal patients only); default yes
});

// "YYYY-MM-DD" = local day start; anything else parsed as a date-time.
const parseFrom = (s) => (YMD.test(s) ? dayStart(s) : new Date(s));
const parseTo = (s) => (YMD.test(s) ? addDays(dayStart(s), 1) : new Date(s)); // whole "to" day included

router.get("/", authorize(...ROLE_GROUPS.staff), validate(listSchema, "query"), asyncHandler(async (req, res) => {
  const q = req.valid.query;
  const user = req.user;
  const filter = {};

  if (user.role === "Provider") {
    // Providers see only their own appointments (any clinic they work at).
    if (!user.providerId) return res.json({ data: [], total: 0, page: q.page, limit: q.limit });
    filter.providerId = user.providerId;
    if (q.clinicId) filter.clinicId = q.clinicId;
  } else {
    if (q.clinicId) {
      await assertClinicAccess(req, q.clinicId, { entityType: "Clinic", entityId: q.clinicId });
      filter.clinicId = q.clinicId;
    } else {
      Object.assign(filter, clinicScopeFilter(user));
    }
    if (q.providerId) filter.providerId = q.providerId;
  }
  if (q.patientId) filter.patientId = q.patientId;
  if (q.status) filter.status = { $in: q.status.split(",").map((s) => s.trim()).filter(Boolean) };
  if (q.needsReassignment === "true") filter.needsReassignment = true;
  else if (q.needsReassignment === "false") filter.needsReassignment = { $ne: true };

  const range = {};
  if (q.date) {
    range.$gte = dayStart(q.date);
    range.$lt = addDays(dayStart(q.date), 1);
  }
  if (q.from) {
    const f = parseFrom(q.from);
    if (!range.$gte || f > range.$gte) range.$gte = f;
  }
  if (q.to) {
    const t = parseTo(q.to);
    if (!range.$lt || t < range.$lt) range.$lt = t;
  }
  if (range.$gte && range.$lt && range.$gte >= range.$lt) {
    throw badRequest("Please check the highlighted fields", { to: "End date must be after start date" });
  }
  if (Object.keys(range).length) filter.startAt = range;

  const direction = q.sort === "desc" ? -1 : 1;
  const [rows, total] = await Promise.all([
    Appointment.find(filter)
      .sort({ startAt: direction, _id: 1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .populate(APPOINTMENT_POPULATE)
      .lean(),
    Appointment.countDocuments(filter),
  ]);
  const minimalPatient = user.role === "Provider";
  res.json({ data: rows.map((a) => toAppointmentDTO(a, { minimalPatient })), total, page: q.page, limit: q.limit });
}));

router.get("/:id", authorize(...ROLE_GROUPS.staff), asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw notFoundError("Appointment");
  const appt = await Appointment.findById(req.params.id).populate(APPOINTMENT_POPULATE).lean();
  if (!appt) throw notFoundError("Appointment");
  const user = req.user;
  if (user.role === "Provider") {
    const providerId = appt.providerId?._id || appt.providerId;
    if (!user.providerId || String(providerId) !== String(user.providerId)) {
      await logAudit(req, {
        action: "access.denied",
        outcome: "denied",
        entityType: "Appointment",
        entityId: appt._id,
        clinicId: appt.clinicId?._id || appt.clinicId,
        details: { method: req.method, path: req.originalUrl, reason: "not the provider's appointment" },
      });
      throw forbidden("This appointment belongs to another provider");
    }
  } else {
    await assertClinicAccess(req, appt.clinicId?._id || appt.clinicId, { entityType: "Appointment", entityId: appt._id });
  }
  const events = await AppointmentEvent.find({ appointmentId: appt._id })
    .sort({ occurredAt: 1, _id: 1 })
    .populate("actorUserId", "name role")
    .lean();
  res.json({
    data: {
      ...toAppointmentDTO(appt, { minimalPatient: user.role === "Provider" }),
      events: events.map((e) => ({
        _id: String(e._id),
        fromStatus: e.fromStatus || null,
        toStatus: e.toStatus,
        actor: e.actorUserId ? { _id: String(e.actorUserId._id || e.actorUserId), name: e.actorUserId.name || null } : null,
        actorName: e.actorUserId?.name || null,
        actorRole: e.actorRole || null,
        reason: e.reason || null,
        meta: e.meta || null,
        occurredAt: e.occurredAt ? new Date(e.occurredAt).toISOString() : null,
      })),
    },
  });
}));

router.post("/", authorize(...ROLE_GROUPS.frontDesk), validate(bookSchema), asyncHandler(async (req, res) => {
  const dto = await bookAppointment({ req, ...req.body });
  res.status(201).json({ data: dto });
}));

router.post("/:id/reschedule", authorize(...ROLE_GROUPS.frontDesk), validate(rescheduleSchema), asyncHandler(async (req, res) => {
  const dto = await rescheduleAppointment({ req, id: req.params.id, ...req.body });
  res.json({ data: dto });
}));

router.post("/:id/cancel", authorize(...ROLE_GROUPS.frontDesk), validate(cancelSchema), asyncHandler(async (req, res) => {
  const dto = await cancelAppointment({ req, id: req.params.id, ...req.body });
  res.json({ data: dto });
}));

export default router;
