// Gmail API email transport (fake fetch: nothing leaves the machine).
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown } from "./helpers.js";
import * as M from "../src/models/index.js";
import { enqueueEmail, drainEmailQueue, emailQueueIdle, setTestEmailTransport, setTestHttpFetch, deliverySummary } from "../src/services/email.js";

before(() => setup("email_gmail"));
afterEach(async () => { await emailQueueIdle(); setTestEmailTransport(null, null); setTestHttpFetch(null); });
after(teardown);

const GMAIL = {
  transport: "gmail",
  gmailClientId: "client-id.apps.googleusercontent.com",
  gmailClientSecret: "client-secret",
  gmailRefreshToken: "refresh-token",
  from: "LifeCare <lifecare.sender@gmail.com>",
  redirectTo: "",
};

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test("email is sent through the Gmail API; the access token is fetched once and reused", async () => {
  const calls = [];
  setTestEmailTransport(null, GMAIL);
  setTestHttpFetch(async (url, opts) => {
    calls.push({ url, opts });
    if (url === TOKEN_URL) return json(200, { access_token: "access-1", expires_in: 3599 });
    return json(200, { id: `gmail-${calls.length}` });
  });
  assert.equal(deliverySummary().transport, "gmail");
  assert.match(deliverySummary().smtpHost, /Gmail API/);

  const first = await enqueueEmail({ to: "patient.one@gmail.com", audience: "staff", event: "appointment.booked", subject: "Booked", text: "Hello", html: "<p>Hello</p>" });
  const second = await enqueueEmail({ to: "patient.two@gmail.com", audience: "staff", event: "appointment.booked", subject: "Booked again", text: "Hi" });
  await emailQueueIdle();
  await drainEmailQueue();

  for (const id of [first._id, second._id]) {
    const saved = await M.EmailMessage.findById(id).lean();
    assert.equal(saved.status, "sent");
    assert.equal(saved.transport, "gmail");
    assert.match(saved.providerMessageId, /^gmail-/);
  }
  const tokenCalls = calls.filter((c) => c.url === TOKEN_URL);
  const sendCalls = calls.filter((c) => c.url === SEND_URL);
  assert.equal(tokenCalls.length, 1);
  assert.equal(sendCalls.length, 2);

  const form = new URLSearchParams(tokenCalls[0].opts.body);
  assert.equal(form.get("grant_type"), "refresh_token");
  assert.equal(form.get("client_id"), GMAIL.gmailClientId);
  assert.equal(form.get("client_secret"), GMAIL.gmailClientSecret);
  assert.equal(form.get("refresh_token"), GMAIL.gmailRefreshToken);

  for (const c of sendCalls) assert.equal(c.opts.headers.authorization, "Bearer access-1");
  const mimes = sendCalls.map((c) => Buffer.from(JSON.parse(c.opts.body).raw, "base64url").toString("utf8"));
  const mime = mimes.find((m) => /^To: patient\.one@gmail\.com/m.test(m));
  assert.ok(mime, "a message to patient.one was sent");
  assert.match(mime, /^From: LifeCare <lifecare\.sender@gmail\.com>/m);
  assert.match(mime, /^To: patient\.one@gmail\.com/m);
  assert.match(mime, /^Subject: Booked/m);
  assert.match(mime, /<p>Hello<\/p>/);
});

test("a revoked refresh token is retried, then marked failed with Google's reason", async () => {
  setTestEmailTransport(null, GMAIL);
  setTestHttpFetch(async (url) => {
    if (url === TOKEN_URL) return json(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
    throw new Error("send must not be called without a token");
  });
  const msg = await enqueueEmail({ to: "patient.three@gmail.com", audience: "staff", event: "appointment.booked", subject: "Booked", text: "Hello" });
  await emailQueueIdle();
  await drainEmailQueue();
  let saved = await M.EmailMessage.findById(msg._id).lean();
  assert.equal(saved.status, "queued");
  assert.match(saved.lastError, /Gmail sign-in 400: Token has been expired or revoked\./);
  for (let i = 0; i < 2; i += 1) {
    await M.EmailMessage.updateOne({ _id: msg._id }, { $set: { nextAttemptAt: new Date(0) } });
    await emailQueueIdle();
  await drainEmailQueue();
  }
  saved = await M.EmailMessage.findById(msg._id).lean();
  assert.equal(saved.status, "failed");
});

test("a send error shows Google's message", async () => {
  setTestEmailTransport(null, GMAIL);
  setTestHttpFetch(async (url) => (url === TOKEN_URL
    ? json(200, { access_token: "access-2", expires_in: 3599 })
    : json(403, { error: { code: 403, message: "Gmail API has not been used in project 123 before or it is disabled." } })));
  const msg = await enqueueEmail({ to: "patient.four@gmail.com", audience: "staff", event: "appointment.booked", subject: "Booked", text: "Hello" });
  await emailQueueIdle();
  await drainEmailQueue();
  const saved = await M.EmailMessage.findById(msg._id).lean();
  assert.match(saved.lastError, /Gmail 403: Gmail API has not been used/);
});

test("patient (non-portal) messages are still never sent, even with Gmail on", async () => {
  let called = false;
  setTestEmailTransport(null, GMAIL);
  setTestHttpFetch(async () => { called = true; return json(200, {}); });
  const msg = await enqueueEmail({ to: "pt0001@example.test", audience: "patient", event: "appointment.booked", subject: "Booked", text: "Hello" });
  assert.equal(msg.status, "simulated");
  await emailQueueIdle();
  await drainEmailQueue();
  assert.equal(called, false);
});
