// Acceptance scenarios 1-6 from the brief (mini_requirements.txt), end to end through the API (owner: SUP-QA).
// Tests run in file order and share state (ids stored in `S`).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, loginAs, fx, futureAt } from "./helpers.js";
import * as M from "../src/models/index.js";
import { addDays, addMinutes, dayStart, toYMD } from "../src/utils/time.js";

const LABEL = "Estimate - not a verified clinical improvement.";
const S = {}; // shared ids between scenarios
const show = (res) => `${res.status} ${JSON.stringify(res.body)}`;
const id = (v) => String(v?._id ?? v);

// A weekday `n` or more days in the past at local HH:MM (walks back over weekends).
function pastWeekday(n, hhmm) {
  let d = addDays(dayStart(new Date()), -n);
  while (d.getDay() === 0 || d.getDay() === 6) d = addDays(d, -1);
  const [h, m] = hhmm.split(":").map(Number);
  d.setHours(h, m, 0, 0);
  return d;
}

// Analytics window used by scenarios 4 and 5: [today-21, today-8], days inclusive.
const FROM = toYMD(addDays(dayStart(new Date()), -21));
const TO = toYMD(addDays(dayStart(new Date()), -8));

const bookingBody = (startAt, { service = fx.svcGP, patient = fx.pt1, provider = fx.prov1, clinic = fx.clinicA } = {}) => ({
  clinicId: id(clinic), providerId: id(provider), serviceId: id(service), patientId: id(patient), startAt: startAt.toISOString(),
});

// Historic outcomes inserted directly (bookings in the past cannot go through the API by design).
async function insertHistory() {
  const mk = (clinic, provider, patient, daysAgo, hhmm, status, extra = {}) => {
    const startAt = pastWeekday(daysAgo, hhmm);
    return {
      clinicId: clinic._id, providerId: provider._id, serviceId: fx.svcGP._id, patientId: patient._id,
      startAt, endAt: addMinutes(startAt, 15), status, bookedAt: addDays(startAt, -3),
      ...(status === "attended" ? { arrivedAt: addMinutes(startAt, -5), seenAt: addMinutes(startAt, 4) } : {}),
      ...(status.endsWith("cancelled") ? { cancelledAt: addDays(startAt, -1), cancelReasonCode: "PATIENT_REQUEST" } : {}),
      ...extra,
    };
  };
  const A = [fx.clinicA, fx.prov1, fx.pt1];
  const B = [fx.clinicB, fx.prov2, fx.pt2];
  await M.Appointment.create([
    // Clinic A: 3 attended, 1 no-show, 1 cancelled, 1 late-cancelled -> no-show 1/4, attended minutes 45
    mk(...A, 9, "09:00", "attended", { reminderCoverage: true }),
    mk(...A, 10, "09:00", "attended", { reminderCoverage: true }),
    mk(...A, 11, "09:00", "attended"),
    mk(...A, 14, "09:00", "no_show"),
    mk(...A, 15, "09:00", "cancelled"),
    mk(...A, 16, "09:00", "late_cancelled"),
    // Clinic B: 1 attended, 1 no-show, 1 cancelled -> no-show 1/2, attended minutes 15
    mk(...B, 9, "10:00", "attended"),
    mk(...B, 10, "10:00", "no_show"),
    mk(...B, 11, "10:00", "cancelled"),
  ]);
}

before(async () => {
  await setup("acceptance");
  await insertHistory();
});
after(teardown);

