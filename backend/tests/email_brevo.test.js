// Brevo email API transport (fake fetch: nothing leaves the machine).
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown } from "./helpers.js";
import * as M from "../src/models/index.js";
import { enqueueEmail, drainEmailQueue, emailQueueIdle, setTestEmailTransport, setTestBrevoFetch, parseAddress, deliverySummary } from "../src/services/email.js";

before(() => setup("email_brevo"));
afterEach(async () => { await emailQueueIdle(); setTestEmailTransport(null, null); setTestBrevoFetch(null); });
after(teardown);

const BREVO = { transport: "brevo", brevoApiKey: "test-key", from: "LifeCare <team@lifecare-mail.org>", redirectTo: "" };

test("sender address is parsed for the API", () => {
  assert.deepEqual(parseAddress("LifeCare <team@lifecare-mail.org>"), { name: "LifeCare", email: "team@lifecare-mail.org" });
  assert.deepEqual(parseAddress("team@lifecare-mail.org"), { email: "team@lifecare-mail.org" });
});

test("email is sent through the Brevo API with the right request", async () => {
  const calls = [];
  setTestEmailTransport(null, BREVO);
  setTestBrevoFetch(async (url, opts) => {
    calls.push({ url, opts });
    return { ok: true, status: 201, json: async () => ({ messageId: "<abc@brevo>" }) };
  });
  assert.equal(deliverySummary().transport, "brevo");
  const msg = await enqueueEmail({ to: "staff.member@gmail.com", audience: "staff", event: "appointment.booked", subject: "Booked", text: "Hello", html: "<p>Hello</p>" });
  assert.equal(msg.status, "queued");
  await emailQueueIdle();
  await drainEmailQueue();
  const saved = await M.EmailMessage.findById(msg._id).lean();
  assert.equal(saved.status, "sent");
  assert.equal(saved.transport, "brevo");
  assert.equal(saved.providerMessageId, "<abc@brevo>");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.brevo.com/v3/smtp/email");
  assert.equal(calls[0].opts.headers["api-key"], "test-key");
  const body = JSON.parse(calls[0].opts.body);
  assert.deepEqual(body.sender, { name: "LifeCare", email: "team@lifecare-mail.org" });
  assert.deepEqual(body.to, [{ email: "staff.member@gmail.com" }]);
  assert.equal(body.subject, "Booked");
  assert.equal(body.htmlContent, "<p>Hello</p>");
});

test("an API error is retried, then marked failed with the reason", async () => {
  setTestEmailTransport(null, BREVO);
  setTestBrevoFetch(async () => ({ ok: false, status: 401, json: async () => ({ code: "unauthorized", message: "Key not found" }) }));
  const msg = await enqueueEmail({ to: "staff.two@gmail.com", audience: "staff", event: "appointment.booked", subject: "Booked", text: "Hello" });
  await emailQueueIdle();
  await drainEmailQueue();
  let saved = await M.EmailMessage.findById(msg._id).lean();
  assert.equal(saved.status, "queued");
  assert.match(saved.lastError, /Brevo 401: Key not found/);
  for (let i = 0; i < 2; i += 1) {
    await M.EmailMessage.updateOne({ _id: msg._id }, { $set: { nextAttemptAt: new Date(0) } });
    await emailQueueIdle();
  await drainEmailQueue();
  }
  saved = await M.EmailMessage.findById(msg._id).lean();
  assert.equal(saved.status, "failed");
});

test("patient (non-portal) messages are still never sent, even with Brevo on", async () => {
  let called = false;
  setTestEmailTransport(null, BREVO);
  setTestBrevoFetch(async () => { called = true; return { ok: true, status: 201, json: async () => ({}) }; });
  const msg = await enqueueEmail({ to: "pt0001@example.test", audience: "patient", event: "appointment.booked", subject: "Booked", text: "Hello" });
  assert.equal(msg.status, "simulated");
  await emailQueueIdle();
  await drainEmailQueue();
  assert.equal(called, false);
});
