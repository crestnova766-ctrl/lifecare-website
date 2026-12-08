// Simulated reminder workflow, reminder routes and background job ticks (owner: B4).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { setup, teardown, loginAs, fx, futureAt } from "./helpers.js";
import { Appointment, Reminder, Patient, AuditEvent } from "../src/models/index.js";
import { addMinutes } from "../src/utils/time.js";
import {
  scheduleRemindersForAppointment, cancelRemindersForAppointment, processDueReminders, scheduleMissingReminders,
  isSimulatedFailure, REASON_WINDOW_PASSED, REASON_APPOINTMENT_INACTIVE,
} from "../src/services/reminders.js";
import { runReminderTick, startReminderJob } from "../src/jobs/reminderJob.js";
import { countNoShowSuggestions, startNoShowJob } from "../src/jobs/noShowJob.js";

before(() => setup("reminders"));
after(teardown);

const HOUR = 3600000;
let seq = 0;
async function mkAppt({ startAt, status = "booked", clinic = fx.clinicA, provider = fx.prov1, patient = fx.pt1, service = fx.svcGP, ...rest }) {
  seq += 1;
  return Appointment.create({
    refCode: `AP-8${String(seq).padStart(5, "0")}`,
    clinicId: clinic._id, providerId: provider._id, serviceId: service._id, patientId: patient._id,
    startAt, endAt: addMinutes(startAt, service.durationMin), status, ...rest,
  });
}

// A reminder row whose first simulated attempt deterministically fails.
async function mkFailingReminder(appt) {
  let id = new mongoose.Types.ObjectId();
  while (!isSimulatedFailure(id, 0)) id = new mongoose.Types.ObjectId();
  return Reminder.create({
    _id: id, appointmentId: appt._id, patientId: appt.patientId, clinicId: appt.clinicId, channel: "sms_sim",
    offsetHours: 72, scheduledFor: new Date(Date.now() - 60000), message: "Reminder: test",
  });
}

test("scheduling creates one queued reminder per policy offset, idempotently", async () => {
  const appt = await mkAppt({ startAt: futureAt(5, "10:00") });
  assert.equal(await scheduleRemindersForAppointment(appt), 2);
  assert.equal(await scheduleRemindersForAppointment(appt.toObject()), 0, "second call is a no-op");
  const rows = await Reminder.find({ appointmentId: appt._id }).sort({ offsetHours: -1 }).lean();
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.offsetHours), [48, 24]);
  assert.ok(rows.every((r) => r.status === "queued" && r.channel === "email_sim"));
  assert.equal(rows[0].scheduledFor.getTime(), appt.startAt.getTime() - 48 * HOUR);
  assert.match(rows[0].message, /^Reminder: your GP consultation appointment at Clinic A on .+\. Reply to reschedule\.$/);
});

test("offsets already passed are recorded as cancelled; opted-out patients get none", async () => {
  const soon = await mkAppt({ startAt: new Date(Date.now() + 30 * HOUR) });
  await scheduleRemindersForAppointment(soon);
  const rows = await Reminder.find({ appointmentId: soon._id }).lean();
  const byOffset = Object.fromEntries(rows.map((r) => [r.offsetHours, r]));
  assert.equal(byOffset[48].status, "cancelled");
  assert.equal(byOffset[48].failureReason, REASON_WINDOW_PASSED);
  assert.equal(byOffset[24].status, "queued");

  const optOut = await Patient.create({ refCode: "PT-0103", alias: "No Reminders", reminderOptIn: false, preferredChannel: "sms_sim" });
  const appt = await mkAppt({ startAt: futureAt(5, "11:00"), patient: optOut });
  assert.equal(await scheduleRemindersForAppointment(appt), 0);
  assert.equal(await Reminder.countDocuments({ appointmentId: appt._id }), 0);
});