// ---------------------------------------------------------------------------------------------
test("Scenario 1: receptionist books an available slot; a duplicate booking is rejected without corrupting data", async () => {
  const reception = await loginAs("reception");
  const day = futureAt(6, "08:00");
  const slots = await reception.get("/api/v1/availability/slots").query({
    clinicId: id(fx.clinicA), serviceId: id(fx.svcGP), date: toYMD(day), providerId: id(fx.prov1),
  });
  assert.equal(slots.status, 200, show(slots));
  const free = (slots.body.data || []).filter((s) => id(s.providerId) === id(fx.prov1));
  assert.ok(free.length > 0, "provider 1 should have free GP slots on a rostered weekday");
  const slot = free.find((s) => new Date(s.startAt).getHours() >= 9) || free[0];
  const startAt = new Date(slot.startAt);

  const first = await reception.post("/api/v1/appointments").send(bookingBody(startAt));
  assert.equal(first.status, 201, show(first));
  const appt = first.body.data;
  assert.ok(appt?._id && appt.refCode, "DTO must carry _id and refCode");
  assert.equal(appt.status, "booked");
  assert.equal(id(appt.clinic), id(fx.clinicA));
  assert.equal(id(appt.provider), id(fx.prov1));
  assert.equal(appt.service?.durationMin, 15);
  assert.equal(appt.patient?.refCode, "PT-0001");
  assert.equal(new Date(appt.endAt).getTime(), addMinutes(startAt, 15).getTime());
  S.bookedId = appt._id;

  const dup = await reception.post("/api/v1/appointments").send(bookingBody(startAt));
  assert.equal(dup.status, 409, `duplicate -> ${show(dup)}`);
  assert.ok(["SLOT_TAKEN", "DUPLICATE"].includes(dup.body.error?.code), show(dup));

  const other = await reception.post("/api/v1/appointments").send(bookingBody(startAt, { patient: fx.pt2 }));
  assert.equal(other.status, 409, `same slot, other patient -> ${show(other)}`);
  assert.equal(other.body.error?.code, "SLOT_TAKEN");

  // Data integrity
  const rows = await M.Appointment.find({ providerId: fx.prov1._id, startAt }).lean();
  assert.equal(rows.length, 1, "exactly one appointment row for the slot");
  const locks = await M.SlotLock.find({ appointmentId: rows[0]._id }).lean();
  assert.equal(locks.length, 3, "15-min booking holds 3 slot locks");
  assert.equal(await M.SlotLock.countDocuments({ providerId: fx.prov1._id, tick: { $gte: startAt, $lt: addMinutes(startAt, 15) } }), 3);
  assert.ok(await M.AppointmentEvent.exists({ appointmentId: rows[0]._id, toStatus: "booked" }), "creation event recorded");
  assert.ok(await M.AuditEvent.exists({ entityId: id(rows[0]._id), outcome: "success" }), "booking audited");

  // The slot is no longer offered
  const after = await reception.get("/api/v1/availability/slots").query({
    clinicId: id(fx.clinicA), serviceId: id(fx.svcGP), date: toYMD(day), providerId: id(fx.prov1),
  });
  assert.equal(after.status, 200);
  assert.ok(!(after.body.data || []).some((s) => id(s.providerId) === id(fx.prov1) && new Date(s.startAt).getTime() === startAt.getTime()),
    "booked slot must disappear from free slots");
});

