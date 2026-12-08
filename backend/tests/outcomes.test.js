// Attendance outcomes, status history and provider sessions (owner: B4).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, loginAs, fx, futureAt } from "./helpers.js";
import { Appointment, AuditEvent, AppointmentEvent } from "../src/models/index.js";
import { toYMD, addMinutes } from "../src/utils/time.js";

before(() => setup("outcomes"));
after(teardown);

let seq = 0;
async function mkAppt({ startAt, status = "booked", clinic = fx.clinicA, provider = fx.prov1, patient = fx.pt1, service = fx.svcGP, ...rest }) {
  seq += 1;
  return Appointment.create({
    refCode: `AP-9${String(seq).padStart(5, "0")}`,
    clinicId: clinic._id,
    providerId: provider._id,
    serviceId: service._id,
    patientId: patient._id,
    startAt,
    endAt: addMinutes(startAt, service.durationMin),
    status,
    ...rest,
  });
}
const past = (min = 120) => new Date(Date.now() - min * 60000);

test("check-in, seen and early attend with override, with ordered status history", async () => {
  const agent = await loginAs("reception");
  const appt = await mkAppt({ startAt: futureAt(3, "10:00") });
  const base = `/api/v1/appointments/${appt._id}`;

  const ci = await agent.post(`${base}/check-in`).send({});
  assert.equal(ci.status, 200, JSON.stringify(ci.body));
  assert.equal(ci.body.data.status, "checked_in");
  assert.ok(ci.body.data.arrivedAt);
  assert.equal(ci.body.data.patient.refCode, "PT-0001");

  const again = await agent.post(`${base}/check-in`).send({});
  assert.equal(again.status, 422);
  assert.equal(again.body.error.code, "INVALID_TRANSITION");

  const seen = await agent.post(`${base}/seen`).send({});
  assert.equal(seen.status, 200);
  assert.equal(seen.body.data.status, "checked_in");
  assert.ok(seen.body.data.seenAt);
  assert.equal((await agent.post(`${base}/seen`).send({})).status, 422);

  const noReason = await agent.post(`${base}/attend`).send({});
  assert.equal(noReason.status, 422);
  assert.equal(noReason.body.error.code, "OVERRIDE_REQUIRED");
  assert.match(noReason.body.error.message, /has not started yet/);

  const short = await agent.post(`${base}/attend`).send({ overrideReason: "ok" });
  assert.equal(short.status, 422);
  assert.equal(short.body.error.code, "OVERRIDE_REQUIRED");
  assert.ok(short.body.error.fields.overrideReason);

  const ok = await agent.post(`${base}/attend`).send({ overrideReason: "Seen early by agreement" });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.data.status, "attended");
  assert.equal(ok.body.data.attendedOverrideReason, "Seen early by agreement");
  const audit = await AuditEvent.findOne({ action: "appointment.attend_override", entityId: String(appt._id) }).lean();
  assert.ok(audit, "override audited");
  assert.equal(audit.details.reason, "Seen early by agreement");

  const ev = await agent.get(`${base}/events`);
  assert.equal(ev.status, 200);
  assert.deepEqual(ev.body.data.map((e) => [e.fromStatus, e.toStatus]), [
    ["booked", "checked_in"],
    ["checked_in", "checked_in"],
    ["checked_in", "attended"],
  ]);
  assert.equal(ev.body.data[0].actor.name, "Rae Reception");
  assert.equal(ev.body.data[0].actor.role, "Receptionist");
  assert.equal(ev.body.data[2].reason, "Seen early by agreement");
  assert.ok(await AuditEvent.findOne({ action: "appointment.check_in", entityId: String(appt._id) }));
});

test("no-show only after the scheduled start, booked only", async () => {
  const agent = await loginAs("reception");
  const future = await mkAppt({ startAt: futureAt(2, "11:00") });
  const early = await agent.post(`/api/v1/appointments/${future._id}/no-show`).send({});
  assert.equal(early.status, 422);
  assert.equal(early.body.error.code, "INVALID_TRANSITION");
  assert.equal(early.body.error.message, "A no-show can only be recorded after the scheduled start");

  const gone = await mkAppt({ startAt: past(90) });
  const ns = await agent.post(`/api/v1/appointments/${gone._id}/no-show`).send({ reason: "Did not arrive" });
  assert.equal(ns.status, 200, JSON.stringify(ns.body));
  assert.equal(ns.body.data.status, "no_show");
  const evs = await AppointmentEvent.find({ appointmentId: gone._id }).lean();
  assert.equal(evs.length, 1);
  assert.equal(evs[0].toStatus, "no_show");
  assert.equal(evs[0].reason, "Did not arrive");

  // Invalid transitions from a terminal state
  for (const action of ["check-in", "attend", "no-show", "seen"]) {
    const r = await agent.post(`/api/v1/appointments/${gone._id}/${action}`).send({});
    assert.equal(r.status, 422, action);
    assert.equal(r.body.error.code, "INVALID_TRANSITION", action);
  }

  const arrived = await mkAppt({ startAt: past(30), status: "checked_in", arrivedAt: past(40) });
  const nsArrived = await agent.post(`/api/v1/appointments/${arrived._id}/no-show`).send({});
  assert.equal(nsArrived.status, 422);
  assert.equal(nsArrived.body.error.code, "INVALID_TRANSITION");
});

