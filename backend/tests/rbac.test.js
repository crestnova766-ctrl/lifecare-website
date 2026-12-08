// Role-based access control: server-side enforcement (owner: SUP-QA).
// 401 without a session, 403 for the wrong role, 403 + "access.denied" audit row for another clinic's records.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { setup, teardown, loginAs, app, fx, futureAt } from "./helpers.js";
import * as M from "../src/models/index.js";
import { addMinutes, toYMD } from "../src/utils/time.js";

let clinicAAppt; // a future booked appointment at clinic A, inserted directly (independent of the booking API)

const denied = (filter) => M.AuditEvent.countDocuments({ action: "access.denied", outcome: "denied", ...filter });
const show = (res) => `${res.status} ${JSON.stringify(res.body)}`;

before(async () => {
  await setup("rbac");
  const startAt = futureAt(4, "09:00");
  clinicAAppt = await M.Appointment.create({
    refCode: "AP-900001",
    clinicId: fx.clinicA._id,
    providerId: fx.prov1._id,
    serviceId: fx.svcGP._id,
    patientId: fx.pt1._id,
    startAt,
    endAt: addMinutes(startAt, 15),
    status: "booked",
    bookedBy: fx.users.reception._id,
  });
});
after(teardown);

test("no session -> 401 UNAUTHENTICATED on protected routes", async () => {
  const routes = [
    ["get", "/api/v1/patients"],
    ["get", "/api/v1/appointments"],
    ["post", "/api/v1/appointments"],
    ["get", `/api/v1/appointments/${clinicAAppt?._id || "000000000000000000000000"}`],
    ["get", "/api/v1/users"],
    ["get", "/api/v1/analytics/kpis"],
    ["get", "/api/v1/dashboard/operational"],
    ["get", "/api/v1/scenarios"],
    ["get", "/api/v1/audit"],
    ["put", "/api/v1/policies/global"],
    ["get", "/api/v1/auth/me"],
  ];
  for (const [method, path] of routes) {
    const res = await request(app)[method](path).send({});
    assert.equal(res.status, 401, `${method.toUpperCase()} ${path} -> ${show(res)}`);
    assert.equal(res.body.error?.code, "UNAUTHENTICATED", `${method.toUpperCase()} ${path}`);
  }
});

test("invalid or tampered token -> 401", async () => {
  const res = await request(app).get("/api/v1/patients").set("Authorization", "Bearer not.a.valid.token");
  assert.equal(res.status, 401, show(res));
  const res2 = await request(app).get("/api/v1/patients").set("Cookie", "lc_token=garbage");
  assert.equal(res2.status, 401, show(res2));
});

test("positive controls: allowed roles get 200", async () => {
  const admin = await loginAs("admin");
  const users = await admin.get("/api/v1/users");
  assert.equal(users.status, 200, `Admin GET /users -> ${show(users)}`);
  const reception = await loginAs("reception");
  const patients = await reception.get("/api/v1/patients");
  assert.equal(patients.status, 200, `Receptionist GET /patients -> ${show(patients)}`);
  const manager = await loginAs("manager");
  const kpis = await manager.get("/api/v1/analytics/kpis").query({ clinicId: String(fx.clinicA._id) });
  assert.equal(kpis.status, 200, `ClinicManager GET /analytics/kpis (own clinic) -> ${show(kpis)}`);
});

test("Provider -> 403 on /patients, /users, /analytics/kpis (and audited)", async () => {
  const provider = await loginAs("provider");
  const before = await denied({ actorUserId: fx.users.provider._id });
  const checks = [
    () => provider.get("/api/v1/patients"),
    () => provider.post("/api/v1/patients").send({ alias: "X. Test" }),
    () => provider.get("/api/v1/users"),
    () => provider.get("/api/v1/analytics/kpis").query({ clinicId: String(fx.clinicA._id) }),
  ];
  for (const call of checks) {
    const res = await call();
    assert.equal(res.status, 403, `Provider ${res.req?.method} ${res.req?.path} -> ${show(res)}`);
    assert.equal(res.body.error?.code, "FORBIDDEN");
  }
  const afterCount = await denied({ actorUserId: fx.users.provider._id });
  assert.ok(afterCount >= before + checks.length, `expected ${checks.length} access.denied audit rows for the provider, got ${afterCount - before}`);
});

test("Provider cannot add leave for another provider (403)", async () => {
  const provider = await loginAs("provider");
  const day = futureAt(8, "08:00");
  const res = await provider.post("/api/v1/rosters/exceptions").send({
    providerId: String(fx.prov2._id),
    clinicId: String(fx.clinicB._id),
    type: "leave",
    startAt: day.toISOString(),
    endAt: addMinutes(day, 9 * 60).toISOString(),
    reason: "Not my roster",
  });
  assert.equal(res.status, 403, show(res));
  assert.equal(await M.RosterException.countDocuments({ providerId: fx.prov2._id }), 0);
});

