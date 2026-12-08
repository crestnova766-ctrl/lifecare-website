// Email service: templates, the email log/queue (EmailMessage) and delivery.
// Safety rules (enforced HERE, not at call sites):
//  1. Patient messages are never handed to a transport: they are stored as "simulated".
//  2. Default transport "outbox" stores emails and sends nothing. "smtp", "brevo" or "gmail" (HTTP APIs) is opt-in via env.
//  3. Reserved demo domains (.test, .example, .invalid, .localhost, example.com/org/net) are never sent
//     to directly; set EMAIL_REDIRECT_TO to deliver demo emails to one real inbox instead.
//  4. Emails carrying a credential link (set-password / reset) are redacted once delivered, and
//     always redacted in production outbox mode. Passwords are never emailed.
import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer/index.js";
import { EmailMessage } from "../models/index.js";
import { env } from "../config/env.js";

const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MIN = [1, 5, 15];
const LOCK_STALE_MS = 2 * 60_000;
const REDACTED = "[link removed after delivery - request a new one if needed]";
const RESERVED_DOMAIN = /(\.test|\.example|\.invalid|\.localhost|\.local)$|^(example\.(com|org|net))$/i;

let smtpTransport = null;
let testTransport = null; // tests inject nodemailer jsonTransport here
let testConfig = null;
let testFetch = null; // tests inject a fake fetch for the Brevo and Gmail APIs
let gmailToken = null; // cached Gmail access token: { value, expiresAt }

export const REAL_TRANSPORTS = Object.freeze(["smtp", "brevo", "gmail"]);
export const isRealTransport = (t) => REAL_TRANSPORTS.includes(t);
const BREVO_URL = "https://api.brevo.com/v3/smtp/email";
const GMAIL_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMAIL_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const API_HOSTS = { brevo: "api.brevo.com (Brevo email API)", gmail: "gmail.googleapis.com (Gmail API)" };

// ---------- config ----------
export function emailConfig() {
  if (testConfig) return { ...env.email, ...testConfig };
  return env.email;
}

export function deliverySummary() {
  const c = emailConfig();
  return {
    transport: c.transport,
    from: c.from,
    redirectTo: !!c.redirectTo,
    smtpHost: c.transport === "smtp" ? (c.smtpHost || null) : API_HOSTS[c.transport] || null,
  };
}

// Test hook: setTestEmailTransport(nodemailer.createTransport({jsonTransport:true}), {transport:"smtp", redirectTo})
export function setTestEmailTransport(transport, config = null) {
  testTransport = transport;
  testConfig = config;
}

export function setTestHttpFetch(fn) {
  testFetch = fn;
  gmailToken = null;
}
export const setTestBrevoFetch = setTestHttpFetch;

// "LifeCare <team@example.com>" -> { name: "LifeCare", email: "team@example.com" }
export function parseAddress(from) {
  const m = String(from || "").match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].trim() || undefined, email: m[2].trim() } : { email: String(from || "").trim() };
}

// One HTTPS call with a 15 s timeout. Returns the response and its JSON body ({} if none).
async function fetchJson(url, init) {
  if (env.isTest && !testFetch) throw new Error("Network calls are disabled in tests");
  const doFetch = testFetch || globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await doFetch(url, { ...init, signal: controller.signal });
    const body = await res.json().catch(() => ({}));
    return { res, body };
  } finally {
    clearTimeout(timer);
  }
}

// Brevo transactional email API (HTTPS, port 443). Throws on any non-2xx answer.
async function sendViaBrevo(cfg, mail) {
  const { res, body } = await fetchJson(BREVO_URL, {
    method: "POST",
    headers: { "api-key": cfg.brevoApiKey, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: parseAddress(mail.from),
      to: [{ email: mail.to }],
      subject: mail.subject,
      textContent: mail.text,
      ...(mail.html ? { htmlContent: mail.html } : {}),
    }),
  });
  if (!res.ok) throw new Error(`Brevo ${res.status}: ${body.message || body.code || "request failed"}`);
  return { messageId: body.messageId || null };
}

