// Customer portal: Google ID-token verification and the emailed 6-digit verification code.
import crypto from "crypto";
import { OAuth2Client } from "google-auth-library";
import { env } from "../config/env.js";
import { HttpError } from "../middleware/errors.js";
import { enqueueEmail, renderEmail } from "./email.js";

export const CODE_TTL_MINUTES = 10;
export const MAX_CODE_ATTEMPTS = 5;
export const RESEND_COOLDOWN_SECONDS = 60;
export const MAX_SENDS_PER_HOUR = 5;
export const PRIVACY_NOTICE_VERSION = "2026-12";

// ---------- Google ----------
let googleClient = null;
async function defaultGoogleVerifier(credential, nonce) {
  if (!googleClient) googleClient = new OAuth2Client(env.customer.googleClientId);
  const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: env.customer.googleClientId });
  const p = ticket.getPayload() || {};
  if (nonce && p.nonce !== nonce) throw new HttpError(401, "GOOGLE_NONCE", "Sign-in could not be confirmed. Please try again.");
  return { sub: p.sub, email: p.email, emailVerified: p.email_verified === true, name: p.name || "" };
}
let googleVerifier = defaultGoogleVerifier;

// Tests replace the verifier so no network call to Google is made.
export function setGoogleVerifier(fn) {
  googleVerifier = fn || defaultGoogleVerifier;
}

export async function verifyGoogleCredential(credential, nonce) {
  let claims;
  try {
    claims = await googleVerifier(credential, nonce);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(401, "GOOGLE_INVALID", "Google sign-in could not be verified. Please try again.");
  }
  if (!claims?.sub || !claims?.email) throw new HttpError(401, "GOOGLE_INVALID", "Google sign-in could not be verified.");
  if (!claims.emailVerified) throw new HttpError(403, "GOOGLE_EMAIL_UNVERIFIED", "Your Google email address is not verified by Google.");
  const email = String(claims.email).toLowerCase();
  if (!isAllowedEmail(email)) throw new HttpError(403, "NOT_INVITED", "This portal is invite-only at the moment, and your email is not on the list.");
  return { ...claims, email };
}

export function isAllowedEmail(email) {
  const list = env.customer.allowedEmails;
  if (!list.length) return true;
  const domain = email.slice(email.indexOf("@"));
  return list.includes(email) || list.includes(domain);
}

// ---------- verification code ----------
function hashCode(accountId, code) {
  return crypto.createHmac("sha256", env.customer.jwtSecret).update(`${accountId}:${code}`).digest("hex");
}

export function maskEmail(email) {
  const [user, domain] = String(email).split("@");
  if (!domain) return email;
  const shown = user.length <= 2 ? user[0] : `${user[0]}${"*".repeat(Math.min(6, user.length - 2))}${user[user.length - 1]}`;
  return `${shown}@${domain}`;
}

// Creates a fresh code, stores only its hash on the account and emails it.
// Returns { code } in local development (so the flow can be tested without real email), otherwise {}.
export async function issueVerificationCode(accountDoc, { now = new Date(), force = false } = {}) {
  const v = accountDoc.verification || {};
  if (!force && v.sentAt && now - v.sentAt < RESEND_COOLDOWN_SECONDS * 1000) {
    const wait = Math.ceil((RESEND_COOLDOWN_SECONDS * 1000 - (now - v.sentAt)) / 1000);
    throw new HttpError(429, "RESEND_TOO_SOON", `Please wait ${wait} seconds before asking for a new code.`);
  }
  let windowStartAt = v.windowStartAt;
  let windowCount = v.windowCount || 0;
  if (!windowStartAt || now - windowStartAt > 60 * 60 * 1000) { windowStartAt = now; windowCount = 0; }
  if (windowCount >= MAX_SENDS_PER_HOUR) {
    throw new HttpError(429, "TOO_MANY_CODES", "Too many codes requested. Please try again in an hour.");
  }
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  accountDoc.verification = {
    codeHash: hashCode(accountDoc._id, code),
    expiresAt: new Date(now.getTime() + CODE_TTL_MINUTES * 60 * 1000),
    attempts: 0,
    sentAt: now,
    windowStartAt,
    windowCount: windowCount + 1,
  };
  await accountDoc.save();

  const { text, html } = renderEmail({
    heading: "Your LifeCare verification code",
    greeting: accountDoc.name ? `Hello ${accountDoc.name.split(" ")[0]},` : "Hello,",
    paragraphs: [
      `Enter this code to confirm your email address: ${code}`,
      `The code expires in ${CODE_TTL_MINUTES} minutes and can be used once.`,
    ],
    note: "If you did not try to sign in to the LifeCare patient portal, you can ignore this email.",
  });
  await enqueueEmail({
    to: accountDoc.email,
    audience: "customer",
    event: "customer.verify_email",
    subject: "Your LifeCare verification code",
    text,
    html,
    sensitive: true,
  });
  return env.customer.showDevCodes ? { code } : {};
}

// Checks a submitted code. Wrong codes count towards MAX_CODE_ATTEMPTS; the code is single use.
export async function checkVerificationCode(accountDoc, code, { now = new Date() } = {}) {
  const v = accountDoc.verification || {};
  if (!v.codeHash) throw new HttpError(400, "NO_CODE", "Ask for a new code first.");
  if (v.expiresAt && now > v.expiresAt) throw new HttpError(400, "CODE_EXPIRED", "This code has expired. Ask for a new one.");
  if ((v.attempts || 0) >= MAX_CODE_ATTEMPTS) throw new HttpError(429, "TOO_MANY_ATTEMPTS", "Too many wrong codes. Ask for a new one.");
  const ok = crypto.timingSafeEqual(Buffer.from(hashCode(accountDoc._id, String(code))), Buffer.from(v.codeHash));
  if (!ok) {
    accountDoc.verification.attempts = (v.attempts || 0) + 1;
    accountDoc.markModified("verification");
    await accountDoc.save();
    const left = MAX_CODE_ATTEMPTS - accountDoc.verification.attempts;
    throw new HttpError(400, "CODE_INVALID", left > 0 ? `That code is not right. ${left} ${left === 1 ? "try" : "tries"} left.` : "Too many wrong codes. Ask for a new one.");
  }
  accountDoc.verification = { windowStartAt: v.windowStartAt, windowCount: v.windowCount };
  accountDoc.emailVerifiedAt = now;
  return accountDoc;
}

export function nextStep(account) {
  if (account.status === "pending_verification") return "verify_email";
  if (account.status === "pending_profile") return "complete_profile";
  return "done";
}
