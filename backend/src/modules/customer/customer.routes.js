// /api/v1/customer: patient portal. Google sign-in, emailed 6-digit code, profile setup.
// Every route answers 404 while CUSTOMER_PORTAL_ENABLED is not "true" (except GET /config).
// Customers never reach staff routes: they have their own cookie (lc_cust), secret and collection.
import crypto from "crypto";
import { Router } from "express";
import { z } from "zod";
import { CustomerAccount, Patient, Clinic, Service, Provider, Appointment, ACTIVE_STATUSES } from "../../models/index.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, badRequest, forbidden, conflict, HttpError } from "../../middleware/errors.js";
import {
  requirePortalEnabled, authenticateCustomer, requireActiveCustomer, signCustomerToken, setCustomerCookie, clearCustomerCookie,
} from "../../middleware/customerAuth.js";
import { findFreeSlots } from "../../services/slots.js";
import { bookAppointment, cancelAppointment } from "../../services/booking.js";
import {
  verifyGoogleCredential, issueVerificationCode, checkVerificationCode, nextStep, maskEmail, PRIVACY_NOTICE_VERSION,
} from "../../services/customerAccounts.js";
import { nextPatientRef } from "../patients/patients.routes.js";
import { logAudit } from "../../utils/audit.js";
import { env } from "../../config/env.js";

const router = Router();
const NONCE_COOKIE = "lc_cust_nonce";
const COOKIE_PATH = "/api/v1/customer";

// Audit as the customer (no staff user): role "Customer", email from the account.
function customerAudit(req, account, action, extra = {}) {
  return logAudit({ ip: req.ip, user: { _id: null, email: account?.email, role: "Customer" } }, {
    action, entityType: "CustomerAccount", entityId: account?._id, ...extra,
  });
}

// 20 Google sign-in attempts per IP per minute.
const hits = new Map();
function signInRateLimit(req, res, next) {
  const key = req.ip || "unknown";
  const now = Date.now();
  const e = hits.get(key) || { count: 0, resetAt: now + 60_000 };
  if (now > e.resetAt) { e.count = 0; e.resetAt = now + 60_000; }
  e.count += 1;
  hits.set(key, e);
  if (e.count > 20 && !env.isTest) return next(new HttpError(429, "RATE_LIMITED", "Too many attempts. Wait a minute and try again."));
  return next();
}

async function accountDTO(account) {
  const a = account.toObject ? account.toObject() : account;
  let patient = null;
  if (a.patientId) {
    const p = await Patient.findById(a.patientId).populate("homeClinicId", "code name").lean();
    if (p) {
      patient = {
        refCode: p.refCode,
        alias: p.alias,
        reminderOptIn: p.reminderOptIn !== false,
        homeClinic: p.homeClinicId ? { _id: String(p.homeClinicId._id), code: p.homeClinicId.code, name: p.homeClinicId.name } : null,
      };
    }
  }
  return {
    _id: String(a._id),
    email: a.email,
    maskedEmail: maskEmail(a.email),
    name: a.name || "",
    status: a.status,
    emailVerified: !!a.emailVerifiedAt,
    nextStep: nextStep(a),
    patient,
    consentVersion: a.consentVersion || null,
  };
}

// ---------- public ----------
router.get("/config", (req, res) => {
  res.json({ data: env.customer.enabled
    ? { enabled: true, googleClientId: env.customer.googleClientId, privacyNoticeVersion: PRIVACY_NOTICE_VERSION }
    : { enabled: false } });
});

router.use(requirePortalEnabled);

// One-time nonce bound to this browser (httpOnly cookie), echoed inside the Google ID token.
router.get("/auth/nonce", (req, res) => {
  const nonce = crypto.randomBytes(16).toString("hex");
  res.cookie(NONCE_COOKIE, nonce, { httpOnly: true, sameSite: "lax", secure: env.nodeEnv === "production", maxAge: 5 * 60 * 1000, path: COOKIE_PATH });
  res.json({ data: { nonce } });
});

