// Notifications and email: routing by role, clinic scope, per-user isolation, preferences,
// welcome / reset emails, the patient guard and the SMTP path (with a fake nodemailer transport).
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import nodemailer from "nodemailer";
import { setup, teardown, loginAs, fx, app, futureAt } from "./helpers.js";
import * as M from "../src/models/index.js";
import { notificationsIdle, invalidateRoutingCache } from "../src/services/notifications.js";
import { setTestEmailTransport, enqueueEmail, deliverEmail, emailQueueIdle } from "../src/services/email.js";

before(() => setup("notifications"));
after(teardown);
afterEach(() => setTestEmailTransport(null, null));

const id = (d) => String(d._id);
const show = (r) => JSON.stringify(r.body);
const settle = async () => { await notificationsIdle(); await emailQueueIdle(); };
const inbox = (userDoc, event) => M.Notification.find({ userId: userDoc._id, ...(event ? { event } : {}) }).lean();

let slotHour = 8;
async function book(agent, overrides = {}) {
  slotHour += 1;
  const res = await agent.post("/api/v1/appointments").send({
    clinicId: id(fx.clinicA), providerId: id(fx.prov1), serviceId: id(fx.svcGP), patientId: id(fx.pt1),
    startAt: futureAt(3, `${String(slotHour).padStart(2, "0")}:00`).toISOString(), ...overrides,
  });
  assert.equal(res.status, 201, show(res));
  await settle();
  return res.body.data;
}

// Fake SMTP: nodemailer jsonTransport wrapped to count calls (or fail on demand).
function fakeSmtp({ fail = false } = {}) {
  const inner = nodemailer.createTransport({ jsonTransport: true });
  const calls = [];
  return {
    calls,
    sendMail: async (msg) => {
      calls.push(msg);
      if (fail) throw new Error("connect ECONNREFUSED 127.0.0.1:2525");
      return inner.sendMail(msg);
    },
  };
}

test("welcome email: no password -> set-password link logged, link works once; admin-only create", async () => {
  const admin = await loginAs("admin");
  const res = await admin.post("/api/v1/users").send({
    name: "Nora New", email: "nora@test.lc", role: "Receptionist", clinicIds: [id(fx.clinicA)],
  });
  assert.equal(res.status, 201, show(res));
  assert.equal(res.body.meta.welcomeEmail.status, "logged");
  await settle();
  const mail = await M.EmailMessage.findOne({ event: "account.created", to: "nora@test.lc" }).lean();
  assert.ok(mail, "welcome email stored");
  assert.equal(mail.sensitive, true);
  assert.doesNotMatch(mail.text, /Passw0rd/);
  const token = mail.text.match(/reset-password\/([a-f0-9]{48})/)[1];
  const set = await request(app).post(`/api/v1/auth/reset-password/${token}`).send({ password: "Chosen123" });
  assert.equal(set.status, 200, show(set));
  const again = await request(app).post(`/api/v1/auth/reset-password/${token}`).send({ password: "Chosen456" });
  assert.equal(again.status, 400, "set-password link is single use");
  const login = await request(app).post("/api/v1/auth/login").send({ email: "nora@test.lc", password: "Chosen123" });
  assert.equal(login.status, 200);
  await settle();
  const changed = await M.EmailMessage.findOne({ event: "auth.password_changed", to: "nora@test.lc" }).lean();
  assert.ok(changed, "password changed notice stored");

  const noWay = await admin.post("/api/v1/users").send({ name: "No Pass", email: "nopass@test.lc", role: "Admin", sendWelcomeEmail: false });
  assert.equal(noWay.status, 400);
  assert.ok(noWay.body.error.fields.password);
});