test("attend after start needs no override; cancelled cannot be attended", async () => {
  const agent = await loginAs("manager");
  const a = await mkAppt({ startAt: past(60) });
  const r = await agent.post(`/api/v1/appointments/${a._id}/attend`).send({});
  assert.equal(r.status, 200);
  assert.equal(r.body.data.status, "attended");
  assert.equal(r.body.data.attendedOverrideReason, null);
  assert.ok(await AuditEvent.findOne({ action: "appointment.attend", entityId: String(a._id) }));

  const c = await mkAppt({ startAt: past(60), status: "cancelled" });
  const rc = await agent.post(`/api/v1/appointments/${c._id}/attend`).send({});
  assert.equal(rc.status, 422);
  assert.equal(rc.body.error.code, "INVALID_TRANSITION");
});

test("concurrent check-ins apply once", async () => {
  const agent = await loginAs("reception");
  const a = await mkAppt({ startAt: futureAt(4, "09:00") });
  const results = await Promise.all([1, 2, 3].map(() => agent.post(`/api/v1/appointments/${a._id}/check-in`).send({})));
  const codes = results.map((r) => r.status).sort();
  assert.equal(codes.filter((c) => c === 200).length, 1, JSON.stringify(codes));
  assert.ok(codes.every((c) => [200, 409, 422].includes(c)), JSON.stringify(codes));
  assert.equal(await AppointmentEvent.countDocuments({ appointmentId: a._id }), 1);
});

test("clinic scope and roles are enforced on outcomes", async () => {
  const a = await mkAppt({ startAt: futureAt(2, "14:00") });
  const other = await loginAs("receptionB");
  const r = await other.post(`/api/v1/appointments/${a._id}/check-in`).send({});
  assert.equal(r.status, 403);
  const denied = await AuditEvent.findOne({ action: "access.denied", entityId: String(a._id), actorEmail: "reception.b@test.lc" }).lean();
  assert.ok(denied, "denied access audited");
  assert.equal((await other.get(`/api/v1/appointments/${a._id}/events`)).status, 403);

  const provider = await loginAs("provider");
  assert.equal((await provider.post(`/api/v1/appointments/${a._id}/check-in`).send({})).status, 403);

  const reception = await loginAs("reception");
  assert.equal((await reception.post("/api/v1/appointments/0123456789abcdef01234567/check-in").send({})).status, 404);
  const still = await Appointment.findById(a._id).lean();
  assert.equal(still.status, "booked");
});

test("provider sessions: own sessions with refCode + alias only", async () => {
  const day = futureAt(6, "09:00");
  const a = await mkAppt({ startAt: day });
  await mkAppt({ startAt: addMinutes(day, 30), status: "rescheduled" });
  const provider = await loginAs("provider");
  const res = await provider.get("/api/v1/provider/sessions").query({ date: toYMD(day) });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const { provider: p, days } = res.body.data;
  assert.equal(p.code, "PR-01");
  assert.equal(days.length, 1);
  assert.equal(days[0].date, toYMD(day));
  assert.equal(days[0].blocks.length, 1);
  assert.equal(days[0].blocks[0].start, "08:00");
  assert.equal(days[0].blocks[0].clinic.name, "Clinic A");
  assert.equal(days[0].blocks[0].breaks[0].label, "Lunch");
  assert.equal(days[0].appointments.length, 1, "rescheduled rows hidden");
  const appt = days[0].appointments[0];
  assert.equal(appt._id, String(a._id));
  assert.deepEqual(Object.keys(appt.patient).sort(), ["alias", "refCode"]);
  assert.equal(appt.service.name, "GP consultation");
  const raw = JSON.stringify(res.body);
  assert.ok(!raw.includes("pt0001@example.test"), "no contact details");
  assert.ok(!raw.includes("simEmail") && !raw.includes("simPhone"));

  const week = await provider.get("/api/v1/provider/sessions").query({ from: toYMD(day), to: toYMD(new Date(day.getTime() + 6 * 86400000)) });
  assert.equal(week.status, 200);
  assert.equal(week.body.data.days.length, 7);
});

test("provider sessions: access rules", async () => {
  const provider = await loginAs("provider");
  const other = await provider.get("/api/v1/provider/sessions").query({ providerId: String(fx.prov2._id) });
  assert.equal(other.status, 403);
  assert.ok(await AuditEvent.findOne({ action: "access.denied", entityId: String(fx.prov2._id), actorEmail: "provider@test.lc" }));
  assert.equal((await provider.get("/api/v1/provider/sessions").query({ providerId: String(fx.prov1._id) })).status, 200);

  const manager = await loginAs("manager"); // clinic A only
  assert.equal((await manager.get("/api/v1/provider/sessions")).status, 400);
  assert.equal((await manager.get("/api/v1/provider/sessions").query({ providerId: String(fx.prov1._id) })).status, 200);
  assert.equal((await manager.get("/api/v1/provider/sessions").query({ providerId: String(fx.prov2._id) })).status, 403);

  const admin = await loginAs("admin");
  assert.equal((await admin.get("/api/v1/provider/sessions").query({ providerId: String(fx.prov2._id) })).status, 200);
  const tooLong = await admin.get("/api/v1/provider/sessions").query({ providerId: String(fx.prov2._id), from: "2026-01-01", to: "2026-03-01" });
  assert.equal(tooLong.status, 400);

  const reception = await loginAs("reception");
  assert.equal((await reception.get("/api/v1/provider/sessions").query({ providerId: String(fx.prov1._id) })).status, 403);
});