const googleSchema = z.object({ credential: z.string().min(20).max(5000) });
router.post("/auth/google", signInRateLimit, validate(googleSchema), asyncHandler(async (req, res) => {
  const nonce = req.cookies?.[NONCE_COOKIE] || null;
  res.clearCookie(NONCE_COOKIE, { path: COOKIE_PATH });
  const claims = await verifyGoogleCredential(req.body.credential, nonce);
  const now = new Date();

  let account = await CustomerAccount.findOne({ googleSub: claims.sub });
  if (!account) {
    if (await CustomerAccount.exists({ email: claims.email })) {
      throw conflict("This email is already linked to another Google account.", "EMAIL_IN_USE");
    }
    account = await CustomerAccount.create({ googleSub: claims.sub, email: claims.email, name: claims.name });
    await customerAudit(req, account, "customer.signup");
  } else if (account.status === "disabled") {
    await customerAudit(req, account, "customer.login", { outcome: "denied", details: { reason: "disabled" } });
    throw forbidden("This account has been disabled. Please contact the clinic.");
  } else if (account.email !== claims.email) {
    // Google address changed: prove the new address again.
    account.email = claims.email;
    account.status = "pending_verification";
    account.emailVerifiedAt = undefined;
  }
  account.name = claims.name || account.name;
  account.lastLoginAt = now;
  await account.save();
  setCustomerCookie(res, signCustomerToken(account));

  let dev = {};
  let codeNotice = null;
  if (account.status === "pending_verification") {
    const v = account.verification || {};
    const stillValid = v.codeHash && v.expiresAt && v.expiresAt > now && (v.attempts || 0) < 5;
    if (!stillValid) {
      try {
        dev = await issueVerificationCode(account, { now, force: true });
      } catch (err) {
        if (!(err instanceof HttpError)) throw err;
        codeNotice = err.message;
      }
    }
  }
  await customerAudit(req, account, "customer.login");
  res.json({ data: { account: await accountDTO(account), devCode: dev.code, codeNotice } });
}));

router.post("/auth/logout", (req, res) => {
  clearCustomerCookie(res);
  res.json({ data: { ok: true } });
});

// ---------- signed-in customer ----------
router.use(authenticateCustomer);

router.get("/me", asyncHandler(async (req, res) => {
  res.json({ data: await accountDTO(req.customer) });
}));

router.post("/auth/email/resend", asyncHandler(async (req, res) => {
  const account = await CustomerAccount.findById(req.customer._id);
  if (account.status !== "pending_verification") throw badRequest("Your email is already verified.");
  const dev = await issueVerificationCode(account);
  await customerAudit(req, account, "customer.verify_email.resend");
  res.json({ data: { sentTo: maskEmail(account.email), devCode: dev.code } });
}));

const verifySchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") });
router.post("/auth/email/verify", validate(verifySchema), asyncHandler(async (req, res) => {
  const account = await CustomerAccount.findById(req.customer._id);
  if (account.status !== "pending_verification") return res.json({ data: await accountDTO(account) });
  try {
    await checkVerificationCode(account, req.body.code);
  } catch (err) {
    await customerAudit(req, account, "customer.verify_email", { outcome: "failure", details: { code: err.code } });
    throw err;
  }
  account.status = account.patientId ? "active" : "pending_profile";
  await account.save();
  await customerAudit(req, account, "customer.verify_email");
  res.json({ data: await accountDTO(account) });
}));

// Clinics a customer can choose as their home clinic.
router.get("/clinics", asyncHandler(async (req, res) => {
  const rows = await Clinic.find({ isActive: { $ne: false } }, "code name address").sort("name").lean();
  res.json({ data: rows.map((c) => ({ _id: String(c._id), code: c.code, name: c.name, address: c.address || "" })) });
}));