test("booking notifies the linked provider only; patient copy is simulated; manager off by default", async () => {
  const reception = await loginAs("reception");
  const appt = await book(reception);
  const prov = await inbox(fx.users.provider, "appointment.booked");
  assert.equal(prov.length, 1);
  assert.equal(prov[0].link, "/provider");
  assert.equal((await inbox(fx.users.manager, "appointment.booked")).length, 0, "manager booked notifications are off by default");
  assert.equal((await inbox(fx.users.reception, "appointment.booked")).length, 0, "actor is never notified");

  const patientMail = await M.EmailMessage.findOne({ event: "appointment.booked", audience: "patient" }).lean();
  assert.ok(patientMail, "patient confirmation recorded");
  assert.equal(patientMail.status, "simulated");
  assert.equal(patientMail.transport, "none");
  const provMail = await M.EmailMessage.findOne({ event: "appointment.booked", toUserId: fx.users.provider._id }).lean();
  assert.equal(provMail.status, "logged");
  assert.match(provMail.text, new RegExp(appt.refCode));
});

test("users only see and change their own notifications", async () => {
  const provider = await loginAs("provider");
  const reception = await loginAs("reception");
  const mine = await provider.get("/api/v1/notifications");
  assert.equal(mine.status, 200);
  assert.ok(mine.body.data.length >= 1);
  assert.ok(mine.body.unread >= 1);
  const theirs = await reception.get("/api/v1/notifications");
  assert.ok(!theirs.body.data.some((n) => n._id === mine.body.data[0]._id));
  const steal = await reception.post(`/api/v1/notifications/${mine.body.data[0]._id}/read`);
  assert.equal(steal.status, 404);
  const ok = await provider.post(`/api/v1/notifications/${mine.body.data[0]._id}/read`);
  assert.equal(ok.status, 200);
  assert.ok(ok.body.data.readAt);
  await provider.post("/api/v1/notifications/read-all").expect(200);
  const count = await provider.get("/api/v1/notifications/unread-count");
  assert.equal(count.body.data.unread, 0);
});

test("routing is clinic scoped: a clinic A cancellation never reaches clinic B staff", async () => {
  const admin = await loginAs("admin");
  const put = await admin.put("/api/v1/notifications/admin/routing").send({
    rules: { "appointment.cancelled": { Receptionist: { inApp: true, email: true } } },
  });
  assert.equal(put.status, 200, show(put));
  const manager = await loginAs("manager");
  const appt = await book(manager);
  const res = await manager.post(`/api/v1/appointments/${appt._id}/cancel`).send({ reasonCode: "PATIENT_REQUEST" });
  assert.equal(res.status, 200, show(res));
  await settle();
  assert.equal((await inbox(fx.users.reception, "appointment.cancelled")).length, 1, "clinic A receptionist notified");
  assert.equal((await inbox(fx.users.receptionB, "appointment.cancelled")).length, 0, "clinic B receptionist not notified");
  assert.equal((await inbox(fx.users.manager, "appointment.cancelled")).length, 0, "actor (manager) not notified");
  assert.equal((await inbox(fx.users.provider, "appointment.cancelled")).length, 1);
  await admin.post("/api/v1/notifications/admin/routing/reset").expect(200);
});

