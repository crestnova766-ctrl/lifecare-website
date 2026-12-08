import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { setup, teardown, loginAs, app, fx } from "./helpers.js";
import { AuditEvent, Provider, User } from "../src/models/index.js";

let admin;
before(async () => {
  await setup("users");
  admin = await loginAs("admin");
});
after(teardown);

const newUser = (over = {}) => ({
  name: "Tess Temp",
  email: `tess.${Math.random().toString(36).slice(2, 8)}@test.lc`,
  role: "Receptionist",
  clinicIds: [String(fx.clinicA._id)],
  password: "Welcome123",
  ...over,
});

test("receptionist and manager cannot reach /users (403 + audit)", async () => {
  const rec = await loginAs("reception");
  const res = await rec.get("/api/v1/users");
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, "FORBIDDEN");
  const mgr = await loginAs("manager");
  assert.equal((await mgr.post("/api/v1/users").send(newUser())).status, 403);
  const denied = await AuditEvent.countDocuments({ action: "access.denied", actorEmail: "reception@test.lc" });
  assert.ok(denied >= 1);
});

test("unauthenticated /users is 401", async () => {
  const res = await request(app).get("/api/v1/users");
  assert.equal(res.status, 401);
});

test("admin lists users with filters and never sees passwordHash", async () => {
  const all = await admin.get("/api/v1/users");
  assert.equal(all.status, 200);
  assert.equal(all.body.total, 5);
  assert.ok(all.body.data.every((u) => u.passwordHash === undefined));
  const recs = await admin.get("/api/v1/users").query({ role: "Receptionist" });
  assert.equal(recs.body.total, 2);
  const inB = await admin.get("/api/v1/users").query({ clinicId: String(fx.clinicB._id) });
  assert.deepEqual(inB.body.data.map((u) => u.email), ["reception.b@test.lc"]);
  const q = await admin.get("/api/v1/users").query({ q: "MIA" });
  assert.equal(q.body.total, 1);
  const rx = await admin.get("/api/v1/users").query({ q: ".*(" }); // regex chars are escaped
  assert.equal(rx.status, 200);
  assert.equal(rx.body.total, 0);
  const bad = await admin.get("/api/v1/users").query({ role: "Doctor" });
  assert.equal(bad.status, 400);
});

test("admin creates a user (201, audit, login works, duplicate email 409)", async () => {
  const body = newUser({ email: "New.Person@Test.LC", jobTitle: "Front desk" });
  const res = await admin.post("/api/v1/users").send(body);
  assert.equal(res.status, 201);
  assert.equal(res.body.data.email, "new.person@test.lc");
  assert.equal(res.body.data.role, "Receptionist");
  assert.deepEqual(res.body.data.clinicIds, [String(fx.clinicA._id)]);
  assert.equal(res.body.data.passwordHash, undefined);
  const audit = await AuditEvent.findOne({ action: "user.create", entityId: res.body.data._id });
  assert.ok(audit);
  const login = await request(app).post("/api/v1/auth/login").send({ email: "new.person@test.lc", password: "Welcome123" });
  assert.equal(login.status, 200);
  const dup = await admin.post("/api/v1/users").send({ ...body, email: "new.person@test.lc" });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, "DUPLICATE");
  assert.ok(dup.body.error.fields.email);
});

test("create validates input (400)", async () => {
  const res = await admin.post("/api/v1/users").send({ name: "X", email: "nope", role: "Boss", password: "short" });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, "VALIDATION_ERROR");
  for (const f of ["name", "email", "role", "password"]) assert.ok(res.body.error.fields[f], `field ${f}`);
  const noClinic = await admin.post("/api/v1/users").send(newUser({ clinicIds: [] }));
  assert.equal(noClinic.status, 400);
  assert.ok(noClinic.body.error.fields.clinicIds);
  const ghostClinic = await admin.post("/api/v1/users").send(newUser({ clinicIds: ["0123456789abcdef01234567"] }));
  assert.equal(ghostClinic.status, 400);
});