const profileSchema = z.object({
  alias: z.string().trim().min(2, "At least 2 characters").max(40),
  homeClinicId: z.string().regex(/^[a-f0-9]{24}$/i, "Choose a clinic"),
  reminderOptIn: z.boolean().default(true),
  consent: z.boolean().optional(),
});
// First call creates the customer's Patient record (fictional-style alias only, no clinical data).
// Later calls update alias, home clinic and reminder preference.
router.post("/profile", validate(profileSchema), asyncHandler(async (req, res) => {
  const account = await CustomerAccount.findById(req.customer._id);
  if (account.status === "pending_verification") throw forbidden("Confirm your email address first.");
  const { alias, homeClinicId, reminderOptIn, consent } = req.body;
  if (!(await Clinic.exists({ _id: homeClinicId, isActive: { $ne: false } }))) {
    throw badRequest("Please check the highlighted fields", { homeClinicId: "Unknown clinic" });
  }
  if (!account.patientId) {
    if (consent !== true) throw badRequest("Please accept the privacy notice", { consent: "Required" });
    let patient = null;
    for (let attempt = 0; attempt < 5 && !patient; attempt += 1) {
      try {
        patient = await Patient.create({ refCode: await nextPatientRef(), alias, homeClinicId, reminderOptIn, preferredChannel: "email_sim" });
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }
    }
    if (!patient) throw conflict("Could not create your record. Please try again.", "DUPLICATE");
    account.patientId = patient._id;
    account.consentVersion = PRIVACY_NOTICE_VERSION;
    account.consentAt = new Date();
    account.status = "active";
    await account.save();
    await customerAudit(req, account, "customer.profile.create", { clinicId: homeClinicId, details: { patientRef: patient.refCode } });
  } else {
    await Patient.updateOne({ _id: account.patientId }, { $set: { alias, homeClinicId, reminderOptIn } });
    await customerAudit(req, account, "customer.profile.update", { clinicId: homeClinicId });
  }
  res.json({ data: await accountDTO(account) });
}));

// ---------- online booking (phase 2): active customers only, own appointments only ----------
export const MAX_UPCOMING_BOOKINGS = 3;
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

// The shared booking services check clinic scope through req.user. A customer acts only for their own
// patient record, scoped to the one clinic of this request; audit and status history show "Customer".
function customerActor(req, clinicId) {
  return Object.assign(Object.create(req), {
    user: { _id: null, role: "Customer", email: req.customer.email, clinicIds: clinicId ? [clinicId] : [] },
  });
}

async function activeClinic(clinicId) {
  const clinic = await Clinic.findOne({ _id: clinicId, isActive: { $ne: false } }).lean();
  if (!clinic) throw badRequest("Please check the highlighted fields", { clinicId: "Unknown clinic" });
  return clinic;
}

function apptForCustomer(a) {
  const start = new Date(a.startAt);
  return {
    _id: String(a._id),
    refCode: a.refCode,
    status: a.status,
    startAt: a.startAt,
    endAt: a.endAt,
    clinic: a.clinicId ? { _id: String(a.clinicId._id), name: a.clinicId.name, address: a.clinicId.address || "" } : null,
    service: a.serviceId ? { _id: String(a.serviceId._id), name: a.serviceId.name, durationMin: a.serviceId.durationMin } : null,
    provider: a.providerId ? { _id: String(a.providerId._id), displayName: a.providerId.displayName } : null,
    canCancel: a.status === "booked" && start > new Date(),
  };
}

router.get("/services", requireActiveCustomer, validate(z.object({ clinicId: objectId }), "query"), asyncHandler(async (req, res) => {
  const clinic = await activeClinic(req.valid.query.clinicId);
  const filter = { isActive: { $ne: false } };
  if (clinic.serviceIds?.length) filter._id = { $in: clinic.serviceIds };
  const rows = await Service.find(filter, "code name durationMin").sort("name").lean();
  res.json({ data: rows.map((s) => ({ _id: String(s._id), code: s.code, name: s.name, durationMin: s.durationMin })) });
}));

router.get("/providers", requireActiveCustomer, validate(z.object({ clinicId: objectId, serviceId: objectId }), "query"), asyncHandler(async (req, res) => {
  const { clinicId, serviceId } = req.valid.query;
  await activeClinic(clinicId);
  const rows = await Provider.find({ clinicIds: clinicId, serviceIds: serviceId, isActive: { $ne: false } }, "displayName specialty").sort("displayName").lean();
  res.json({ data: rows.map((p) => ({ _id: String(p._id), displayName: p.displayName, specialty: p.specialty || "" })) });
}));

