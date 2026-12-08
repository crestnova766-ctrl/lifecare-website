// Simulated reminder workflow (owner: B4). NOTHING here sends real email or SMS:
// "sending" only flips the Reminder row to sent_simulated (or failed) and marks reminder coverage.
//
// Design choices:
// - One Reminder per policy.reminderOffsetsHours entry, upserted on (appointmentId, offsetHours), so calling
//   scheduleRemindersForAppointment twice (booking + background sweep) never duplicates rows.
// - Offsets whose send time has already passed when scheduling (e.g. a same-day booking) are RECORDED as
//   status "cancelled" with failureReason "booked inside reminder window" instead of being skipped, so coverage
//   analysis can tell "reminder missed because booked late" apart from "no reminder configured".
// - processDueReminders cancels (never sends) a due reminder whose appointment is no longer booked/checked_in
//   or whose start time has already passed (e.g. after server downtime), so reminderCoverage is never set
//   retroactively on past appointments.
// - Patients with reminderOptIn=false get no reminder rows at all.
// - Simulated delivery fails deterministically for ~4% of attempts (hash of reminder id + attempt number), so
//   a retry of a failed reminder usually succeeds and test results are reproducible.
import crypto from "crypto";
import { Appointment, Patient, Service, Clinic, Reminder } from "../models/index.js";
import { getPolicy } from "./policy.js";
import { notifyRemindersFailed } from "./notificationEvents.js";
import { portalAccountsByPatient, sendPortalReminder } from "./customerEmails.js";

export const REMINDER_ACTIVE_APPOINTMENT_STATUSES = Object.freeze(["booked", "checked_in"]);
export const REASON_WINDOW_PASSED = "booked inside reminder window";
export const REASON_APPOINTMENT_INACTIVE = "Appointment is no longer active";
export const REASON_APPOINTMENT_STARTED = "Appointment start time has passed";
export const REASON_SIMULATED_FAILURE = "Could not be delivered";
export const SIMULATED_FAILURE_RATE = 0.04;

const HOUR_MS = 60 * 60 * 1000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const idOf = (v) => (v && typeof v === "object" && v._id !== undefined ? v._id : v);
const pad = (n) => String(n).padStart(2, "0");

// "Mon 23 Nov 2026 at 10:00" in server local time.
export function formatReminderDate(date) {
  const d = new Date(date);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} at ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Neutral, non-clinical message template.
export function reminderMessage({ serviceName, clinicName, startAt }) {
  return `Reminder: your ${serviceName || "clinic"} appointment at ${clinicName || "the clinic"} on ${formatReminderDate(startAt)}. Reply to reschedule.`;
}

// Deterministic pseudo-random failure (~4%) per reminder attempt.
export function isSimulatedFailure(reminderId, attempt = 0) {
  const h = crypto.createHash("sha1").update(`${String(reminderId)}:${attempt}`).digest();
  return h.readUInt32BE(0) / 0xffffffff < SIMULATED_FAILURE_RATE;
}

async function loadRef(model, value, fields) {
  if (value && typeof value === "object" && fields.every((f) => value[f] !== undefined)) return value;
  const id = idOf(value);
  return id ? model.findById(id, fields.join(" ")).lean() : null;
}

/**
 * Create reminder rows for one appointment (upsert-safe). Accepts a hydrated or lean appointment,
 * populated or not. Pass { session } when called inside a booking transaction.
 * Returns the number of rows inserted (0 when the patient opted out or rows already exist).
 */
export async function scheduleRemindersForAppointment(appt, { session, now = new Date(), policy: knownPolicy } = {}) {
  if (!appt) return 0;
  const a = typeof appt.toObject === "function" ? appt.toObject({ depopulate: false }) : appt;
  if (a.status && !REMINDER_ACTIVE_APPOINTMENT_STATUSES.includes(a.status)) return 0;
  const patient = await loadRef(Patient, a.patientId, ["reminderOptIn", "preferredChannel"]);
  if (!patient || patient.reminderOptIn === false) return 0;
  const [service, clinic, policy] = await Promise.all([
    loadRef(Service, a.serviceId, ["name"]),
    loadRef(Clinic, a.clinicId, ["name"]),
    knownPolicy || getPolicy(idOf(a.clinicId)),
  ]);
  const startAt = new Date(a.startAt);
  const channel = patient.preferredChannel || policy.defaultReminderChannel || "email_sim";
  const message = reminderMessage({ serviceName: service?.name, clinicName: clinic?.name, startAt });
  const offsets = [...new Set((policy.reminderOffsetsHours || []).map(Number).filter((n) => Number.isFinite(n) && n >= 0))];
  if (!offsets.length) return 0;

  const ops = offsets.map((offsetHours) => {
    const scheduledFor = new Date(startAt.getTime() - offsetHours * HOUR_MS);
    const passed = scheduledFor <= now;
    return {
      updateOne: {
        filter: { appointmentId: idOf(a._id), offsetHours },
        update: {
          $setOnInsert: {
            appointmentId: idOf(a._id),
            patientId: idOf(a.patientId),
            clinicId: idOf(a.clinicId),
            channel,
            offsetHours,
            scheduledFor,
            status: passed ? "cancelled" : "queued",
            ...(passed ? { failureReason: REASON_WINDOW_PASSED } : {}),
            message,
            attempts: 0,
          },
        },
        upsert: true,
      },
    };
  });
  try {
    const res = await Reminder.bulkWrite(ops, { ordered: false, ...(session ? { session } : {}) });
    return res.upsertedCount || 0;
  } catch (err) {
    // Outside a transaction, a concurrent sweep may have inserted the same (appointmentId, offsetHours) row
    // first: harmless. Inside a transaction the error has already aborted it, so it must surface.
    if (!session && (err?.code === 11000 || err?.writeErrors?.every?.((e) => e.code === 11000))) return 0;
    throw err;
  }
}