test("Receptionist -> 403 on /users, /scenarios, /policies/global", async () => {
  const reception = await loginAs("reception");
  const checks = [
    () => reception.get("/api/v1/users"),
    () => reception.post("/api/v1/users").send({ name: "Eve", email: "eve@test.lc", role: "Admin", clinicIds: [], password: "Passw0rd!x" }),
    () => reception.get("/api/v1/scenarios"),
    () => reception.post("/api/v1/scenarios/preview").send({
      clinicId: String(fx.clinicA._id), baselineFrom: "2026-01-01", baselineTo: "2026-01-31",
      assumptions: { reminderCoveragePct: 90, appointmentLengthByService: {}, reservedSlotsPct: 0, overbookingPct: 0 },
    }),
    () => reception.put("/api/v1/policies/global").send({ lateCancelWindowHours: 12 }),
  ];
  for (const call of checks) {
    const res = await call();
    assert.equal(res.status, 403, `Receptionist ${res.req?.method} ${res.req?.path} -> ${show(res)}`);
    assert.equal(res.body.error?.code, "FORBIDDEN");
  }
  const policy = await M.Policy.findOne({ clinicId: null }).lean();
  assert.equal(policy.lateCancelWindowHours, 24, "global policy must be unchanged");
  assert.equal(await M.User.countDocuments({ email: "eve@test.lc" }), 0, "no user may be created");
});

test("ClinicManager (clinic A) cannot read clinic B analytics (403)", async () => {
  const manager = await loginAs("manager");
  const res = await manager.get("/api/v1/analytics/kpis").query({ clinicId: String(fx.clinicB._id) });
  assert.equal(res.status, 403, show(res));
});

test("receptionB cannot VIEW a clinic-A appointment: 403 + access.denied audit", async () => {
  const receptionB = await loginAs("receptionB");
  const before = await denied({ actorUserId: fx.users.receptionB._id, clinicId: fx.clinicA._id });
  const res = await receptionB.get(`/api/v1/appointments/${clinicAAppt._id}`);
  assert.equal(res.status, 403, show(res));
  assert.equal(res.body.error?.code, "FORBIDDEN");
  const afterCount = await denied({ actorUserId: fx.users.receptionB._id, clinicId: fx.clinicA._id });
  assert.equal(afterCount, before + 1, "one access.denied audit row (actor receptionB, clinic A) expected");
});

test("receptionB cannot CANCEL a clinic-A appointment: 403, unchanged, audited", async () => {
  const receptionB = await loginAs("receptionB");
  const before = await denied({ actorUserId: fx.users.receptionB._id, clinicId: fx.clinicA._id });
  const res = await receptionB.post(`/api/v1/appointments/${clinicAAppt._id}/cancel`).send({ reasonCode: "PATIENT_REQUEST", note: "cross-clinic attempt" });
  assert.equal(res.status, 403, show(res));
  const fresh = await M.Appointment.findById(clinicAAppt._id).lean();
  assert.equal(fresh.status, "booked", "appointment must stay booked");
  assert.equal(fresh.cancelledAt, undefined);
  const row = await M.AuditEvent.findOne({
    action: "access.denied", outcome: "denied", actorUserId: fx.users.receptionB._id, clinicId: fx.clinicA._id,
  }).sort({ occurredAt: -1 }).lean();
  assert.ok(row, "access.denied audit row missing");
  const afterCount = await denied({ actorUserId: fx.users.receptionB._id, clinicId: fx.clinicA._id });
  assert.equal(afterCount, before + 1);
});

test("receptionB cannot check in / reschedule a clinic-A appointment (403)", async () => {
  const receptionB = await loginAs("receptionB");
  const checkIn = await receptionB.post(`/api/v1/appointments/${clinicAAppt._id}/check-in`).send({});
  assert.equal(checkIn.status, 403, `check-in -> ${show(checkIn)}`);
  const resched = await receptionB.post(`/api/v1/appointments/${clinicAAppt._id}/reschedule`).send({ startAt: futureAt(4, "09:30").toISOString() });
  assert.equal(resched.status, 403, `reschedule -> ${show(resched)}`);
  const fresh = await M.Appointment.findById(clinicAAppt._id).lean();
  assert.equal(fresh.status, "booked");
  assert.equal(new Date(fresh.startAt).getTime(), new Date(clinicAAppt.startAt).getTime());
});

test("receptionB list is scoped to clinic B (no clinic-A rows)", async () => {
  const receptionB = await loginAs("receptionB");
  const res = await receptionB.get("/api/v1/appointments");
  assert.equal(res.status, 200, show(res));
  const foreign = (res.body.data || []).filter((a) => String(a.clinic?._id) === String(fx.clinicA._id));
  assert.equal(foreign.length, 0, "clinic-A appointments leaked to a clinic-B receptionist");
});

test("Provider session view exposes no patient contact details", async () => {
  const provider = await loginAs("provider");
  const res = await provider.get("/api/v1/provider/sessions").query({ date: toYMD(futureAt(4)) });
  assert.equal(res.status, 200, show(res));
  const text = JSON.stringify(res.body);
  assert.ok(!text.includes("pt0001@example.test"), "provider view must not expose patient simEmail");
});
