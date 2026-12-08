// Booking service (owner: B3): book, reschedule and cancel with double-booking protection.
// Double-booking guard: every active appointment owns one SlotLock per 5-minute tick, written in the
// same MongoDB transaction as the appointment. The unique (providerId, tick) index rejects any overlap,
// so two parallel requests for the same provider time can never both commit.
import mongoose from "mongoose";
import {
  Appointment, SlotLock, Patient, Service, Clinic, Provider, CancellationReason, ACTIVE_STATUSES,
} from "../models/index.js";
import { assertClinicAccess } from "../middleware/auth.js";
import { HttpError, badRequest, notFoundError, conflict } from "../middleware/errors.js";
import { ticksBetween, addMinutes } from "../utils/time.js";
import { logAudit, recordAppointmentEvent } from "../utils/audit.js";
import { getPolicy } from "./policy.js";
import { APPOINTMENT_POPULATE, toAppointmentDTO } from "./appointmentDto.js";
import { scheduleRemindersForAppointment, cancelRemindersForAppointment } from "./reminders.js";
import { validateSlot } from "./slots.js";
import { notifyAppointment } from "./notificationEvents.js";

const SLOT_TAKEN_MESSAGE = "That time was just booked by someone else. Pick another slot.";
export const slotTaken = () => new HttpError(409, "SLOT_TAKEN", SLOT_TAKEN_MESSAGE);
const invalidTransition = (message) => new HttpError(422, "INVALID_TRANSITION", message);

const isObjectId = (v) => mongoose.isValidObjectId(v) && /^[a-f\d]{24}$/i.test(String(v));

function hasLabel(err, label) {
  if (!err) return false;
  if (typeof err.hasErrorLabel === "function" && err.hasErrorLabel(label)) return true;
  const labels = err.errorLabels || err.errorLabelSet;
  if (Array.isArray(labels)) return labels.includes(label);
  if (labels instanceof Set) return labels.has(label);
  return false;
}

// Map Mongo write/transaction errors to API errors.
export function mapBookingError(err) {
  if (!err || err instanceof HttpError) return err;
  const code = err.code ?? err.cause?.code;
  if (code === 11000) {
    if (err.keyPattern?.refCode || /refCode/.test(String(err.message))) {
      return conflict("Could not allocate an appointment reference. Please try again.");
    }
    return slotTaken();
  }
  // 112 WriteConflict, 251 NoSuchTransaction, 244 TransactionTooOld / transient labels.
  if (code === 112 || code === 251 || hasLabel(err, "TransientTransactionError")) return slotTaken();
  return err;
}

// Next "AP-000123" reference. Atomic counter that never goes below the highest existing code
// (so seeded data and later runs never collide).
export async function nextAppointmentRef() {
  const last = await Appointment.findOne({ refCode: /^AP-\d{6}$/ }).sort({ refCode: -1 }).select("refCode").lean();
  const floor = last ? Number(last.refCode.slice(3)) : 0;
  for (let attempt = 0; ; attempt += 1) {
    try {
      const res = await mongoose.connection.collection("lc_counters").findOneAndUpdate(
        { _id: "appointmentRef" },
        [{ $set: { seq: { $add: [{ $max: [{ $ifNull: ["$seq", 0] }, floor] }, 1] } } }],
        { upsert: true, returnDocument: "after" },
      );
      const doc = res && Object.prototype.hasOwnProperty.call(res, "value") && res.ok !== undefined ? res.value : res;
      return `AP-${String(doc.seq).padStart(6, "0")}`;
    } catch (err) {
      // Two first-ever upserts can race on the counter _id; the loser simply retries.
      if (err?.code !== 11000 || attempt >= 3) throw err;
    }
  }
}

async function hasOverlap({ providerId, startAt, endAt, excludeAppointmentId }) {
  const filter = {
    providerId,
    status: { $in: ACTIVE_STATUSES },
    startAt: { $lt: endAt },
    endAt: { $gt: startAt },
  };
  if (excludeAppointmentId) filter._id = { $ne: excludeAppointmentId };
  return !!(await Appointment.exists(filter));
}

// validateSlot (B2) gives the human 422 reasons. If it fails because the time is now taken, answer 409.
async function checkSlot({ clinicId, providerId, serviceId, startAt, endAt, excludeAppointmentId }) {
  try {
    await validateSlot({ clinicId, providerId, serviceId, startAt, endAt, excludeAppointmentId });
  } catch (err) {
    if (await hasOverlap({ providerId, startAt, endAt, excludeAppointmentId })) throw slotTaken();
    throw err;
  }
  if (await hasOverlap({ providerId, startAt, endAt, excludeAppointmentId })) throw slotTaken();
}