test("admin endpoints are Admin only and validate rules", async () => {
  const reception = await loginAs("reception");
  const manager = await loginAs("manager");
  for (const agent of [reception, manager]) {
    assert.equal((await agent.get("/api/v1/notifications/admin/routing")).status, 403);
    assert.equal((await agent.get("/api/v1/notifications/admin/emails")).status, 403);
    assert.equal((await agent.post("/api/v1/notifications/admin/test-email").send({})).status, 403);
  }
  const admin = await loginAs("admin");
  const routing = await admin.get("/api/v1/notifications/admin/routing");
  assert.equal(routing.status, 200);
  assert.equal(routing.body.data.delivery.transport, "outbox");
  const booked = routing.body.data.events.find((e) => e.event === "appointment.booked");
  assert.equal(booked.rules.Admin, null, "Admin not applicable to booked");
  const bad = await admin.put("/api/v1/notifications/admin/routing").send({
    rules: { "appointment.booked": { Admin: { inApp: true, email: true } }, "nope.event": { Provider: { inApp: true, email: true } } },
  });
  assert.equal(bad.status, 400);
  const emails = await admin.get("/api/v1/notifications/admin/emails").query({ audience: "patient" });
  assert.equal(emails.status, 200);
  assert.ok(emails.body.data.every((e) => e.audience === "patient" && e.status === "simulated"));
  assert.ok(emails.body.summary.simulated >= 1);
  const one = await admin.get(`/api/v1/notifications/admin/emails/${emails.body.data[0]._id}`);
  assert.ok(one.body.data.html.includes("LifeCare"));
  const testMail = await admin.post("/api/v1/notifications/admin/test-email").send({});
  assert.equal(testMail.status, 201);
  assert.equal(testMail.body.data.status, "logged");
});

test("personal preferences mute routed channels but never mandatory account emails", async () => {
  const provider = await loginAs("provider");
  const prefs = await provider.get("/api/v1/notifications/preferences");
  assert.equal(prefs.status, 200);
  const booked = prefs.body.data.events.find((e) => e.event === "appointment.booked");
  assert.equal(booked.email, true);
  assert.ok(!prefs.body.data.events.some((e) => e.event === "unmet.recorded"), "events not routed to the role are hidden");
  const put = await provider.put("/api/v1/notifications/preferences").send({
    events: [{ event: "appointment.booked", email: false }, { event: "auth.password_changed", email: false }],
  });
  assert.equal(put.status, 200);
  assert.equal(put.body.data.events.find((e) => e.event === "appointment.booked").email, false);
  assert.equal(put.body.data.events.find((e) => e.event === "auth.password_changed").email, true, "mandatory stays on");

  const before = await M.EmailMessage.countDocuments({ event: "appointment.booked", toUserId: fx.users.provider._id });
  const reception = await loginAs("reception");
  await book(reception);
  const afterCount = await M.EmailMessage.countDocuments({ event: "appointment.booked", toUserId: fx.users.provider._id });
  assert.equal(afterCount, before, "muted email not created");
  assert.ok((await inbox(fx.users.provider, "appointment.booked")).length >= 2, "in-app still delivered");
});

test("leave added by a manager: provider told, flagged appointments reach clinic A front desk only", async () => {
  const reception = await loginAs("reception");
  const day = futureAt(12, "10:00");
  await book(reception, { startAt: day.toISOString() });
  const manager = await loginAs("manager");
  const start = new Date(day); start.setHours(8, 0, 0, 0);
  const end = new Date(day); end.setHours(17, 0, 0, 0);
  const res = await manager.post("/api/v1/rosters/exceptions").send({
    providerId: id(fx.prov1), clinicId: id(fx.clinicA), type: "leave", startAt: start.toISOString(), endAt: end.toISOString(), reason: "Training",
  });
  assert.equal(res.status, 201, show(res));
  assert.ok(res.body.conflicts.flagged >= 1);
  await settle();
  assert.equal((await inbox(fx.users.provider, "roster.leave_changed")).length, 1);
  const recFlag = await inbox(fx.users.reception, "appointment.needs_reassignment");
  assert.equal(recFlag.length, 1, "one batch notification, not one per appointment");
  assert.equal(recFlag[0].severity, "warning");
  assert.equal((await inbox(fx.users.receptionB, "appointment.needs_reassignment")).length, 0);
  assert.equal((await inbox(fx.users.manager, "appointment.needs_reassignment")).length, 0, "actor excluded");
});

test("forgot password stores a reset email and still returns the dev link in outbox mode", async () => {
  const res = await request(app).post("/api/v1/auth/forgot-password").send({ email: "manager@test.lc" });
  assert.equal(res.status, 200);
  assert.ok(res.body.data.devResetUrl);
  await settle();
  const mail = await M.EmailMessage.findOne({ event: "auth.password_reset", to: "manager@test.lc" }).lean();
  assert.ok(mail);
  assert.ok(mail.text.includes(res.body.data.devResetUrl.split("/").pop()));
});

