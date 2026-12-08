import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { setup, teardown, loginAs, fx } from "./helpers.js";
import { Appointment, SlotLock, Reminder, AuditEvent, AppointmentEvent } from "../src/models/index.js";
import { addDays, dayStart } from "../src/utils/time.js";

before(() => setup("booking"));
after(teardown);

// k-th distinct weekday (Mon-Fri) starting two days from today, at local HH:MM. Each test uses its own k.
function slotAt(k, hhmm) {
  let d = addDays(dayStart(new Date()), 2);
  let seen = -1;
  for (;;) {
    if (d.getDay() !== 0 && d.getDay() !== 6) {
      seen += 1;
      if (seen === k) break;
    }
    d = addDays(d, 1);
  }
  const [h, m] = hhmm.split(":").map(Number);
  d.setHours(h, m, 0, 0);
  return d;
}

const body = (overrides = {}) => ({
  clinicId: String(fx.clinicA._id),
  providerId: String(fx.prov1._id),
  serviceId: String(fx.svcGP._id),
  patientId: String(fx.pt1._id),
  startAt: slotAt(0, "09:00").toISOString(),
  ...overrides,
});

const locksFor = (id) => SlotLock.countDocuments({ appointmentId: id });

test("happy path: 201, DTO shape, one lock per 5-minute tick, event + reminders", async () => {
  const agent = await loginAs("reception");
  const res = await agent.post("/api/v1/appointments").send(body({ notes: "Bring referral letter" }));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const a = res.body.data;
  assert.match(a.refCode, /^AP-\d{6}$/);
  assert.equal(a.status, "booked");
  assert.equal(a.clinic.code, "CL-A");
  assert.equal(a.provider.code, "PR-01");
  assert.equal(a.service.durationMin, 15);
  assert.deepEqual(Object.keys(a.patient).sort(), ["_id", "alias", "refCode"]);
  assert.equal(new Date(a.endAt) - new Date(a.startAt), 15 * 60000);
  assert.equal(await locksFor(a._id), 15 / 5);
  assert.equal(await AppointmentEvent.countDocuments({ appointmentId: a._id, toStatus: "booked" }), 1);
  assert.ok((await Reminder.countDocuments({ appointmentId: a._id })) >= 1, "reminders scheduled");
  assert.ok(await AuditEvent.exists({ action: "appointment.create", entityId: a._id }));

  const detail = await agent.get(`/api/v1/appointments/${a._id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.events.length, 1);
  assert.equal(detail.body.data.events[0].actorName, "Rae Reception");
});

test("validation errors -> 400 with fields; Provider cannot book (403)", async () => {
  const agent = await loginAs("reception");
  const res = await agent.post("/api/v1/appointments").send({ ...body(), patientId: undefined });
  assert.equal(res.status, 400);
  assert.ok(res.body.error.fields.patientId);
  const prov = await loginAs("provider");
  const denied = await prov.post("/api/v1/appointments").send(body({ startAt: slotAt(0, "15:00").toISOString() }));
  assert.equal(denied.status, 403);
});

test("invalid slot (lunch break) -> 422 INVALID_SLOT", async () => {
  const agent = await loginAs("reception");
  const res = await agent.post("/api/v1/appointments").send(body({ startAt: slotAt(1, "12:15").toISOString() }));
  assert.equal(res.status, 422);
  assert.equal(res.body.error.code, "INVALID_SLOT");
});

test("same slot twice -> 409 SLOT_TAKEN", async () => {
  const agent = await loginAs("reception");
  const start = slotAt(1, "09:00").toISOString();
  const first = await agent.post("/api/v1/appointments").send(body({ startAt: start }));
  assert.equal(first.status, 201);
  const second = await agent.post("/api/v1/appointments").send(body({ startAt: start, patientId: String(fx.pt2._id) }));
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, "SLOT_TAKEN");
});

test("overlap with a different duration -> 409; adjacent slot is fine", async () => {
  const agent = await loginAs("reception");
  const ph = await agent.post("/api/v1/appointments").send(body({ serviceId: String(fx.svcPH._id), startAt: slotAt(2, "10:00").toISOString() }));
  assert.equal(ph.status, 201);
  assert.equal(await locksFor(ph.body.data._id), 6);
  const overlap = await agent.post("/api/v1/appointments").send(body({ startAt: slotAt(2, "10:15").toISOString() }));
  assert.equal(overlap.status, 409);
  const before = await agent.post("/api/v1/appointments").send(body({ startAt: slotAt(2, "09:50").toISOString() }));
  assert.equal(before.status, 409, "09:50-10:05 overlaps 10:00");
  const adjacent = await agent.post("/api/v1/appointments").send(body({ startAt: slotAt(2, "10:30").toISOString() }));
  assert.equal(adjacent.status, 201);
});

test("parallel bookings for one slot: exactly one 201, the rest 409 SLOT_TAKEN", async () => {
  await mongoose.connection.collection("lc_counters").deleteMany({});
  const agents = await Promise.all([loginAs("reception"), loginAs("manager"), loginAs("admin")]);
  const start = slotAt(3, "09:00");
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) => agents[i % 3]
    .post("/api/v1/appointments")
    .send(body({ startAt: start.toISOString(), patientId: String(i % 2 ? fx.pt2._id : fx.pt1._id) }))));
  const statuses = results.map((r) => r.status);
  assert.equal(statuses.filter((s) => s === 201).length, 1, JSON.stringify(statuses));
  for (const r of results.filter((x) => x.status !== 201)) {
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.error.code, "SLOT_TAKEN");
  }
  const appts = await Appointment.find({ providerId: fx.prov1._id, startAt: start }).lean();
  assert.equal(appts.length, 1);
  assert.equal(await locksFor(appts[0]._id), 3);
  assert.equal(await SlotLock.countDocuments({ providerId: fx.prov1._id, tick: { $gte: start, $lt: new Date(start.getTime() + 15 * 60000) } }), 3);
});

test("unique SlotLock index is the final guard (lock exists, pre-check passes) -> 409, nothing persisted", async () => {
  const agent = await loginAs("reception");
  const start = slotAt(3, "14:00");
  await SlotLock.create({ providerId: fx.prov1._id, tick: new Date(start.getTime() + 10 * 60000), appointmentId: new mongoose.Types.ObjectId() });
  const res = await agent.post("/api/v1/appointments").send(body({ startAt: start.toISOString() }));
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.equal(res.body.error.code, "SLOT_TAKEN");
  assert.equal(await Appointment.countDocuments({ providerId: fx.prov1._id, startAt: start }), 0, "transaction rolled back");
  assert.equal(await SlotLock.countDocuments({ providerId: fx.prov1._id, tick: start }), 0);
});

test("reschedule moves locks, links both ways, frees the old slot; conflict keeps the original", async () => {
  const agent = await loginAs("reception");
  const oldStart = slotAt(4, "09:00").toISOString();
  const booked = await agent.post("/api/v1/appointments").send(body({ startAt: oldStart }));
  assert.equal(booked.status, 201);
  const oldId = booked.body.data._id;
  await Appointment.updateOne({ _id: oldId }, { needsReassignment: true, reassignmentReason: "test" });

  const blocker = await agent.post("/api/v1/appointments").send(body({ startAt: slotAt(4, "11:00").toISOString(), patientId: String(fx.pt2._id) }));
  assert.equal(blocker.status, 201);
  const clash = await agent.post(`/api/v1/appointments/${oldId}/reschedule`).send({ startAt: slotAt(4, "11:05").toISOString() });
  assert.equal(clash.status, 409);
  assert.equal((await Appointment.findById(oldId).lean()).status, "booked");
  assert.equal(await locksFor(oldId), 3);

  const res = await agent.post(`/api/v1/appointments/${oldId}/reschedule`).send({ startAt: slotAt(4, "09:30").toISOString(), reason: "Patient asked" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const fresh = res.body.data;
  assert.equal(fresh.status, "booked");
  assert.equal(fresh.rescheduledFromId, oldId);
  assert.equal(fresh.needsReassignment, false);
  const old = await Appointment.findById(oldId).lean();
  assert.equal(old.status, "rescheduled");
  assert.equal(String(old.rescheduledToId), fresh._id);
  assert.equal(old.needsReassignment, false);
  assert.equal(await locksFor(oldId), 0);
  assert.equal(await locksFor(fresh._id), 3);
  assert.equal(await Reminder.countDocuments({ appointmentId: oldId, status: "queued" }), 0);
  assert.ok((await Reminder.countDocuments({ appointmentId: fresh._id })) >= 1);
  assert.ok(await AuditEvent.exists({ action: "appointment.reschedule", entityId: oldId }));

  // Lock-level collision inside the reschedule transaction (pre-check passes): everything rolls back.
  const target = slotAt(4, "14:00");
  await SlotLock.create({ providerId: fx.prov1._id, tick: target, appointmentId: new mongoose.Types.ObjectId() });
  const freshId = fresh._id;
  const txnClash = await agent.post(`/api/v1/appointments/${freshId}/reschedule`).send({ startAt: target.toISOString() });
  assert.equal(txnClash.status, 409, JSON.stringify(txnClash.body));
  assert.equal(txnClash.body.error.code, "SLOT_TAKEN");
  const still = await Appointment.findById(freshId).lean();
  assert.equal(still.status, "booked");
  assert.equal(still.rescheduledToId, undefined);
  assert.equal(await locksFor(freshId), 3);
  assert.equal(await Appointment.countDocuments({ rescheduledFromId: freshId }), 0);
  assert.equal(await AppointmentEvent.countDocuments({ appointmentId: freshId, toStatus: "rescheduled" }), 0);

  const again = await agent.post(`/api/v1/appointments/${oldId}/reschedule`).send({ startAt: slotAt(4, "10:00").toISOString() });
  assert.equal(again.status, 422);
  assert.equal(again.body.error.code, "INVALID_TRANSITION");

  const rebook = await agent.post("/api/v1/appointments").send(body({ startAt: oldStart, patientId: String(fx.pt2._id) }));
  assert.equal(rebook.status, 201, "old slot is free again");
});

test("cancel outside the window -> cancelled, locks released, slot bookable again", async () => {
  const agent = await loginAs("reception");
  const start = slotAt(5, "09:00").toISOString();
  const booked = await agent.post("/api/v1/appointments").send(body({ startAt: start }));
  assert.equal(booked.status, 201);
  const id = booked.body.data._id;
  const bad = await agent.post(`/api/v1/appointments/${id}/cancel`).send({ reasonCode: "NOPE" });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.error.fields.reasonCode);
  const res = await agent.post(`/api/v1/appointments/${id}/cancel`).send({ reasonCode: "PATIENT_REQUEST", note: "Travelling" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.status, "cancelled");
  assert.equal(res.body.data.cancelReasonCode, "PATIENT_REQUEST");
  assert.ok(res.body.data.cancelledAt);
  assert.equal(await locksFor(id), 0);
  assert.equal(await Reminder.countDocuments({ appointmentId: id, status: "queued" }), 0);
  const twice = await agent.post(`/api/v1/appointments/${id}/cancel`).send({ reasonCode: "PATIENT_REQUEST" });
  assert.equal(twice.status, 422);
  const rebook = await agent.post("/api/v1/appointments").send(body({ startAt: start }));
  assert.equal(rebook.status, 201);
});

test("cancel inside the late-cancel window -> late_cancelled", async () => {
  const agent = await loginAs("reception");
  const booked = await agent.post("/api/v1/appointments").send(body({ startAt: slotAt(6, "09:00").toISOString() }));
  assert.equal(booked.status, 201);
  const id = booked.body.data._id;
  const soon = new Date(Date.now() + 2 * 3600 * 1000);
  await Appointment.updateOne({ _id: id }, { startAt: soon, endAt: new Date(soon.getTime() + 15 * 60000) });
  const res = await agent.post(`/api/v1/appointments/${id}/cancel`).send({ reasonCode: "ILLNESS" });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.status, "late_cancelled");
  assert.equal(await locksFor(id), 0);
});

test("other clinic's receptionist gets 403 + audit; lists stay scoped", async () => {
  const agent = await loginAs("reception");
  const booked = await agent.post("/api/v1/appointments").send(body({ startAt: slotAt(7, "09:00").toISOString() }));
  assert.equal(booked.status, 201);
  const id = booked.body.data._id;
  const other = await loginAs("receptionB");
  const get = await other.get(`/api/v1/appointments/${id}`);
  assert.equal(get.status, 403);
  const cancel = await other.post(`/api/v1/appointments/${id}/cancel`).send({ reasonCode: "PATIENT_REQUEST" });
  assert.equal(cancel.status, 403);
  const resched = await other.post(`/api/v1/appointments/${id}/reschedule`).send({ startAt: slotAt(7, "10:00").toISOString() });
  assert.equal(resched.status, 403);
  const book = await other.post("/api/v1/appointments").send(body({ startAt: slotAt(7, "14:00").toISOString() }));
  assert.equal(book.status, 403);
  assert.ok(await AuditEvent.exists({ action: "access.denied", outcome: "denied", actorEmail: "reception.b@test.lc", entityId: id }));
  assert.equal((await Appointment.findById(id).lean()).status, "booked");

  const list = await other.get("/api/v1/appointments");
  assert.equal(list.status, 200);
  assert.ok(list.body.data.every((a) => a.clinic.code === "CL-B"));
  const listA = await other.get(`/api/v1/appointments?clinicId=${fx.clinicA._id}`);
  assert.equal(listA.status, 403);
});

test("list filters: date, status csv; Provider sees own only", async () => {
  const agent = await loginAs("reception");
  const day = slotAt(8, "09:00");
  const ymd = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  await agent.post("/api/v1/appointments").send(body({ startAt: slotAt(8, "09:00").toISOString() })).expect(201);
  const b2 = await agent.post("/api/v1/appointments").send(body({ startAt: slotAt(8, "09:30").toISOString() })).expect(201);
  await agent.post(`/api/v1/appointments/${b2.body.data._id}/cancel`).send({ reasonCode: "ILLNESS" }).expect(200);
  const admin = await loginAs("admin");
  await admin.post("/api/v1/appointments").send(body({
    clinicId: String(fx.clinicB._id), providerId: String(fx.prov2._id), patientId: String(fx.pt2._id), startAt: slotAt(8, "09:00").toISOString(),
  })).expect(201);

  const all = await admin.get(`/api/v1/appointments?date=${ymd}`);
  assert.equal(all.body.total, 3);
  const booked = await admin.get(`/api/v1/appointments?date=${ymd}&status=booked,checked_in`);
  assert.equal(booked.body.total, 2);
  const range = await admin.get(`/api/v1/appointments?from=${ymd}&to=${ymd}&clinicId=${fx.clinicA._id}`);
  assert.equal(range.body.total, 2);
  const badStatus = await admin.get("/api/v1/appointments?status=bogus");
  assert.equal(badStatus.status, 400);

  const prov = await loginAs("provider");
  const mine = await prov.get(`/api/v1/appointments?date=${ymd}`);
  assert.equal(mine.status, 200);
  assert.equal(mine.body.total, 2);
  assert.ok(mine.body.data.every((a) => a.provider.code === "PR-01"));
  assert.deepEqual(Object.keys(mine.body.data[0].patient).sort(), ["_id", "alias", "refCode"]);
  const otherProv = await Appointment.findOne({ providerId: fx.prov2._id }).lean();
  const denied = await prov.get(`/api/v1/appointments/${otherProv._id}`);
  assert.equal(denied.status, 403);
});

test("unmet requests: create + scoped list", async () => {
  const agent = await loginAs("reception");
  const day = slotAt(9, "09:00");
  const ymd = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  const res = await agent.post("/api/v1/unmet-requests").send({ clinicId: String(fx.clinicA._id), serviceId: String(fx.svcGP._id), requestedDate: ymd, reason: "no_slot", note: "Wanted morning" });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.clinic.code, "CL-A");
  const bad = await agent.post("/api/v1/unmet-requests").send({ clinicId: String(fx.clinicA._id), requestedDate: ymd });
  assert.equal(bad.status, 400);
  const list = await agent.get(`/api/v1/unmet-requests?from=${ymd}&to=${ymd}`);
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 1);
  const other = await loginAs("receptionB");
  assert.equal((await other.get("/api/v1/unmet-requests")).body.total, 0);
  assert.equal((await other.get(`/api/v1/unmet-requests?clinicId=${fx.clinicA._id}`)).status, 403);
  const denied = await other.post("/api/v1/unmet-requests").send({ clinicId: String(fx.clinicA._id), serviceId: String(fx.svcGP._id), requestedDate: ymd });
  assert.equal(denied.status, 403);
  const prov = await loginAs("provider");
  assert.equal((await prov.get("/api/v1/unmet-requests")).status, 403);
});