/** Cancel every still-queued reminder of an appointment (cancel / reschedule / no longer active). */
export async function cancelRemindersForAppointment(appointmentId, { session, reason = REASON_APPOINTMENT_INACTIVE } = {}) {
  if (!appointmentId) return 0;
  const res = await Reminder.updateMany(
    { appointmentId: idOf(appointmentId), status: "queued" },
    { $set: { status: "cancelled", failureReason: reason } },
    session ? { session } : {},
  );
  return res.modifiedCount || 0;
}

/**
 * Process queued reminders that are due (scheduledFor <= now). SIMULATED send only.
 * Optional { clinicIds } restricts processing to those clinics (null/undefined = all).
 * Returns { processed, sent, failed, cancelled }.
 */
export async function processDueReminders(now = new Date(), { clinicIds = null, limit = 500 } = {}) {
  const filter = { status: "queued", scheduledFor: { $lte: now } };
  if (Array.isArray(clinicIds)) filter.clinicId = { $in: clinicIds };
  const due = await Reminder.find(filter).sort({ scheduledFor: 1 }).limit(limit).lean();
  const result = { processed: 0, sent: 0, failed: 0, cancelled: 0 };
  if (!due.length) return result;

  const appts = await Appointment.find({ _id: { $in: [...new Set(due.map((r) => String(r.appointmentId)))] } }, "status startAt").lean();
  const failedByClinic = new Map();
  const apptById = new Map(appts.map((a) => [String(a._id), a]));
  // Portal patients get a real reminder email; the made-up delivery failure only applies to simulated reminders.
  const accounts = await portalAccountsByPatient([...new Set(due.map((r) => String(r.patientId)).filter(Boolean))]);

  for (const r of due) {
    const appt = apptById.get(String(r.appointmentId));
    let set;
    if (!appt || !REMINDER_ACTIVE_APPOINTMENT_STATUSES.includes(appt.status)) {
      set = { status: "cancelled", failureReason: REASON_APPOINTMENT_INACTIVE };
    } else if (new Date(appt.startAt) <= now) {
      set = { status: "cancelled", failureReason: REASON_APPOINTMENT_STARTED };
    } else if (!accounts.has(String(r.patientId)) && isSimulatedFailure(r._id, r.attempts || 0)) {
      set = { status: "failed", failureReason: REASON_SIMULATED_FAILURE, attempts: (r.attempts || 0) + 1 };
    } else {
      set = { status: "sent_simulated", sentAt: now, attempts: (r.attempts || 0) + 1 };
    }
    const update = set.status === "sent_simulated" ? { $set: set, $unset: { failureReason: 1 } } : { $set: set };
    // Conditional on still being queued so an overlapping manual run and cron run never double-process.
    const res = await Reminder.updateOne({ _id: r._id, status: "queued" }, update);
    if (!res.modifiedCount) continue;
    result.processed += 1;
    if (set.status === "sent_simulated") {
      result.sent += 1;
      await Appointment.updateOne({ _id: r.appointmentId, reminderCoverage: { $ne: true } }, { $set: { reminderCoverage: true } });
      const account = accounts.get(String(r.patientId));
      if (account) {
        try {
          await sendPortalReminder({ appointmentId: r.appointmentId, account, offsetHours: r.offsetHours });
        } catch (err) {
          console.error("[reminders] portal reminder email failed", String(r._id), err.message);
        }
      }
    } else if (set.status === "failed") {
      result.failed += 1;
      const k = String(r.clinicId);
      failedByClinic.set(k, (failedByClinic.get(k) || 0) + 1);
    } else {
      result.cancelled += 1;
    }
  }
  // One notification per clinic per run.
  for (const [clinicId, count] of failedByClinic) notifyRemindersFailed({ clinicId, count });
  return result;
}

/**
 * Background sweep: schedule reminders for future booked appointments that have none yet
 * (e.g. seeded data or a booking path that skipped scheduling). Returns rows created.
 */
export async function scheduleMissingReminders(now = new Date(), { limit = 500 } = {}) {
  const upcoming = await Appointment.find({ status: "booked", startAt: { $gt: now } }, "_id")
    .sort({ startAt: 1 }).limit(5000).lean();
  if (!upcoming.length) return 0;
  const withReminders = new Set((await Reminder.distinct("appointmentId", { appointmentId: { $in: upcoming.map((a) => a._id) } })).map(String));
  const missingIds = upcoming.filter((a) => !withReminders.has(String(a._id))).map((a) => a._id);
  if (!missingIds.length) return 0;
  // Only opted-in patients get rows; skip opted-out ones cheaply.
  const missing = await Appointment.find({ _id: { $in: missingIds } })
    .populate([
      { path: "patientId", select: "reminderOptIn preferredChannel" },
      { path: "serviceId", select: "name" },
      { path: "clinicId", select: "name" },
    ])
    .lean();
  const policies = new Map(); // one policy lookup per clinic per sweep
  let created = 0;
  for (const a of missing.filter((x) => x.patientId && x.patientId.reminderOptIn !== false).slice(0, limit)) {
    const clinicKey = String(idOf(a.clinicId));
    if (!policies.has(clinicKey)) policies.set(clinicKey, await getPolicy(idOf(a.clinicId)));
    created += await scheduleRemindersForAppointment(a, { now, policy: policies.get(clinicKey) });
  }
  return created;
}