test("processing due reminders simulates sending and sets reminder coverage", async () => {
  const appt = await mkAppt({ startAt: futureAt(7, "09:30") });
  await scheduleRemindersForAppointment(appt);
  const now = new Date(appt.startAt.getTime() - 23 * HOUR); // both offsets due
  const result = await processDueReminders(now, { clinicIds: [fx.clinicA._id] });
  const rows = await Reminder.find({ appointmentId: appt._id }).lean();
  assert.ok(result.processed >= 2);
  for (const r of rows) {
    assert.equal(r.attempts, 1);
    assert.equal(r.status, isSimulatedFailure(r._id, 0) ? "failed" : "sent_simulated");
  }
  const sent = rows.filter((r) => r.status === "sent_simulated").length;
  const updated = await Appointment.findById(appt._id).lean();
  assert.equal(updated.reminderCoverage, sent > 0);
  // Nothing is left queued and due; a second run processes nothing for this appointment.
  assert.equal(await Reminder.countDocuments({ appointmentId: appt._id, status: "queued" }), 0);
});

test("cancel flips queued reminders; inactive appointments are cancelled when due", async () => {
  const appt = await mkAppt({ startAt: futureAt(8, "10:00") });
  await scheduleRemindersForAppointment(appt);
  assert.equal(await cancelRemindersForAppointment(appt._id), 2);
  const rows = await Reminder.find({ appointmentId: appt._id }).lean();
  assert.ok(rows.every((r) => r.status === "cancelled"));

  const dead = await mkAppt({ startAt: futureAt(9, "10:00") });
  await scheduleRemindersForAppointment(dead);
  await Appointment.updateOne({ _id: dead._id }, { status: "cancelled" });
  const res = await processDueReminders(new Date(dead.startAt.getTime() - HOUR), { clinicIds: [fx.clinicA._id] });
  assert.ok(res.cancelled >= 2);
  const deadRows = await Reminder.find({ appointmentId: dead._id }).lean();
  assert.ok(deadRows.every((r) => r.status === "cancelled" && r.failureReason === REASON_APPOINTMENT_INACTIVE));
  assert.equal((await Appointment.findById(dead._id).lean()).reminderCoverage, false);
});

test("scheduling inside a transaction commits with it and rolls back on abort", async () => {
  const committed = await mkAppt({ startAt: futureAt(11, "09:00") });
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      assert.equal(await scheduleRemindersForAppointment(committed, { session }), 2);
    });
  } finally {
    await session.endSession();
  }
  assert.equal(await Reminder.countDocuments({ appointmentId: committed._id }), 2);

  const aborted = await mkAppt({ startAt: futureAt(11, "11:00") });
  const s2 = await mongoose.startSession();
  try {
    s2.startTransaction();
    await scheduleRemindersForAppointment(aborted, { session: s2 });
    await s2.abortTransaction();
  } finally {
    await s2.endSession();
  }
  assert.equal(await Reminder.countDocuments({ appointmentId: aborted._id }), 0);
});

test("a due reminder for an appointment that already started is cancelled, not sent", async () => {
  const appt = await mkAppt({ startAt: futureAt(13, "10:00") });
  await scheduleRemindersForAppointment(appt);
  const res = await processDueReminders(new Date(appt.startAt.getTime() + HOUR), { clinicIds: [fx.clinicA._id] });
  assert.ok(res.cancelled >= 2);
  const rows = await Reminder.find({ appointmentId: appt._id }).lean();
  assert.ok(rows.every((r) => r.status === "cancelled"));
  assert.equal((await Appointment.findById(appt._id).lean()).reminderCoverage, false);
});