// Gmail API: swaps the stored refresh token for a short-lived access token (cached until a minute before expiry).
async function gmailAccessToken(cfg) {
  if (gmailToken && gmailToken.expiresAt > Date.now() + 60_000) return gmailToken.value;
  const { res, body } = await fetchJson(GMAIL_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: cfg.gmailClientId,
      client_secret: cfg.gmailClientSecret,
      refresh_token: cfg.gmailRefreshToken,
    }).toString(),
  });
  if (!res.ok || !body.access_token) {
    throw new Error(`Gmail sign-in ${res.status}: ${body.error_description || body.error || "token request failed"}`);
  }
  gmailToken = { value: body.access_token, expiresAt: Date.now() + (Number(body.expires_in) || 3600) * 1000 };
  return gmailToken.value;
}

// Gmail API send (HTTPS, port 443). Sends as the Google account that created the refresh token,
// so EMAIL_FROM should use that account's address.
async function sendViaGmail(cfg, mail) {
  const token = await gmailAccessToken(cfg);
  const raw = await new MailComposer(mail).compile().build();
  const { res, body } = await fetchJson(GMAIL_SEND_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ raw: raw.toString("base64url") }),
  });
  if (res.status === 401) gmailToken = null;
  if (!res.ok) throw new Error(`Gmail ${res.status}: ${body.error?.message || "request failed"}`);
  return { messageId: body.id || null };
}

function sendMail(cfg, mail) {
  if (cfg.transport === "brevo") return sendViaBrevo(cfg, mail);
  if (cfg.transport === "gmail") return sendViaGmail(cfg, mail);
  return getTransport().sendMail(mail);
}