test("provider role requires providerId and links Provider.userId", async () => {
  const missing = await admin.post("/api/v1/users").send(newUser({ role: "Provider" }));
  assert.equal(missing.status, 400);
  assert.ok(missing.body.error.fields.providerId);
  // prov1 is already linked to provider@test.lc
  const taken = await admin.post("/api/v1/users").send(newUser({ role: "Provider", providerId: String(fx.prov1._id) }));
  assert.equal(taken.status, 409);
  const ok = await admin.post("/api/v1/users").send(newUser({ role: "Provider", providerId: String(fx.prov2._id), clinicIds: [] }));
  assert.equal(ok.status, 201);
  assert.equal(ok.body.data.providerId, String(fx.prov2._id));
  assert.equal(ok.body.data.provider.code, "PR-02");
  assert.deepEqual(ok.body.data.clinicIds, [String(fx.clinicB._id)]); // defaulted from the provider
  const prov = await Provider.findById(fx.prov2._id).lean();
  assert.equal(String(prov.userId), ok.body.data._id);

  // Changing the role away from Provider clears the link on both sides.
  const upd = await admin.patch(`/api/v1/users/${ok.body.data._id}`).send({ role: "Receptionist" });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.data.providerId, null);
  const prov2 = await Provider.findById(fx.prov2._id).lean();
  assert.equal(prov2.userId, undefined);
});

test("get and patch a user; update is audited with before/after", async () => {
  const created = (await admin.post("/api/v1/users").send(newUser())).body.data;
  const got = await admin.get(`/api/v1/users/${created._id}`);
  assert.equal(got.status, 200);
  assert.equal(got.body.data.email, created.email);
  assert.equal((await admin.get("/api/v1/users/0123456789abcdef01234567")).status, 404);
  assert.equal((await admin.get("/api/v1/users/not-an-id")).status, 404);

  const res = await admin.patch(`/api/v1/users/${created._id}`).send({
    role: "ClinicManager",
    clinicIds: [String(fx.clinicA._id), String(fx.clinicB._id)],
    jobTitle: "Ops",
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.role, "ClinicManager");
  assert.equal(res.body.data.clinics.length, 2);
  const audit = await AuditEvent.findOne({ action: "user.update", entityId: created._id }).lean();
  assert.equal(audit.details.before.role, "Receptionist");
  assert.equal(audit.details.after.role, "ClinicManager");
  assert.equal(audit.details.after.clinicIds.length, 2);

  const bad = await admin.patch(`/api/v1/users/${created._id}`).send({ clinicIds: ["bad"] });
  assert.equal(bad.status, 400);
  const toProvider = await admin.patch(`/api/v1/users/${created._id}`).send({ role: "Provider" });
  assert.equal(toProvider.status, 400);
});

test("deactivate/activate; cannot deactivate yourself", async () => {
  const self = await admin.post(`/api/v1/users/${fx.users.admin._id}/deactivate`);
  assert.equal(self.status, 422);
  const ownRole = await admin.patch(`/api/v1/users/${fx.users.admin._id}`).send({ role: "Receptionist" });
  assert.equal(ownRole.status, 422);

  const body = newUser();
  const created = (await admin.post("/api/v1/users").send(body)).body.data;
  const off = await admin.post(`/api/v1/users/${created._id}/deactivate`);
  assert.equal(off.status, 200);
  assert.equal(off.body.data.isActive, false);
  const login = await request(app).post("/api/v1/auth/login").send({ email: body.email, password: body.password });
  assert.equal(login.status, 403);
  const inactive = await admin.get("/api/v1/users").query({ active: "false" });
  assert.ok(inactive.body.data.some((u) => u._id === created._id));
  const on = await admin.post(`/api/v1/users/${created._id}/activate`);
  assert.equal(on.status, 200);
  assert.equal(on.body.data.isActive, true);
  assert.ok(await AuditEvent.exists({ action: "user.deactivate", entityId: created._id }));
  assert.ok(await AuditEvent.exists({ action: "user.activate", entityId: created._id }));
});

test("admin reset-password sets mustChangePassword and the new password works", async () => {
  const body = newUser();
  const created = (await admin.post("/api/v1/users").send(body)).body.data;
  const weak = await admin.post(`/api/v1/users/${created._id}/reset-password`).send({ password: "abc" });
  assert.equal(weak.status, 400);
  const res = await admin.post(`/api/v1/users/${created._id}/reset-password`).send({ password: "Temp4567x" });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.mustChangePassword, true);
  assert.equal(res.body.data.passwordHash, undefined);
  const login = await request(app).post("/api/v1/auth/login").send({ email: body.email, password: "Temp4567x" });
  assert.equal(login.status, 200);
  assert.equal(login.body.data.mustChangePassword, true);
  assert.ok(await AuditEvent.exists({ action: "user.password_reset_by_admin", entityId: created._id }));
  const stored = await User.findById(created._id).select("+passwordHash").lean();
  assert.ok(stored.passwordHash.startsWith("$2"));
});