// ---------------------------------------------------------------------------------------------
test("Scenario 2: provider adds leave; conflicting future appointment is flagged for reassignment, not deleted", async () => {
  const reception = await loginAs("reception");
  const leaveDay = futureAt(11, "10:00");
  const other = futureAt(18, "10:00");
  const inLeave = await reception.post("/api/v1/appointments").send(bookingBody(leaveDay));
  assert.equal(inLeave.status, 201, show(inLeave));
  const outside = await reception.post("/api/v1/appointments").send(bookingBody(other));
  assert.equal(outside.status, 201, show(outside));
  S.flaggedId = inLeave.body.data._id;

  const provider = await loginAs("provider");
  const res = await provider.post("/api/v1/rosters/exceptions").send({
    providerId: id(fx.prov1), clinicId: id(fx.clinicA), type: "leave",
    startAt: futureAt(11, "08:00").toISOString(), endAt: futureAt(11, "17:00").toISOString(), reason: "Annual leave",
  });
  assert.ok([200, 201].includes(res.status), show(res));
  const conflicts = res.body.conflicts ?? res.body.data?.conflicts;
  assert.ok(conflicts, `response must include conflicts: ${show(res)}`);
  assert.ok((conflicts.appointmentIds || []).map(String).includes(String(S.flaggedId)), "conflicts.appointmentIds lists the clashing appointment");
  assert.ok(conflicts.flagged >= 1);

  const flagged = await M.Appointment.findById(S.flaggedId).lean();
  assert.ok(flagged, "appointment must NOT be deleted");
  assert.equal(flagged.status, "booked", "status unchanged");
  assert.equal(flagged.needsReassignment, true);
  assert.ok(flagged.reassignmentReason, "reassignment reason recorded");
  const untouched = await M.Appointment.findById(outside.body.data._id).lean();
  assert.equal(untouched.needsReassignment, false, "appointments outside the leave stay unflagged");
  assert.ok(await M.AppointmentEvent.exists({ appointmentId: flagged._id, reason: "flagged_for_reassignment" }), "flag event recorded");
  assert.equal(await M.RosterException.countDocuments({ providerId: fx.prov1._id, type: "leave" }), 1);

  // Visible to reception
  const detail = await reception.get(`/api/v1/appointments/${S.flaggedId}`);
  assert.equal(detail.status, 200, show(detail));
  assert.equal(detail.body.data.needsReassignment, true);
  const list = await reception.get("/api/v1/appointments").query({ needsReassignment: "true" });
  assert.equal(list.status, 200, show(list));
  const ids = list.body.data.map((a) => String(a._id));
  assert.ok(ids.includes(String(S.flaggedId)));
  assert.ok(!ids.includes(String(outside.body.data._id)));

  // The leave period can no longer be booked
  const blocked = await reception.post("/api/v1/appointments").send(bookingBody(futureAt(11, "11:00"), { patient: fx.pt2 }));
  assert.equal(blocked.status, 422, show(blocked));
  assert.equal(blocked.body.error?.code, "INVALID_SLOT");

  // Rescheduling clears the flag
  const moved = await reception.post(`/api/v1/appointments/${S.flaggedId}/reschedule`).send({ startAt: futureAt(18, "11:00").toISOString(), reason: "Provider on leave" });
  assert.ok([200, 201].includes(moved.status), show(moved));
  assert.equal(moved.body.data.needsReassignment, false);
  const old = await M.Appointment.findById(S.flaggedId).lean();
  assert.equal(old.status, "rescheduled");
  assert.equal(String(old.rescheduledToId), String(moved.body.data._id));
});