test("SMTP path: reserved demo domains skipped, redirect delivers + redacts links, patients never sent", async () => {
  const smtp = fakeSmtp();
  setTestEmailTransport(smtp, { transport: "smtp", redirectTo: "" });
  const skipped = await enqueueEmail({ to: "someone@lifecare.test", audience: "staff", event: "system.test_email", subject: "x", text: "hello" });
  assert.equal(skipped.status, "skipped");
  const patient = await enqueueEmail({ to: "real.person@gmail.com", audience: "patient", event: "appointment.booked", subject: "x", text: "hi" });
  assert.equal(patient.status, "simulated");
  // Even if a patient row is forced through delivery, the guard inside deliverEmail refuses it.
  assert.equal(await deliverEmail({ ...patient, audience: "patient" }), "simulated");
  await emailQueueIdle();
  assert.equal(smtp.calls.length, 0, "nothing reached the transport");

  setTestEmailTransport(smtp, { transport: "smtp", redirectTo: "demo-inbox@lifecare-demo.org" });
  const sent = await enqueueEmail({
    to: "provider@test.lc", audience: "staff", event: "auth.password_reset", subject: "Reset", sensitive: true,
    text: "Open http://localhost:5173/reset-password/abc123", html: '<a href="http://localhost:5173/reset-password/abc123">x</a>',
  });
  assert.equal(sent.status, "queued");
  await emailQueueIdle();
  assert.equal(smtp.calls.length, 1);
  assert.equal(smtp.calls[0].to, "demo-inbox@lifecare-demo.org");
  assert.match(smtp.calls[0].subject, /^\[for provider@test\.lc\] Reset/);
  const stored = await M.EmailMessage.findById(sent._id).lean();
  assert.equal(stored.status, "sent");
  assert.equal(stored.deliveredTo, "demo-inbox@lifecare-demo.org");
  assert.equal(stored.redacted, true);
  assert.doesNotMatch(stored.text, /abc123/);
  assert.doesNotMatch(stored.html, /abc123/);
});

test("SMTP failures retry with backoff, then fail; admin retry re-queues", async () => {
  const broken = fakeSmtp({ fail: true });
  setTestEmailTransport(broken, { transport: "smtp", redirectTo: "" });
  const msg = await enqueueEmail({ to: "ops@lifecare-demo.org", audience: "staff", event: "system.test_email", subject: "x", text: "y" });
  await emailQueueIdle();
  let row = await M.EmailMessage.findById(msg._id).lean();
  assert.equal(row.status, "queued");
  assert.equal(row.attempts, 1);
  assert.ok(row.nextAttemptAt > new Date());
  assert.match(row.lastError, /ECONNREFUSED/);
  await M.EmailMessage.updateOne({ _id: msg._id }, { $set: { attempts: 2, nextAttemptAt: new Date(0) } });
  const { drainEmailQueue } = await import("../src/services/email.js");
  await drainEmailQueue();
  row = await M.EmailMessage.findById(msg._id).lean();
  assert.equal(row.status, "failed");
  assert.equal(row.attempts, 3);

  const ok = fakeSmtp();
  setTestEmailTransport(ok, { transport: "smtp", redirectTo: "" });
  const admin = await loginAs("admin");
  const retry = await admin.post(`/api/v1/notifications/admin/emails/${msg._id}/retry`);
  assert.equal(retry.status, 200, show(retry));
  assert.equal(retry.body.data.status, "sent");
  const again = await admin.post(`/api/v1/notifications/admin/emails/${msg._id}/retry`);
  assert.equal(again.status, 422, "a sent email cannot be re-sent");
  invalidateRoutingCache();
});