function getTransport() {
  if (testTransport) return testTransport;
  if (!smtpTransport) {
    const c = emailConfig();
    smtpTransport = nodemailer.createTransport({
      host: c.smtpHost,
      port: c.smtpPort,
      secure: c.smtpSecure,
      auth: c.smtpUser ? { user: c.smtpUser, pass: c.smtpPass } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }
  return smtpTransport;
}

export function isReservedAddress(address) {
  const domain = String(address || "").split("@")[1] || "";
  return !domain || RESERVED_DOMAIN.test(domain);
}

// ---------- templates ----------
const esc = (v) => String(v ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function absoluteUrl(path) {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return `${env.clientUrl.replace(/\/$/, "")}${path.startsWith("/") ? "" : "/"}${path}`;
}

// renderEmail({ heading, greeting, paragraphs:[], details:[[label,value]], action:{label,url}, note }) -> {text, html}
export function renderEmail({ heading, greeting, paragraphs = [], details = [], action = null, note = null }) {
  const url = action?.url ? absoluteUrl(action.url) : null;
  const text = [
    heading,
    "",
    greeting || null,
    ...paragraphs,
    details.length ? "" : null,
    ...details.map(([k, v]) => `${k}: ${v}`),
    url ? "" : null,
    url ? `${action.label}: ${url}` : null,
    note ? "" : null,
    note,
    "",
    "-- LifeCare. This is an automated message, please do not reply.",
  ].filter((l) => l !== null).join("\n");

  const detailRows = details.map(([k, v]) => `
          <tr><td style="padding:6px 0;color:#6B7280;font-size:13px;width:38%;vertical-align:top">${esc(k)}</td>
          <td style="padding:6px 0;color:#292D32;font-size:14px;font-weight:500">${esc(v)}</td></tr>`).join("");
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#F4F5F7;font-family:Poppins,Segoe UI,Arial,sans-serif;color:#292D32">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F5F7;padding:28px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:22px;overflow:hidden">
        <tr><td style="padding:22px 28px;background:linear-gradient(160deg,#E6F6EE 0%,#CDEEDD 100%)">
          <span style="font-size:22px;font-weight:700;letter-spacing:-0.01em"><span style="color:#0B3F8F">Life</span><span style="color:#3DA444">Care</span></span>
        </td></tr>
        <tr><td style="padding:26px 28px 8px">
          <h1 style="margin:0 0 14px;font-size:20px;font-weight:600;color:#292D32">${esc(heading)}</h1>
          ${greeting ? `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">${esc(greeting)}</p>` : ""}
          ${paragraphs.map((p) => `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151">${esc(p)}</p>`).join("")}
          ${details.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 14px;border-top:1px solid #EEF0F2;border-bottom:1px solid #EEF0F2">${detailRows}</table>` : ""}
          ${url ? `<p style="margin:18px 0 8px"><a href="${esc(url)}" style="display:inline-block;background:#292D32;color:#FFFFFF;text-decoration:none;padding:12px 26px;border-radius:999px;font-size:14px;font-weight:500">${esc(action.label)}</a></p>
          <p style="margin:0 0 12px;font-size:12px;color:#6B7280;word-break:break-all">Or open: ${esc(url)}</p>` : ""}
          ${note ? `<p style="margin:12px 0;font-size:12px;color:#6B7280;line-height:1.5">${esc(note)}</p>` : ""}
        </td></tr>
        <tr><td style="padding:16px 28px 24px;font-size:11px;color:#9CA3AF">LifeCare. This is an automated message, please do not reply.</td></tr>
      </table>
    </td></tr>
  </table></body></html>`;
  return { text, html };
}

function redactLinks(doc) {
  const urlRx = /https?:\/\/[^\s"'<>]+/g;
  const codeRx = /\b\d{6}\b/g; // one-time sign-in codes (customer portal)
  return {
    text: String(doc.text || "").replace(urlRx, REDACTED).replace(codeRx, "******"),
    html: doc.html ? String(doc.html).replace(/href="[^"]*"/g, 'href="#"').replace(urlRx, REDACTED).replace(codeRx, "******") : doc.html,
    redacted: true,
  };
}

// Staff email can be delivered. Customer-portal email (sign-in codes the customer asked for) follows the
// same rules only while the portal is enabled. Reminder-style patient messages stay simulated.
function deliverableAudience(audience) {
  return audience === "staff" || (audience === "customer" && env.customer.enabled);
}

// ---------- queue ----------
let draining = null;

// Store an email and decide its fate. Returns the created EmailMessage (lean).
export async function enqueueEmail({ to, toUserId = null, patientId = null, audience = "staff", event, subject, text, html, sensitive = false, clinicId = null }) {
  const cfg = emailConfig();
  const address = String(to || "").trim().toLowerCase();
  const doc = {
    to: address, toUserId, patientId, audience, event, subject: String(subject).slice(0, 200), text, html, sensitive, clinicId,
    transport: cfg.transport, status: "queued", attempts: 0,
  };
  if (!deliverableAudience(audience)) {
    Object.assign(doc, { status: "simulated", transport: "none", statusReason: "Message to a patient: saved, not sent" });
  } else if (!address) {
    Object.assign(doc, { status: "skipped", transport: "none", statusReason: "No email address on file" });
  } else if (!isRealTransport(cfg.transport)) {
    Object.assign(doc, { status: "logged", statusReason: "Practice mode: saved in the Email log, not sent" });
    if (sensitive && env.nodeEnv === "production") Object.assign(doc, redactLinks(doc));
  } else if (isReservedAddress(address) && !cfg.redirectTo) {
    Object.assign(doc, { status: "skipped", statusReason: "Test address (reserved domain). Set EMAIL_REDIRECT_TO to deliver test emails to one inbox." });
    if (sensitive && env.nodeEnv === "production") Object.assign(doc, redactLinks(doc));
  } else {
    doc.nextAttemptAt = new Date();
  }
  const created = await EmailMessage.create(doc);
  if (created.status === "queued") kickEmailQueue();
  return created.toObject();
}

// Deliver one claimed message. Guards are re-checked here so no caller can bypass them.
export async function deliverEmail(msg) {
  const cfg = emailConfig();
  if (!deliverableAudience(msg.audience)) {
    await EmailMessage.updateOne({ _id: msg._id }, { $set: { status: "simulated", transport: "none", statusReason: "Message to a patient: saved, not sent" }, $unset: { lockedAt: 1 } });
    return "simulated";
  }
  if (!isRealTransport(cfg.transport)) {
    await EmailMessage.updateOne({ _id: msg._id }, { $set: { status: "logged", transport: "outbox", statusReason: "Practice mode: saved in the Email log, not sent" }, $unset: { lockedAt: 1 } });
    return "logged";
  }
  const redirect = cfg.redirectTo || null;
  if (!redirect && isReservedAddress(msg.to)) {
    await EmailMessage.updateOne({ _id: msg._id }, { $set: { status: "skipped", statusReason: "Test address (reserved domain). Set EMAIL_REDIRECT_TO to deliver test emails to one inbox." }, $unset: { lockedAt: 1 } });
    return "skipped";
  }
  const deliveredTo = redirect || msg.to;
  const attempts = (msg.attempts || 0) + 1;
  try {
    const info = await sendMail(cfg, {
      from: cfg.from,
      to: deliveredTo,
      subject: redirect ? `[for ${msg.to}] ${msg.subject}` : msg.subject,
      text: msg.text,
      html: msg.html || undefined,
    });
    const set = { status: "sent", transport: cfg.transport, sentAt: new Date(), attempts, deliveredTo, providerMessageId: info?.messageId || null, statusReason: redirect ? `Redirected to ${redirect}` : null };
    if (msg.sensitive) Object.assign(set, redactLinks(msg));
    await EmailMessage.updateOne({ _id: msg._id }, { $set: set, $unset: { lockedAt: 1, lastError: 1, nextAttemptAt: 1 } });
    return "sent";
  } catch (err) {
    const lastError = String(err?.message || err).replace(/[\r\n]+/g, " ").slice(0, 300);
    const failed = attempts >= MAX_ATTEMPTS;
    const set = failed
      ? { status: "failed", attempts, lastError }
      : { status: "queued", attempts, lastError, nextAttemptAt: new Date(Date.now() + RETRY_DELAYS_MIN[attempts - 1] * 60_000) };
    await EmailMessage.updateOne({ _id: msg._id }, { $set: set, $unset: { lockedAt: 1 } });
    console.error(`[email] delivery attempt ${attempts} failed for message ${msg._id}: ${lastError}`);
    return failed ? "failed" : "retrying";
  }
}

// Claim and deliver due messages one at a time (atomic claim, safe with several API processes).
export async function drainEmailQueue({ limit = 25, now = () => new Date() } = {}) {
  const result = { processed: 0, sent: 0, failed: 0 };
  for (let i = 0; i < limit; i += 1) {
    const t = now();
    const msg = await EmailMessage.findOneAndUpdate(
      {
        status: "queued",
        $and: [
          { $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: t } }] },
          { $or: [{ lockedAt: null }, { lockedAt: { $lt: new Date(t.getTime() - LOCK_STALE_MS) } }] },
        ],
      },
      { $set: { lockedAt: t } },
      { sort: { createdAt: 1 }, new: true },
    ).lean();
    if (!msg) break;
    const outcome = await deliverEmail(msg);
    result.processed += 1;
    if (outcome === "sent") result.sent += 1;
    if (outcome === "failed") result.failed += 1;
  }
  return result;
}

// Fire-and-forget drain after enqueue; tracked so tests/shutdown can wait for it.
const pending = new Set();
export function kickEmailQueue() {
  if (draining) return draining;
  draining = drainEmailQueue()
    .catch((err) => console.error("[email] queue drain failed:", err.message))
    .finally(() => { pending.delete(draining); draining = null; });
  pending.add(draining);
  return draining;
}
export async function emailQueueIdle() {
  while (pending.size) await Promise.allSettled([...pending]);
}

// Admin retry: put a failed/skipped/queued staff message back in the queue (or re-log in outbox mode).
export async function retryEmail(id) {
  const msg = await EmailMessage.findById(id).lean();
  if (!msg) return null;
  // Only failed or skipped staff messages can be retried (never re-send a delivered email or a patient message).
  if (msg.audience !== "staff" || msg.redacted || !["failed", "skipped"].includes(msg.status)) return msg;
  await EmailMessage.updateOne({ _id: id }, { $set: { status: "queued", nextAttemptAt: new Date(), attempts: Math.min(msg.attempts || 0, MAX_ATTEMPTS - 1) }, $unset: { lockedAt: 1 } });
  await drainEmailQueue({ limit: 5 });
  return EmailMessage.findById(id).lean();
}