// ---------------------------------------------------------------------------------------------
test("Scenario 3: a scheduled appointment becomes a no-show; dashboard and status history agree", async () => {
  const reception = await loginAs("reception");
  const booked = await reception.post("/api/v1/appointments").send(bookingBody(futureAt(20, "15:00")));
  assert.equal(booked.status, 201, show(booked));
  const apptId = booked.body.data._id;

  // Time passes: move the appointment (and its locks) to a past weekday.
  const pastStart = pastWeekday(1, "09:00");
  const orig = await M.Appointment.findById(apptId).lean();
  const shift = pastStart.getTime() - new Date(orig.startAt).getTime();
  await M.Appointment.updateOne({ _id: apptId }, { startAt: pastStart, endAt: addMinutes(pastStart, 15), bookedAt: addDays(pastStart, -2) });
  for (const lock of await M.SlotLock.find({ appointmentId: apptId }).lean()) {
    await M.SlotLock.updateOne({ _id: lock._id }, { tick: new Date(new Date(lock.tick).getTime() + shift) });
  }
  const date = toYMD(pastStart);

  const dash0 = await reception.get("/api/v1/dashboard/operational").query({ clinicId: id(fx.clinicA), date });
  assert.equal(dash0.status, 200, show(dash0));
  const c0 = dash0.body.data.counts;

  const ns = await reception.post(`/api/v1/appointments/${apptId}/no-show`).send({ reason: "Did not arrive" });
  assert.equal(ns.status, 200, show(ns));
  assert.equal(ns.body.data.status, "no_show");

  const dash1 = await reception.get("/api/v1/dashboard/operational").query({ clinicId: id(fx.clinicA), date });
  assert.equal(dash1.status, 200, show(dash1));
  const c1 = dash1.body.data.counts;
  assert.equal(c1.no_show, c0.no_show + 1, "dashboard no_show count +1");
  assert.equal(c1.booked, c0.booked - 1, "dashboard booked count -1");
  assert.equal(c1.total, c0.total, "total unchanged");

  const ev = await reception.get(`/api/v1/appointments/${apptId}/events`);
  assert.equal(ev.status, 200, show(ev));
  const events = ev.body.data;
  assert.ok(events.length >= 2, "history has creation + no-show");
  const last = events[events.length - 1];
  assert.equal(last.fromStatus, "booked");
  assert.equal(last.toStatus, "no_show");
  assert.ok(events[0].toStatus === "booked", "history starts with the booking");
  for (let i = 1; i < events.length; i += 1) assert.ok(new Date(events[i].occurredAt) >= new Date(events[i - 1].occurredAt), "events in time order");
  assert.ok(JSON.stringify(last).includes("Rae Reception"), "event shows the actor name");

  const detail = await reception.get(`/api/v1/appointments/${apptId}`);
  assert.equal(detail.body.data.status, "no_show");
  const dbEvents = await M.AppointmentEvent.countDocuments({ appointmentId: apptId });
  assert.equal(events.length, dbEvents, "API history equals stored history");

  const again = await reception.post(`/api/v1/appointments/${apptId}/no-show`).send({});
  assert.equal(again.status, 422, show(again));
  assert.equal(again.body.error?.code, "INVALID_TRANSITION");
});

test("Business rule: no attended before start without a documented override; no no-show before start", async () => {
  const reception = await loginAs("reception");
  const booked = await reception.post("/api/v1/appointments").send(bookingBody(futureAt(20, "16:00")));
  assert.equal(booked.status, 201, show(booked));
  const apptId = booked.body.data._id;
  const early = await reception.post(`/api/v1/appointments/${apptId}/attend`).send({});
  assert.equal(early.status, 422, show(early));
  assert.equal(early.body.error?.code, "OVERRIDE_REQUIRED");
  const noShow = await reception.post(`/api/v1/appointments/${apptId}/no-show`).send({});
  assert.equal(noShow.status, 422, `no-show before start -> ${show(noShow)}`);
  const ok = await reception.post(`/api/v1/appointments/${apptId}/attend`).send({ overrideReason: "Seen early, provider free" });
  assert.equal(ok.status, 200, show(ok));
  const fresh = await M.Appointment.findById(apptId).lean();
  assert.equal(fresh.status, "attended");
  assert.equal(fresh.attendedOverrideReason, "Seen early, provider free");
  assert.ok(await M.AuditEvent.exists({ entityId: String(apptId), actorUserId: fx.users.reception._id, action: /attend|override/i }), "override audited");
});

