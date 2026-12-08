// /api/v1/auth: sign in, sign out, current user, own profile, password change and reset.
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { User, Clinic, Provider } from "../../models/index.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, badRequest, unauthorized, HttpError } from "../../middleware/errors.js";
import { authenticate, signToken, setAuthCookie, clearAuthCookie } from "../../middleware/auth.js";
import { logAudit } from "../../utils/audit.js";
import { env } from "../../config/env.js";
import { emailConfig, isRealTransport } from "../../services/email.js";
import { notifyAccountLocked, notifyPasswordChanged, notifyPasswordReset } from "../../services/notificationEvents.js";

const router = Router();
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

// Simple in-memory rate limit for login: 20 attempts per IP per minute.
const attempts = new Map();
function loginRateLimit(req, res, next) {
  const key = req.ip || "unknown";
  const now = Date.now();
  const entry = attempts.get(key) || { count: 0, resetAt: now + 60_000 };
  if (now > entry.resetAt) { entry.count = 0; entry.resetAt = now + 60_000; }
  entry.count += 1;
  attempts.set(key, entry);
  if (entry.count > 20 && !env.isTest) {
    return next(new HttpError(429, "RATE_LIMITED", "Too many sign-in attempts. Wait a minute and try again."));
  }
  return next();
}

export async function publicUser(user) {
  const u = user.toObject ? user.toObject() : user;
  const clinics = u.clinicIds?.length
    ? await Clinic.find({ _id: { $in: u.clinicIds } }, "code name").lean()
    : u.role === "Admin" ? await Clinic.find({}, "code name").sort("code").lean() : [];
  const provider = u.providerId ? await Provider.findById(u.providerId, "code displayName specialty").lean() : null;
  return {
    _id: String(u._id),
    id: String(u._id),
    name: u.name,
    email: u.email,
    phone: u.phone || "",
    jobTitle: u.jobTitle || "",
    role: u.role,
    clinicIds: (u.clinicIds || []).map(String),
    clinics: clinics.map((c) => ({ id: String(c._id), code: c.code, name: c.name })),
    providerId: u.providerId ? String(u.providerId) : null,
    provider: provider ? { id: String(provider._id), code: provider.code, displayName: provider.displayName, specialty: provider.specialty } : null,
    isActive: u.isActive,
    mustChangePassword: !!u.mustChangePassword,
    lastLoginAt: u.lastLoginAt || null,
    createdAt: u.createdAt,
  };
}

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(1, "Enter your password"),
});

router.post("/login", loginRateLimit, validate(loginSchema), asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email }).select("+passwordHash");
  const fail = async (reason) => {
    await logAudit(req, { action: "auth.login_failed", outcome: "failure", entityType: "User", entityId: user?._id, details: { email, reason } });
    throw unauthorized("Email or password is incorrect");
  };
  if (!user) return fail("unknown_email");
  if (!user.isActive) {
    await logAudit(req, { action: "auth.login_failed", outcome: "denied", entityType: "User", entityId: user._id, details: { email, reason: "inactive" } });
    throw new HttpError(403, "ACCOUNT_INACTIVE", "This account has been deactivated. Contact your administrator.");
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new HttpError(423, "ACCOUNT_LOCKED", `Too many failed attempts. Try again after ${user.lockedUntil.toLocaleTimeString()}.`);
  }
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    user.failedLoginCount = (user.failedLoginCount || 0) + 1;
    let locked = false;
    if (user.failedLoginCount >= MAX_FAILED) {
      user.lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60_000);
      user.failedLoginCount = 0;
      locked = true;
    }
    await user.save();
    if (locked) notifyAccountLocked(user.toObject(), req, { lockedUntil: user.lockedUntil });
    return fail("bad_password");
  }
  user.failedLoginCount = 0;
  user.lockedUntil = undefined;
  user.lastLoginAt = new Date();
  await user.save();
  const token = signToken(user);
  setAuthCookie(res, token);
  req.user = user;
  await logAudit(req, { action: "auth.login", entityType: "User", entityId: user._id });
  res.json({ data: await publicUser(user), token });
}));

router.post("/logout", asyncHandler(async (req, res) => {
  clearAuthCookie(res);
  res.json({ data: { ok: true } });
}));

