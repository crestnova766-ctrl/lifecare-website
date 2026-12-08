import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, loginAs, fx } from "./helpers.js";
import * as M from "../src/models/index.js";
import { addDays } from "../src/utils/time.js";

before(async () => {
  await setup("audit");
  const now = Date.now();
  const at = (minsAgo) => new Date(now - minsAgo * 60000);
  await M.AuditEvent.create([
    { action: "appointment.create", clinicId: fx.clinicA._id, actorUserId: fx.users.reception._id, actorEmail: "reception@test.lc", actorRole: "Receptionist", entityType: "Appointment", entityId: "a1", occurredAt: at(50) },
    { action: "appointment.cancel", clinicId: fx.clinicA._id, actorUserId: fx.users.reception._id, actorEmail: "reception@test.lc", actorRole: "Receptionist", entityType: "Appointment", entityId: "a1", occurredAt: at(40) },
    { action: "appointment.create", clinicId: fx.clinicB._id, actorUserId: fx.users.receptionB._id, actorEmail: "reception.b@test.lc", actorRole: "Receptionist", entityType: "Appointment", entityId: "b1", occurredAt: at(30) },
    { action: "access.denied", outcome: "denied", clinicId: fx.clinicB._id, actorUserId: fx.users.reception._id, actorEmail: "reception@test.lc", actorRole: "Receptionist", occurredAt: at(20) },
    { action: "user.create", clinicId: null, actorUserId: fx.users.admin._id, actorEmail: "admin@test.lc", actorRole: "Admin", entityType: "User", entityId: "u1", occurredAt: addDays(new Date(), -10) },
  ]);
});
after(teardown);

test("receptionist and provider cannot read the audit log (403)", async () => {
  const rec = await loginAs("reception");
  const res = await rec.get("/api/v1/audit");
  assert.equal(res.status, 403);
  const prov = await loginAs("provider");
  assert.equal((await prov.get("/api/v1/audit/actions")).status, 403);
});

test("admin sees all events newest first with actor and clinic populated", async () => {
  const admin = await loginAs("admin");
  const res = await admin.get("/api/v1/audit");
  assert.equal(res.status, 200);
  assert.ok(res.body.total >= 5);
  const times = res.body.data.map((r) => new Date(r.occurredAt).getTime());
  assert.deepEqual(times, [...times].sort((a, b) => b - a));
  const create = res.body.data.find((r) => r.entityId === "b1");
  assert.equal(create.actor.name, "Ben Reception");
  assert.equal(create.actorUserId, String(fx.users.receptionB._id));
  assert.equal(create.clinic.code, "CL-B");
});

test("filters: action, outcome, actor, clinic, entity type, period, paging", async () => {
  const admin = await loginAs("admin");
  const denied = await admin.get("/api/v1/audit").query({ action: "access.denied", outcome: "denied" });
  assert.equal(denied.status, 200);
  assert.ok(denied.body.data.length >= 1);
  assert.ok(denied.body.data.every((r) => r.action === "access.denied" && r.outcome === "denied"));
  const byActor = await admin.get("/api/v1/audit").query({ actorUserId: String(fx.users.receptionB._id) });
  assert.equal(byActor.body.total, 1);
  const byClinic = await admin.get("/api/v1/audit").query({ clinicId: String(fx.clinicA._id), entityType: "Appointment" });
  assert.equal(byClinic.body.total, 2);
  const recent = await admin.get("/api/v1/audit").query({ from: new Date(Date.now() - 2 * 86400000).toISOString(), to: new Date().toISOString(), action: "user.create" });
  assert.equal(recent.body.total, 0);
  const older = await admin.get("/api/v1/audit").query({ to: addDays(new Date(), -5).toISOString(), action: "user.create" });
  assert.equal(older.body.total, 1);
  const page = await admin.get("/api/v1/audit").query({ limit: 2, page: 2 });
  assert.equal(page.body.data.length, 2);
  assert.ok(page.body.total >= 5);
  const tooMany = await admin.get("/api/v1/audit").query({ limit: 500 });
  assert.equal(tooMany.status, 400);
});

test("clinic manager only sees events of own clinics", async () => {
  const mgr = await loginAs("manager"); // clinic A only
  const res = await mgr.get("/api/v1/audit");
  assert.equal(res.status, 200);
  assert.ok(res.body.data.length >= 2);
  assert.ok(res.body.data.every((r) => r.clinicId === String(fx.clinicA._id)));
  const other = await mgr.get("/api/v1/audit").query({ clinicId: String(fx.clinicB._id) });
  assert.equal(other.status, 403);
  const actions = await mgr.get("/api/v1/audit/actions");
  assert.equal(actions.status, 200);
  assert.ok(!actions.body.data.includes("user.create"));
});

test("distinct actions and no write routes", async () => {
  const admin = await loginAs("admin");
  const res = await admin.get("/api/v1/audit/actions");
  assert.equal(res.status, 200);
  for (const a of ["access.denied", "appointment.cancel", "appointment.create", "user.create"]) assert.ok(res.body.data.includes(a), a);
  const any = await M.AuditEvent.findOne().lean();
  assert.equal((await admin.delete(`/api/v1/audit/${any._id}`)).status, 404);
  assert.equal((await admin.patch(`/api/v1/audit/${any._id}`).send({ action: "x" })).status, 404);
});