// ---------------------------------------------------------------------------------------------
test("Scenario 4: manager compares two clinics' no-show rate and utilisation with the same definitions", async () => {
  // The brief's manager covers both clinics (seed: Hillview + Northgate).
  await M.User.updateOne({ _id: fx.users.manager._id }, { clinicIds: [fx.clinicA._id, fx.clinicB._id] });
  const manager = await loginAs("manager");

  const cmp = await manager.get("/api/v1/analytics/compare").query({ clinicA: id(fx.clinicA), clinicB: id(fx.clinicB), from: FROM, to: TO });
  assert.equal(cmp.status, 200, show(cmp));
  const { clinicA, clinicB, definitions } = cmp.body.data;
  assert.equal(id(clinicA.clinic), id(fx.clinicA));
  assert.equal(id(clinicB.clinic), id(fx.clinicB));

  assert.deepEqual(
    { n: clinicA.kpis.noShowRate.numerator, d: clinicA.kpis.noShowRate.denominator },
    { n: 1, d: 4 }, "clinic A no-show = 1 no-show / (3 attended + 1 no-show); cancellations excluded",
  );
  assert.ok(Math.abs(clinicA.kpis.noShowRate.value - 0.25) < 1e-9);
  assert.deepEqual({ n: clinicB.kpis.noShowRate.numerator, d: clinicB.kpis.noShowRate.denominator }, { n: 1, d: 2 });
  assert.ok(Math.abs(clinicB.kpis.noShowRate.value - 0.5) < 1e-9);

  assert.equal(clinicA.kpis.utilisation.numerator, 45, "attended minutes clinic A");
  assert.equal(clinicB.kpis.utilisation.numerator, 15, "attended minutes clinic B");
  assert.ok(clinicA.kpis.utilisation.denominator > 0);
  assert.equal(clinicA.kpis.utilisation.denominator, clinicB.kpis.utilisation.denominator,
    "identical rosters must give identical available minutes (same definition both sides)");

  // Same numbers as the single-clinic KPI endpoint
  for (const [clinic, side] of [[fx.clinicA, clinicA], [fx.clinicB, clinicB]]) {
    const k = await manager.get("/api/v1/analytics/kpis").query({ clinicId: id(clinic), from: FROM, to: TO });
    assert.equal(k.status, 200, show(k));
    assert.deepEqual(k.body.data.noShowRate, side.kpis.noShowRate, `noShowRate for ${clinic.code} matches /kpis`);
    assert.deepEqual(k.body.data.utilisation, side.kpis.utilisation, `utilisation for ${clinic.code} matches /kpis`);
  }

  // Both clinics as one filter (csv)
  const both = await manager.get("/api/v1/analytics/kpis").query({ clinicId: `${id(fx.clinicA)},${id(fx.clinicB)}`, from: FROM, to: TO });
  assert.equal(both.status, 200, show(both));
  assert.equal(both.body.data.noShowRate.numerator, 2);
  assert.equal(both.body.data.noShowRate.denominator, 6);

  const defs = await manager.get("/api/v1/analytics/definitions");
  assert.equal(defs.status, 200, show(defs));
  assert.deepEqual(definitions, defs.body.data, "compare uses the published definitions");
  const text = JSON.stringify(defs.body.data).toLowerCase();
  assert.ok(text.includes("no-show") || text.includes("no_show") || text.includes("noshow"));
  assert.ok(text.includes("utilisation") || text.includes("utilization"));
});

