import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { setup, teardown, loginAs, app, PASSWORD } from "./helpers.js";

before(() => setup("auth"));
after(teardown);

test("health is public", async () => {
  const res = await request(app).get("/api/v1/health");
  assert.equal(res.status, 200);
  assert.equal(res.body.status, "ok");
});

test("protected routes need a session (401)", async () => {
  const res = await request(app).get("/api/v1/patients");
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, "UNAUTHENTICATED");
});

test("login validates input", async () => {
  const res = await request(app).post("/api/v1/auth/login").send({ email: "nope" });
  assert.equal(res.status, 400);
  assert.ok(res.body.error.fields.email);
});

test("wrong password is rejected", async () => {
  const res = await request(app).post("/api/v1/auth/login").send({ email: "admin@test.lc", password: "wrong" });
  assert.equal(res.status, 401);
});

test("login sets a cookie and /me returns role and clinics", async () => {
  const agent = await loginAs("reception");
  const me = await agent.get("/api/v1/auth/me");
  assert.equal(me.status, 200);
  assert.equal(me.body.data.role, "Receptionist");
  assert.equal(me.body.data.clinics.length, 1);
});

test("user can update own profile and change password", async () => {
  const agent = await loginAs("manager");
  const upd = await agent.patch("/api/v1/auth/me").send({ phone: "+880 1700 000000", jobTitle: "Operations lead" });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.data.jobTitle, "Operations lead");
  const bad = await agent.post("/api/v1/auth/change-password").send({ currentPassword: PASSWORD, newPassword: "short" });
  assert.equal(bad.status, 400);
  const ok = await agent.post("/api/v1/auth/change-password").send({ currentPassword: PASSWORD, newPassword: "NewPassw0rd" });
  assert.equal(ok.status, 200);
  const relog = await request(app).post("/api/v1/auth/login").send({ email: "manager@test.lc", password: "NewPassw0rd" });
  assert.equal(relog.status, 200);
});

test("forgot + reset password flow (simulated link)", async () => {
  const f = await request(app).post("/api/v1/auth/forgot-password").send({ email: "provider@test.lc" });
  assert.equal(f.status, 200);
  const token = f.body.data.devResetUrl.split("/").pop();
  const r = await request(app).post(`/api/v1/auth/reset-password/${token}`).send({ password: "Reset1234" });
  assert.equal(r.status, 200);
  const relog = await request(app).post("/api/v1/auth/login").send({ email: "provider@test.lc", password: "Reset1234" });
  assert.equal(relog.status, 200);
});