test("reminder routes: list with summary, scope, run, retry", async () => {
  const apptA = await mkAppt({ startAt: futureAt(10, "10:00") });
  const failing = await mkFailingReminder(apptA);
  const apptB = await mkAppt({ startAt: futureAt(10, "10:00"), clinic: fx.clinicB, provider: fx.prov2, patient: fx.pt2 });
  await scheduleRemindersForAppointment(apptB);

  const reception = await loginAs("reception");
  assert.equal((await reception.post("/api/v1/reminders/run")).status, 403);

  const manager = await loginAs("manager");
  const run = await manager.post("/api/v1/reminders/run");
  assert.equal(run.status, 200, JSON.stringify(run.body));
  assert.ok(run.body.data.failed >= 1);
  assert.ok(await AuditEvent.findOne({ action: "reminder.run" }));
  assert.equal((await Reminder.findById(failing._id).lean()).status, "failed");

  const list = await reception.get("/api/v1/reminders").query({ appointmentId: String(apptA._id) });
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 1);
  const row = list.body.data[0];
  assert.equal(row.status, "failed");
  assert.equal(row.appointment.refCode, apptA.refCode);
  assert.equal(row.patient.refCode, "PT-0001");
  assert.equal(row.clinic.name, "Clinic A");
  assert.equal(list.body.summary.failed, 1);
  assert.deepEqual(Object.keys(list.body.summary).sort(), ["cancelled", "failed", "queued", "sent_simulated"]);

  const failedOnly = await reception.get("/api/v1/reminders").query({ status: "failed" });
  assert.ok(failedOnly.body.data.every((r) => r.status === "failed" && r.clinic.name === "Clinic A"));
  assert.equal((await reception.get("/api/v1/reminders").query({ status: "bogus" })).status, 400);

  // Clinic scope: reception A never sees clinic B rows; receptionB cannot ask for clinic A.
  const all = await reception.get("/api/v1/reminders").query({ limit: 200 });
  assert.ok(all.body.data.every((r) => r.clinicId === String(fx.clinicA._id)));
  const receptionB = await loginAs("receptionB");
  assert.equal((await receptionB.get("/api/v1/reminders").query({ clinicId: String(fx.clinicA._id) })).status, 403);
  const listB = await receptionB.get("/api/v1/reminders");
  assert.ok(listB.body.total >= 2);
  assert.ok(listB.body.data.every((r) => r.clinicId === String(fx.clinicB._id)));
  assert.equal((await receptionB.post(`/api/v1/reminders/${failing._id}/retry`)).status, 403);

  const retry = await reception.post(`/api/v1/reminders/${failing._id}/retry`);
  assert.equal(retry.status, 200, JSON.stringify(retry.body));
  assert.equal(retry.body.data.status, "queued");
  assert.equal(retry.body.data.failureReason, null);
  assert.ok(await AuditEvent.findOne({ action: "reminder.retry", entityId: String(failing._id) }));
  const again = await reception.post(`/api/v1/reminders/${failing._id}/retry`);
  assert.equal(again.status, 422);

  await processDueReminders(new Date(), { clinicIds: [fx.clinicA._id] });
  const after2 = await Reminder.findById(failing._id).lean();
  assert.equal(after2.attempts, 2);
  assert.equal(after2.status, isSimulatedFailure(failing._id, 1) ? "failed" : "sent_simulated");
});

test("job ticks: sweep schedules missing reminders; no-show suggestions are counted, never applied", async () => {
  const orphan = await mkAppt({ startAt: futureAt(12, "15:00") });
  assert.ok((await scheduleMissingReminders()) >= 2);
  assert.equal(await Reminder.countDocuments({ appointmentId: orphan._id }), 2);
  const tick = await runReminderTick();
  assert.ok(tick && typeof tick.processed === "number");

  const before = await countNoShowSuggestions();
  const late = await mkAppt({ startAt: new Date(Date.now() - 60 * 60000), provider: fx.prov1 });
  await mkAppt({ startAt: new Date(Date.now() - 5 * 60000), provider: fx.prov1 }); // inside 15 min grace
  assert.equal(await countNoShowSuggestions(), before + 1);
  assert.equal((await Appointment.findById(late._id).lean()).status, "booked", "never auto-marked");

  for (const start of [startReminderJob, startNoShowJob]) {
    const task = start();
    assert.ok(task && typeof task.stop === "function");
    await task.stop();
    if (typeof task.destroy === "function") await task.destroy();
  }
});