// ---------------------------------------------------------------------------------------------
test("Scenario 5: reminder-coverage scenario is saved with assumptions, baseline, results and label", async () => {
  const manager = await loginAs("manager");
  const assumptions = (pct, overbookingPct = 0) => ({ reminderCoveragePct: pct, appointmentLengthByService: {}, reservedSlotsPct: 0, overbookingPct });
  const base = { clinicId: id(fx.clinicA), baselineFrom: FROM, baselineTo: TO };

  const p0 = await manager.post("/api/v1/scenarios/preview").send({ ...base, assumptions: assumptions(0) });
  assert.equal(p0.status, 200, show(p0));
  const p90 = await manager.post("/api/v1/scenarios/preview").send({ ...base, assumptions: assumptions(90) });
  assert.equal(p90.status, 200, show(p90));
  for (const p of [p0, p90]) {
    assert.ok(p.body.data.baseline && p.body.data.results && p.body.data.deltas, "preview returns baseline, results, deltas");
    assert.equal(p.body.data.label, LABEL);
  }
  assert.deepEqual(p0.body.data.baseline, p90.body.data.baseline, "baseline does not depend on assumptions");
  assert.notDeepEqual(p0.body.data.results, p90.body.data.results, "changing reminder coverage changes the estimate");

  const saved = await manager.post("/api/v1/scenarios").send({ name: "Reminders to 90%", ...base, assumptions: assumptions(90) });
  assert.ok([200, 201].includes(saved.status), show(saved));
  const sc = saved.body.data;
  assert.ok(sc._id);
  assert.equal(sc.name, "Reminders to 90%");
  assert.equal(sc.assumptions.reminderCoveragePct, 90);
  assert.ok(sc.baseline && Object.keys(sc.baseline).length > 0, "baseline stored");
  assert.ok(sc.results && Object.keys(sc.results).length > 0, "results stored");
  assert.equal(sc.label, LABEL);
  assert.deepEqual(sc.baseline, p90.body.data.baseline, "saved baseline traceable to the preview");

  const doc = await M.Scenario.findById(sc._id).lean();
  assert.ok(doc, "scenario persisted");
  assert.equal(String(doc.createdBy), String(fx.users.manager._id));
  assert.equal(String(doc.clinicId), String(fx.clinicA._id));
  assert.equal(doc.assumptions.reminderCoveragePct, 90);
  assert.equal(doc.label, LABEL);

  const got = await manager.get(`/api/v1/scenarios/${sc._id}`);
  assert.equal(got.status, 200, show(got));
  assert.deepEqual(got.body.data.results, sc.results);
  const list = await manager.get("/api/v1/scenarios");
  assert.equal(list.status, 200, show(list));
  assert.ok(list.body.data.some((x) => String(x._id) === String(sc._id)));
  assert.ok(await M.AuditEvent.exists({ actorUserId: fx.users.manager._id, action: /scenario/i, outcome: "success" }), "scenario save audited");

  const ob = await manager.post("/api/v1/scenarios/preview").send({ ...base, assumptions: assumptions(50, 10) });
  assert.equal(ob.status, 200, show(ob));
  assert.ok(JSON.stringify(ob.body).includes("Simulation only"), "overbooking is labelled 'Simulation only'");
});

// ---------------------------------------------------------------------------------------------
test("Scenario 6: a user from another clinic cannot edit a clinic-A appointment; the attempt is logged", async () => {
  const receptionB = await loginAs("receptionB");
  const target = await M.Appointment.findById(S.bookedId).lean();
  assert.ok(target, "scenario 1 appointment exists");
  const denied = () => M.AuditEvent.countDocuments({ action: "access.denied", outcome: "denied", actorUserId: fx.users.receptionB._id, clinicId: fx.clinicA._id });
  const before0 = await denied();

  const resched = await receptionB.post(`/api/v1/appointments/${S.bookedId}/reschedule`).send({ startAt: futureAt(25, "10:00").toISOString() });
  assert.equal(resched.status, 403, `reschedule -> ${show(resched)}`);
  const cancel = await receptionB.post(`/api/v1/appointments/${S.bookedId}/cancel`).send({ reasonCode: "PATIENT_REQUEST" });
  assert.equal(cancel.status, 403, `cancel -> ${show(cancel)}`);
  const checkIn = await receptionB.post(`/api/v1/appointments/${S.bookedId}/check-in`).send({});
  assert.equal(checkIn.status, 403, `check-in -> ${show(checkIn)}`);

  const fresh = await M.Appointment.findById(S.bookedId).lean();
  assert.equal(fresh.status, target.status, "status unchanged");
  assert.equal(new Date(fresh.startAt).getTime(), new Date(target.startAt).getTime(), "time unchanged");
  assert.equal(await M.Appointment.countDocuments({ patientId: target.patientId, startAt: futureAt(25, "10:00") }), 0, "no new appointment created");
  assert.ok((await denied()) >= before0 + 3, "each denied attempt writes an access.denied audit row");

  const admin = await loginAs("admin");
  const audit = await admin.get("/api/v1/audit").query({ action: "access.denied", outcome: "denied" });
  assert.equal(audit.status, 200, show(audit));
  assert.ok(audit.body.data.some((r) => String(r.actorUserId?._id ?? r.actorUserId) === String(fx.users.receptionB._id)),
    "admin audit view lists the denied attempt");
});
