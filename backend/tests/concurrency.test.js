// Concurrent booking: the double-booking guard must hold under parallel load (owner: SUP-QA).
// 20 parallel POST /appointments for the same provider + slot -> exactly one 201, nineteen 409 SLOT_TAKEN.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import request from "supertest";
import { setup, teardown, app, fx, futureAt, PASSWORD } from "./helpers.js";
import * as M from "../src/models/index.js";
import { addMinutes } from "../src/utils/time.js";

let server;
let token;
let patients = [];
const SLOT = futureAt(5, "10:00"); // a weekday 10:00, inside roster, outside lunch
const N = 20;

const histogram = (results) => {
  const h = {};
  for (const r of results) {
    const key = `${r.status} ${r.body?.error?.code || ""}`.trim();
    h[key] = (h[key] || 0) + 1;
  }
  return JSON.stringify(h);
};

before(async () => {
  await setup("concurrency");
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const login = await request(server).post("/api/v1/auth/login").send({ email: "reception@test.lc", password: PASSWORD });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  token = login.body.token;
  assert.ok(token, "login must return a token for Bearer auth");
  patients = await M.Patient.create(
    Array.from({ length: N }, (_, i) => ({ refCode: `PT-${String(5000 + i).padStart(4, "0")}`, alias: `Concurrent ${i}`, homeClinicId: fx.clinicA._id })),
  );
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await teardown();
});

const book = (body) => request(server).post("/api/v1/appointments").set("Authorization", `Bearer ${token}`).send(body);

const bodyFor = (patient, service, startAt) => ({
  clinicId: String(fx.clinicA._id),
  providerId: String(fx.prov1._id),
  serviceId: String(service._id),
  patientId: String(patient._id),
  startAt: startAt.toISOString(),
});

test("20 parallel bookings of one slot -> exactly one 201 and nineteen 409 SLOT_TAKEN", async () => {
  const results = await Promise.all(patients.map((p) => book(bodyFor(p, fx.svcGP, SLOT))));
  const created = results.filter((r) => r.status === 201);
  const taken = results.filter((r) => r.status === 409 && r.body?.error?.code === "SLOT_TAKEN");
  assert.equal(created.length, 1, `expected exactly one 201; got ${histogram(results)}`);
  assert.equal(taken.length, N - 1, `expected ${N - 1} x 409 SLOT_TAKEN; got ${histogram(results)}`);
  const winner = created[0].body.data;
  assert.ok(winner?._id, "201 body must be { data: AppointmentDTO }");
  assert.equal(winner.status, "booked");
  assert.equal(new Date(winner.startAt).getTime(), SLOT.getTime());
});

test("DB is consistent after the race: one appointment, locks only for the winner, no orphan reminders", async () => {
  const appts = await M.Appointment.find({ providerId: fx.prov1._id, startAt: SLOT }).lean();
  assert.equal(appts.length, 1, `losers must not leave Appointment rows; found ${appts.length}`);
  const winner = appts[0];
  assert.ok(M.ACTIVE_STATUSES.includes(winner.status));
  const locks = await M.SlotLock.find({ providerId: fx.prov1._id }).lean();
  assert.equal(locks.length, fx.svcGP.durationMin / 5, `a 15-min booking holds 3 five-minute locks; found ${locks.length}`);
  assert.ok(locks.every((l) => String(l.appointmentId) === String(winner._id)), "every lock must point at the winning appointment");
  const ticks = locks.map((l) => new Date(l.tick).getTime()).sort();
  assert.deepEqual(ticks, [0, 5, 10].map((m) => addMinutes(SLOT, m).getTime()));
  const ids = (await M.Appointment.find({}, { _id: 1 }).lean()).map((a) => a._id);
  assert.equal(await M.Reminder.countDocuments({ appointmentId: { $nin: ids } }), 0, "no reminders for rolled-back bookings");
  assert.equal(await M.AppointmentEvent.countDocuments({ appointmentId: { $nin: ids } }), 0, "no events for rolled-back bookings");
});

test("overlapping booking with a different duration is rejected (30-min service 15 min earlier)", async () => {
  const res = await book(bodyFor(patients[1], fx.svcPH, addMinutes(SLOT, -15))); // 09:45-10:15 overlaps 10:00-10:15
  assert.equal(res.status, 409, `expected 409; got ${res.status} ${JSON.stringify(res.body)}`);
  assert.ok(["SLOT_TAKEN", "CONFLICT"].includes(res.body?.error?.code), JSON.stringify(res.body));
  const active = await M.Appointment.countDocuments({ providerId: fx.prov1._id, status: { $in: M.ACTIVE_STATUSES } });
  assert.equal(active, 1, "still exactly one active appointment");
  assert.equal(await M.SlotLock.countDocuments({ providerId: fx.prov1._id }), 3, "no partial locks left behind");
});

test("adjacent non-overlapping booking succeeds (guard is not over-greedy)", async () => {
  const res = await book(bodyFor(patients[2], fx.svcGP, addMinutes(SLOT, 15))); // 10:15-10:30
  assert.equal(res.status, 201, `${res.status} ${JSON.stringify(res.body)}`);
  assert.equal(await M.SlotLock.countDocuments({ providerId: fx.prov1._id }), 6);
});

test("parallel overlapping bookings with mixed durations -> no overlap survives, only 201/409", async () => {
  const base = futureAt(5, "14:00");
  const bodies = [
    bodyFor(patients[3], fx.svcPH, base), // 14:00-14:30
    bodyFor(patients[4], fx.svcGP, addMinutes(base, 10)), // 14:10-14:25
    bodyFor(patients[5], fx.svcPH, addMinutes(base, -15)), // 13:45-14:15
    bodyFor(patients[6], fx.svcGP, addMinutes(base, 20)), // 14:20-14:35
    bodyFor(patients[7], fx.svcPH, addMinutes(base, 5)), // 14:05-14:35
  ];
  const results = await Promise.all(bodies.map(book));
  const created = results.filter((r) => r.status === 201);
  const rejected = results.filter((r) => r.status === 409);
  assert.ok(created.length >= 1, `at least one must succeed; got ${histogram(results)}`);
  assert.equal(created.length + rejected.length, bodies.length, `only 201/409 expected; got ${histogram(results)}`);
  // Whatever won, no two active appointments for prov1 may overlap.
  const active = await M.Appointment.find({ providerId: fx.prov1._id, status: { $in: M.ACTIVE_STATUSES } }).sort({ startAt: 1 }).lean();
  for (let i = 1; i < active.length; i += 1) {
    assert.ok(active[i].startAt >= active[i - 1].endAt, `overlap between ${active[i - 1]._id} and ${active[i]._id}`);
  }
  // Locks are exactly the 5-minute ticks of the active appointments.
  const expectedLocks = active.reduce((sum, a) => sum + (a.endAt - a.startAt) / 300000, 0);
  assert.equal(await M.SlotLock.countDocuments({ providerId: fx.prov1._id }), expectedLocks);
});
