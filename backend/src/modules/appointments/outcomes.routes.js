// /api/v1/appointments/:id/{check-in,seen,attend,no-show,events} (owner: B4).
// Mounted at /appointments after B3's appointments router; only the routes below live here.
// Every status change: conditional update on the expected status (409 CONFLICT if it changed meanwhile),
// an AppointmentEvent row and an audit row. Outcomes release nothing: the time has already been used.
import { Router } from "express";
import { z } from "zod";
import mongoose from "mongoose";
import { Appointment, AppointmentEvent } from "../../models/index.js";
import { authorize, assertClinicAccess, ROLE_GROUPS } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, HttpError, notFoundError, conflict } from "../../middleware/errors.js";
import { logAudit, recordAppointmentEvent } from "../../utils/audit.js";
import { APPOINTMENT_POPULATE, toAppointmentDTO } from "../../services/appointmentDto.js";
import { cancelRemindersForAppointment } from "../../services/reminders.js";
import { notifyNoShow } from "../../services/notificationEvents.js";
import { sendPortalAppointmentEmail } from "../../services/customerEmails.js";
import { maskEmail } from "../../services/customerAccounts.js";

const router = Router();
const frontDesk = authorize(...ROLE_GROUPS.frontDesk);

const invalidTransition = (message) => new HttpError(422, "INVALID_TRANSITION", message);

const STATUS_LABEL = {
  booked: "booked",
  checked_in: "checked in",
  attended: "attended",
  cancelled: "cancelled",
  late_cancelled: "late cancelled",
  no_show: "no-show",
  rescheduled: "rescheduled",
};

// Load the appointment and enforce clinic scope (403 + audit when outside the user's clinics).
async function loadScoped(req) {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) throw notFoundError("Appointment");
  const appt = await Appointment.findById(id).lean();
  if (!appt) throw notFoundError("Appointment");
  await assertClinicAccess(req, appt.clinicId, { entityType: "Appointment", entityId: appt._id });
  return appt;
}

// Atomic status change guarded on the status we validated against.
async function applyChange(req, appt, { toStatus, set, extraFilter = {}, reason, action, meta }) {
  const updated = await Appointment.findOneAndUpdate(
    { _id: appt._id, status: appt.status, ...extraFilter },
    { $set: { status: toStatus, ...set } },
    { new: true },
  ).lean();
  if (!updated) {
    throw conflict("This appointment was changed by someone else. Refresh and try again.");
  }
  await recordAppointmentEvent({ appointmentId: appt._id, fromStatus: appt.status, toStatus, req, reason, meta });
  await logAudit(req, {
    action,
    entityType: "Appointment",
    entityId: appt._id,
    clinicId: appt.clinicId,
    details: { refCode: appt.refCode, fromStatus: appt.status, toStatus, ...(reason ? { reason } : {}), ...(meta || {}) },
  });
  return updated;
}

async function respondDTO(res, id) {
  const doc = await Appointment.findById(id).populate(APPOINTMENT_POPULATE).lean();
  res.json({ data: toAppointmentDTO(doc) });
}

const reasonSchema = z.object({
  reason: z.string().trim().max(200, "Keep the reason under 200 characters").optional(),
}).passthrough();

const attendSchema = z.object({
  overrideReason: z.string().trim().max(200, "Keep the reason under 200 characters").optional(),
  notifyPatient: z.boolean().optional(), // send the patient a thank-you email (portal patients only); default no
}).passthrough();

// POST /:id/check-in  booked -> checked_in (early arrival allowed)
router.post("/:id/check-in", frontDesk, validate(reasonSchema), asyncHandler(async (req, res) => {
  const appt = await loadScoped(req);
  if (appt.status !== "booked") {
    throw invalidTransition(`Only booked appointments can be checked in. This appointment is ${STATUS_LABEL[appt.status] || appt.status}.`);
  }
  const now = new Date();
  await applyChange(req, appt, {
    toStatus: "checked_in",
    set: { arrivedAt: now },
    reason: req.body.reason || undefined,
    action: "appointment.check_in",
    meta: { arrivedAt: now.toISOString() },
  });
  await respondDTO(res, appt._id);
}));

// POST /:id/seen  checked_in only; records seenAt, status stays checked_in
router.post("/:id/seen", frontDesk, validate(reasonSchema), asyncHandler(async (req, res) => {
  const appt = await loadScoped(req);
  if (appt.status !== "checked_in") {
    throw invalidTransition(`Only checked-in patients can be marked as seen. This appointment is ${STATUS_LABEL[appt.status] || appt.status}.`);
  }
  if (appt.seenAt) throw invalidTransition("This patient has already been marked as seen.");
  const now = new Date();
  await applyChange(req, appt, {
    toStatus: "checked_in",
    set: { seenAt: now },
    extraFilter: { seenAt: null },
    reason: req.body.reason || "seen",
    action: "appointment.seen",
    meta: { seenAt: now.toISOString() },
  });
  await respondDTO(res, appt._id);
}));