router.get("/me", authenticate, asyncHandler(async (req, res) => {
  res.json({ data: await publicUser(req.user) });
}));

const profileSchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(80).optional(),
  phone: z.string().trim().max(30).regex(/^[0-9+\-() ]*$/, "Use digits, spaces, +, - or ()").optional(),
  jobTitle: z.string().trim().max(80).optional(),
});

router.patch("/me", authenticate, validate(profileSchema), asyncHandler(async (req, res) => {
  const before = { name: req.user.name, phone: req.user.phone, jobTitle: req.user.jobTitle };
  const user = await User.findByIdAndUpdate(req.user._id, { $set: req.body }, { new: true, runValidators: true }).lean();
  await logAudit(req, { action: "user.profile_update", entityType: "User", entityId: user._id, details: { before, after: req.body } });
  res.json({ data: await publicUser(user) });
}));

const passwordRule = z.string()
  .min(8, "Use at least 8 characters")
  .max(100)
  .regex(/[A-Za-z]/, "Include at least one letter")
  .regex(/\d/, "Include at least one number");

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password"),
  newPassword: passwordRule,
});

router.post("/change-password", authenticate, validate(changePasswordSchema), asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select("+passwordHash");
  const ok = await bcrypt.compare(req.body.currentPassword, user.passwordHash);
  if (!ok) throw badRequest("Current password is incorrect", { currentPassword: "Current password is incorrect" });
  user.passwordHash = await bcrypt.hash(req.body.newPassword, 10);
  user.mustChangePassword = false;
  await user.save();
  await logAudit(req, { action: "user.password_change", entityType: "User", entityId: user._id });
  notifyPasswordChanged(user.toObject(), req, { via: "profile" });
  res.json({ data: { ok: true } });
}));

const forgotSchema = z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email") });

// Reset link goes out through the notification service (email log in outbox mode, SMTP when configured).
// In development with the outbox transport the link is also returned/logged so the demo works without a mailbox.
router.post("/forgot-password", loginRateLimit, validate(forgotSchema), asyncHandler(async (req, res) => {
  const user = await User.findOne({ email: req.body.email, isActive: true });
  let devResetUrl;
  if (user) {
    const token = crypto.randomBytes(24).toString("hex");
    user.resetPasswordToken = crypto.createHash("sha256").update(token).digest("hex");
    user.resetPasswordExpiresAt = new Date(Date.now() + 30 * 60_000);
    await user.save();
    if (env.nodeEnv !== "production" && !isRealTransport(emailConfig().transport)) {
      devResetUrl = `${env.clientUrl}/reset-password/${token}`;
      console.log(`[auth] outbox mode: password reset link for ${user.email}: ${devResetUrl}`);
    }
    await logAudit(req, { action: "auth.password_reset_requested", entityType: "User", entityId: user._id });
    notifyPasswordReset(user.toObject(), req, token);
  }
  const smtp = isRealTransport(emailConfig().transport);
  res.json({
    data: {
      message: smtp
        ? "If that email belongs to an active account, a reset link has been emailed to it."
        : "If that email belongs to an active account, a reset link has been issued (outbox mode: see the email log).",
      ...(devResetUrl ? { devResetUrl } : {}),
    },
  });
}));

const resetSchema = z.object({ password: passwordRule });

router.post("/reset-password/:token", validate(resetSchema), asyncHandler(async (req, res) => {
  const hashed = crypto.createHash("sha256").update(String(req.params.token)).digest("hex");
  const user = await User.findOne({ resetPasswordToken: hashed, resetPasswordExpiresAt: { $gt: new Date() } })
    .select("+resetPasswordToken +resetPasswordExpiresAt +passwordHash");
  if (!user) throw badRequest("This reset link is invalid or has expired");
  user.passwordHash = await bcrypt.hash(req.body.password, 10);
  user.resetPasswordToken = undefined;
  user.resetPasswordExpiresAt = undefined;
  user.failedLoginCount = 0;
  user.lockedUntil = undefined;
  await user.save();
  req.user = user;
  await logAudit(req, { action: "auth.password_reset", entityType: "User", entityId: user._id });
  notifyPasswordChanged(user.toObject(), req, { via: "reset" });
  res.json({ data: { ok: true } });
}));

export default router;