async function loadService(serviceId) {
  if (!isObjectId(serviceId)) throw badRequest("Please check the highlighted fields", { serviceId: "Unknown service" });
  const service = await Service.findById(serviceId).lean();
  if (!service) throw badRequest("Please check the highlighted fields", { serviceId: "Unknown service" });
  if (service.isActive === false) throw new HttpError(422, "INVALID_SLOT", `${service.name} is no longer offered.`);
  return service;
}

async function loadProvider(providerId) {
  if (!isObjectId(providerId)) throw badRequest("Please check the highlighted fields", { providerId: "Unknown provider" });
  const provider = await Provider.findById(providerId).lean();
  if (!provider) throw badRequest("Please check the highlighted fields", { providerId: "Unknown provider" });
  return provider;
}

function lockDocs(providerId, startAt, endAt, appointmentId) {
  return ticksBetween(startAt, endAt).map((tick) => ({ providerId, tick, appointmentId }));
}

// Run fn inside one MongoDB transaction; map lock collisions / write conflicts to 409 SLOT_TAKEN.
async function inTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    let out;
    await session.withTransaction(async () => {
      out = await fn(session);
    });
    return out;
  } catch (err) {
    throw mapBookingError(err);
  } finally {
    await session.endSession();
  }
}

async function safeSchedule(appt) {
  try {
    await scheduleRemindersForAppointment(appt);
  } catch (err) {
    console.error("[booking] reminder scheduling failed", String(appt?._id), err.message);
  }
}

async function safeCancelReminders(appointmentId) {
  try {
    await cancelRemindersForAppointment(appointmentId);
  } catch (err) {
    console.error("[booking] reminder cancel failed", String(appointmentId), err.message);
  }
}

export async function loadAppointmentDTO(id) {
  const doc = await Appointment.findById(id).populate(APPOINTMENT_POPULATE).lean();
  return toAppointmentDTO(doc);
}

// Load an appointment for a write action and enforce clinic scope (403 + audit when outside).
async function loadForUpdate(req, id) {
  if (!isObjectId(id)) throw notFoundError("Appointment");
  const appt = await Appointment.findById(id).lean();
  if (!appt) throw notFoundError("Appointment");
  await assertClinicAccess(req, appt.clinicId, { entityType: "Appointment", entityId: appt._id });
  return appt;
}

export async function bookAppointment({ req, clinicId, providerId, serviceId, patientId, startAt, notes }) {
  await assertClinicAccess(req, clinicId, { entityType: "Clinic", entityId: clinicId });
  if (!(await Clinic.exists({ _id: clinicId }))) throw notFoundError("Clinic");
  if (!isObjectId(patientId)) throw badRequest("Please check the highlighted fields", { patientId: "Unknown patient" });
  const patient = await Patient.findById(patientId).lean();
  if (!patient) throw badRequest("Please check the highlighted fields", { patientId: "Unknown patient" });
  if (patient.isActive === false) throw new HttpError(422, "INVALID_SLOT", "This patient record is inactive. Reactivate it before booking.");
  const service = await loadService(serviceId);
  await loadProvider(providerId);

  const start = new Date(startAt);
  if (Number.isNaN(start.getTime())) throw badRequest("Please check the highlighted fields", { startAt: "Invalid date" });
  const end = addMinutes(start, service.durationMin);
  await checkSlot({ clinicId, providerId, serviceId, startAt: start, endAt: end });

  const refCode = await nextAppointmentRef();
  const appt = await inTransaction(async (session) => {
    const [created] = await Appointment.create([{
      refCode,
      clinicId,
      providerId,
      serviceId,
      patientId,
      startAt: start,
      endAt: end,
      status: "booked",
      bookedBy: req.user?._id,
      bookedAt: new Date(),
      notes: notes || undefined,
    }], { session });
    await SlotLock.insertMany(lockDocs(providerId, start, end, created._id), { session });
    await recordAppointmentEvent({ appointmentId: created._id, fromStatus: null, toStatus: "booked", req, reason: "booked" }, { session });
    return created;
  });

  await safeSchedule(appt);
  await logAudit(req, {
    action: "appointment.create",
    entityType: "Appointment",
    entityId: appt._id,
    clinicId,
    details: { refCode, providerId: String(providerId), serviceId: String(serviceId), patientRef: patient.refCode, startAt: start.toISOString() },
  });
  notifyAppointment("appointment.booked", appt._id, req);
  return loadAppointmentDTO(appt._id);
}