const slotsQuery = z.object({ clinicId: objectId, serviceId: objectId, date: ymd, providerId: objectId.optional() });
router.get("/slots", requireActiveCustomer, validate(slotsQuery, "query"), asyncHandler(async (req, res) => {
  const { clinicId, serviceId, date, providerId } = req.valid.query;
  await activeClinic(clinicId);
  const { slots, message } = await findFreeSlots({ clinicId, serviceId, date, providerId });
  res.json({
    data: slots.map((s) => ({
      providerId: String(s.providerId), providerName: s.providerName || "Provider",
      startAt: new Date(s.startAt).toISOString(), endAt: new Date(s.endAt).toISOString(),
    })),
    meta: { date, ...(message ? { message } : {}) },
  });
}));

const bookSchema = z.object({ clinicId: objectId, serviceId: objectId, providerId: objectId, startAt: z.string().datetime({ offset: true }) });
router.post("/appointments", requireActiveCustomer, validate(bookSchema), asyncHandler(async (req, res) => {
  const { clinicId, serviceId, providerId, startAt } = req.body;
  await activeClinic(clinicId);
  const upcoming = await Appointment.countDocuments({
    patientId: req.customer.patientId, status: { $in: ACTIVE_STATUSES.filter((s) => s !== "attended") }, startAt: { $gte: new Date() },
  });
  if (upcoming >= MAX_UPCOMING_BOOKINGS) {
    throw new HttpError(422, "BOOKING_LIMIT", `You can have up to ${MAX_UPCOMING_BOOKINGS} upcoming appointments. Cancel one to book another.`);
  }
  // Same rules as the front desk: valid slot (422 with reason), transaction + unique slot lock (409 if just taken).
  const appt = await bookAppointment({
    req: customerActor(req, clinicId), clinicId, providerId, serviceId, patientId: String(req.customer.patientId), startAt,
    notes: "Booked online by the patient",
  });
  const doc = await Appointment.findById(appt._id).populate("clinicId", "name address").populate("serviceId", "name durationMin").populate("providerId", "displayName").lean();
  res.status(201).json({ data: apptForCustomer(doc) });
}));

router.get("/appointments", requireActiveCustomer, asyncHandler(async (req, res) => {
  const rows = await Appointment.find({ patientId: req.customer.patientId, status: { $ne: "rescheduled" } })
    .sort({ startAt: -1 }).limit(50)
    .populate("clinicId", "name address").populate("serviceId", "name durationMin").populate("providerId", "displayName").lean();
  const now = new Date();
  const list = rows.map(apptForCustomer);
  res.json({
    data: {
      upcoming: list.filter((a) => new Date(a.startAt) >= now && ["booked", "checked_in"].includes(a.status)).reverse(),
      past: list.filter((a) => !(new Date(a.startAt) >= now && ["booked", "checked_in"].includes(a.status))),
    },
  });
}));

router.post("/appointments/:id/cancel", requireActiveCustomer, validate(z.object({ note: z.string().trim().max(200).optional() })), asyncHandler(async (req, res) => {
  if (!/^[a-f0-9]{24}$/i.test(req.params.id)) throw new HttpError(404, "NOT_FOUND", "Appointment not found");
  const appt = await Appointment.findOne({ _id: req.params.id, patientId: req.customer.patientId }).lean();
  if (!appt) throw new HttpError(404, "NOT_FOUND", "Appointment not found"); // never reveal other patients' bookings
  if (appt.status !== "booked" || new Date(appt.startAt) <= new Date()) {
    throw new HttpError(422, "CANNOT_CANCEL", "Only upcoming appointments that are not yet checked in can be cancelled online.");
  }
  await cancelAppointment({ req: customerActor(req, String(appt.clinicId)), id: String(appt._id), reasonCode: "PATIENT_REQUEST", note: req.body.note || "Cancelled online by the patient" });
  const doc = await Appointment.findById(appt._id).populate("clinicId", "name address").populate("serviceId", "name durationMin").populate("providerId", "displayName").lean();
  res.json({ data: apptForCustomer(doc) });
}));

export default router;