// POST /:id/attend {overrideReason?}  booked|checked_in -> attended; before start needs an override reason
router.post("/:id/attend", frontDesk, validate(attendSchema), asyncHandler(async (req, res) => {
  const appt = await loadScoped(req);
  if (!["booked", "checked_in"].includes(appt.status)) {
    throw invalidTransition(`Only booked or checked-in appointments can be marked attended. This appointment is ${STATUS_LABEL[appt.status] || appt.status}.`);
  }
  const now = new Date();
  const overrideReason = req.body.overrideReason || "";
  const early = now < new Date(appt.startAt);
  if (early && overrideReason.length < 5) {
    throw new HttpError(
      422,
      "OVERRIDE_REQUIRED",
      "This appointment has not started yet. Enter an override reason to mark it attended.",
      overrideReason ? { overrideReason: "Enter at least 5 characters" } : undefined,
    );
  }
  await applyChange(req, appt, {
    toStatus: "attended",
    set: { completedAt: now, ...(early ? { attendedOverrideReason: overrideReason } : {}) },
    reason: early ? overrideReason : undefined,
    action: early ? "appointment.attend_override" : "appointment.attend",
    meta: early ? { override: true, startAt: new Date(appt.startAt).toISOString() } : undefined,
  });
  // Any reminder still queued is pointless now.
  await cancelRemindersForAppointment(appt._id, { reason: "Appointment already attended" }).catch(() => {});
  if (req.body.notifyPatient === true) {
    await sendPortalAppointmentEmail({ appointmentId: appt._id, kind: "attended" }).catch((err) => console.error("[outcomes] thank-you email failed", err.message));
  }
  await respondDTO(res, appt._id);
}));

// POST /:id/email-patient  Staff choose to email the patient about this appointment (portal patients only).
// The email matches the current status: booked -> confirmation (or "moved" after a reschedule), attended -> thank you,
// cancelled -> cancellation. Front desk within clinic scope; providers for their own appointments.
const EMAIL_KIND = { booked: "booked", checked_in: "booked", attended: "attended", cancelled: "cancelled", late_cancelled: "cancelled" };
router.post("/:id/email-patient", authorize(...ROLE_GROUPS.staff), asyncHandler(async (req, res) => {
  const appt = await Appointment.findById(mongoose.isValidObjectId(req.params.id) ? req.params.id : null).lean();
  if (!appt) throw notFoundError("Appointment");
  if (req.user.role === "Provider") {
    if (!req.user.providerId || String(req.user.providerId) !== String(appt.providerId)) {
      await logAudit(req, { action: "access.denied", outcome: "denied", entityType: "Appointment", entityId: appt._id, clinicId: appt.clinicId, details: { reason: "not your appointment" } });
      throw new HttpError(403, "FORBIDDEN", "You can only email patients about your own appointments");
    }
  } else {
    await assertClinicAccess(req, appt.clinicId, { entityType: "Appointment", entityId: appt._id });
  }
  let kind = EMAIL_KIND[appt.status];
  if (!kind) throw new HttpError(422, "NO_EMAIL_FOR_STATUS", "There is no patient email for this appointment's status.");
  if (kind === "booked" && appt.rescheduledFromId) kind = "rescheduled";
  const msg = await sendPortalAppointmentEmail({ appointmentId: appt._id, kind });
  if (!msg) throw new HttpError(422, "NO_PORTAL_EMAIL", "This patient does not use the patient portal, so there is no email address to write to.");
  await logAudit(req, { action: "appointment.email_patient", entityType: "Appointment", entityId: appt._id, clinicId: appt.clinicId, details: { refCode: appt.refCode, kind, status: msg.status } });
  res.json({ data: { kind, sentTo: maskEmail(msg.to), status: msg.status } });
}));

// POST /:id/no-show {reason?}  booked only, and only once the scheduled start has passed
router.post("/:id/no-show", frontDesk, validate(reasonSchema), asyncHandler(async (req, res) => {
  const appt = await loadScoped(req);
  if (appt.status !== "booked") {
    throw invalidTransition(`Only booked appointments can be marked as no-show. This appointment is ${STATUS_LABEL[appt.status] || appt.status}.`);
  }
  if (new Date() < new Date(appt.startAt)) {
    throw invalidTransition("A no-show can only be recorded after the scheduled start");
  }
  await applyChange(req, appt, {
    toStatus: "no_show",
    set: {},
    reason: req.body.reason || undefined,
    action: "appointment.no_show",
  });
  await cancelRemindersForAppointment(appt._id, { reason: "Appointment marked as no-show" }).catch(() => {});
  notifyNoShow(appt._id, req);
  await respondDTO(res, appt._id);
}));

// GET /:id/events  status history, oldest first, with actor name + role
router.get("/:id/events", frontDesk, asyncHandler(async (req, res) => {
  const appt = await loadScoped(req);
  const events = await AppointmentEvent.find({ appointmentId: appt._id })
    .sort({ occurredAt: 1, _id: 1 })
    .populate({ path: "actorUserId", select: "name role" })
    .lean();
  const data = events.map((e) => ({
    _id: String(e._id),
    appointmentId: String(e.appointmentId),
    fromStatus: e.fromStatus || null,
    toStatus: e.toStatus,
    reason: e.reason || null,
    meta: e.meta || null,
    occurredAt: e.occurredAt ? new Date(e.occurredAt).toISOString() : null,
    actor: e.actorUserId
      ? { _id: String(e.actorUserId._id), name: e.actorUserId.name || null, role: e.actorUserId.role || e.actorRole || null }
      : (e.actorRole === "Customer" ? { _id: null, name: "Patient (online)", role: "Customer" }
        : e.actorRole ? { _id: null, name: "System", role: e.actorRole } : { _id: null, name: "System", role: null }),
  }));
  res.json({ data, total: data.length });
}));

export default router;