export async function rescheduleAppointment({ req, id, startAt, providerId, reason, notifyPatient = true }) {
  const old = await loadForUpdate(req, id);
  if (old.status !== "booked") {
    throw invalidTransition(`Only booked appointments can be rescheduled (this one is ${old.status.replace("_", " ")}).`);
  }
  const newProviderId = providerId || old.providerId;
  if (providerId) await loadProvider(providerId);
  const service = await loadService(old.serviceId);
  const start = new Date(startAt);
  if (Number.isNaN(start.getTime())) throw badRequest("Please check the highlighted fields", { startAt: "Invalid date" });
  const end = addMinutes(start, service.durationMin);
  await checkSlot({
    clinicId: old.clinicId, providerId: newProviderId, serviceId: old.serviceId, startAt: start, endAt: end, excludeAppointmentId: old._id,
  });

  const refCode = await nextAppointmentRef();
  const fresh = await inTransaction(async (session) => {
    const upd = await Appointment.updateOne(
      { _id: old._id, status: "booked" },
      { $set: { status: "rescheduled", needsReassignment: false } },
      { session },
    );
    if (upd.matchedCount !== 1) throw conflict("This appointment was changed by someone else. Reload and try again.");
    await SlotLock.deleteMany({ appointmentId: old._id }, { session });
    const [created] = await Appointment.create([{
      refCode,
      clinicId: old.clinicId,
      providerId: newProviderId,
      serviceId: old.serviceId,
      patientId: old.patientId,
      startAt: start,
      endAt: end,
      status: "booked",
      bookedBy: req.user?._id,
      bookedAt: new Date(),
      rescheduledFromId: old._id,
      notes: old.notes || undefined,
    }], { session });
    await SlotLock.insertMany(lockDocs(newProviderId, start, end, created._id), { session });
    await Appointment.updateOne({ _id: old._id }, { $set: { rescheduledToId: created._id } }, { session });
    await recordAppointmentEvent({
      appointmentId: old._id, fromStatus: "booked", toStatus: "rescheduled", req,
      reason: reason || "rescheduled", meta: { rescheduledToId: String(created._id) },
    }, { session });
    await recordAppointmentEvent({
      appointmentId: created._id, fromStatus: null, toStatus: "booked", req,
      reason: reason ? `rescheduled: ${reason}` : "rescheduled", meta: { rescheduledFromId: String(old._id) },
    }, { session });
    return created;
  });

  await safeCancelReminders(old._id);
  await safeSchedule(fresh);
  await logAudit(req, {
    action: "appointment.reschedule",
    entityType: "Appointment",
    entityId: old._id,
    clinicId: old.clinicId,
    details: {
      fromRefCode: old.refCode, toRefCode: refCode, newAppointmentId: String(fresh._id),
      oldStartAt: new Date(old.startAt).toISOString(), newStartAt: start.toISOString(),
      oldProviderId: String(old.providerId), newProviderId: String(newProviderId), reason,
    },
  });
  notifyAppointment("appointment.rescheduled", fresh._id, req, { previousId: old._id, notifyPatient });
  return loadAppointmentDTO(fresh._id);
}

export async function cancelAppointment({ req, id, reasonCode, note, notifyPatient = true }) {
  const appt = await loadForUpdate(req, id);
  if (!["booked", "checked_in"].includes(appt.status)) {
    throw invalidTransition(`Only booked or checked-in appointments can be cancelled (this one is ${appt.status.replace("_", " ")}).`);
  }
  const code = String(reasonCode || "").trim().toUpperCase();
  const reasonDoc = code ? await CancellationReason.findOne({ code, isActive: true }).lean() : null;
  if (!reasonDoc) throw badRequest("Please check the highlighted fields", { reasonCode: "Choose a valid cancellation reason" });

  const policy = await getPolicy(appt.clinicId);
  const now = new Date();
  const hoursUntilStart = (new Date(appt.startAt).getTime() - now.getTime()) / 3_600_000;
  const late = hoursUntilStart < Number(policy.lateCancelWindowHours);
  const status = late ? "late_cancelled" : "cancelled";

  await inTransaction(async (session) => {
    const upd = await Appointment.updateOne(
      { _id: appt._id, status: appt.status },
      { $set: { status, cancelledAt: now, cancelReasonCode: code, cancelNote: note || undefined, needsReassignment: false } },
      { session },
    );
    if (upd.matchedCount !== 1) throw conflict("This appointment was changed by someone else. Reload and try again.");
    await SlotLock.deleteMany({ appointmentId: appt._id }, { session });
    await recordAppointmentEvent({
      appointmentId: appt._id, fromStatus: appt.status, toStatus: status, req,
      reason: code, meta: { note: note || undefined, lateCancelWindowHours: policy.lateCancelWindowHours },
    }, { session });
  });

  await safeCancelReminders(appt._id);
  await logAudit(req, {
    action: "appointment.cancel",
    entityType: "Appointment",
    entityId: appt._id,
    clinicId: appt.clinicId,
    details: { refCode: appt.refCode, status, reasonCode: code, late, hoursUntilStart: Math.round(hoursUntilStart * 10) / 10 },
  });
  notifyAppointment("appointment.cancelled", appt._id, req, { late, notifyPatient });
  return loadAppointmentDTO(appt._id);
}
