// /api/v1/users: staff account administration (Admin only). Patients never have accounts.
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { User, Clinic, Provider, ROLES } from "../../models/index.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, badRequest, notFoundError, HttpError } from "../../middleware/errors.js";
import { authorize } from "../../middleware/auth.js";
import { logAudit } from "../../utils/audit.js";
import { publicUser } from "../auth/auth.routes.js";
import {
  notifyAccountCreated, notifyAccessChanged, notifyStatusChanged, notifyAdminPasswordReset, clinicNamesFor,
} from "../../services/notificationEvents.js";

const SET_PASSWORD_HOURS = 72;

const router = Router();
router.use(authorize("Admin"));

const OBJECT_ID = /^[a-f\d]{24}$/i;
const objectId = z.string().regex(OBJECT_ID, "Invalid id");
// Treat "" (empty form field / query param) as "not provided".
const blankToUndef = (v) => (v === "" ? undefined : v);
const opt = (schema) => z.preprocess(blankToUndef, schema.optional());
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const passwordRule = z.string()
  .min(8, "Use at least 8 characters")
  .max(100)
  .regex(/[A-Za-z]/, "Include at least one letter")
  .regex(/\d/, "Include at least one number");
const phoneRule = z.string().trim().max(30).regex(/^[0-9+\-() ]*$/, "Use digits, spaces, +, - or ()");
const clinicIdsRule = z.array(objectId).max(50);

router.param("id", (req, res, next, id) => (OBJECT_ID.test(id) ? next() : next(notFoundError("User"))));

const idList = (arr) => [...new Set((arr || []).map(String))];
const sameIds = (a, b) => {
  const x = idList(a).sort(); const y = idList(b).sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

async function assertClinicsExist(clinicIds) {
  const ids = idList(clinicIds);
  if (!ids.length) return;
  const found = await Clinic.countDocuments({ _id: { $in: ids } });
  if (found !== ids.length) throw badRequest("One or more clinics do not exist", { clinicIds: "One or more clinics do not exist" });
}

// Validates the provider link for a user that will have role Provider. Returns the provider (lean).
async function resolveProvider(providerId, userId = null) {
  if (!providerId) throw badRequest("A provider account must be linked to a provider record", { providerId: "Select the provider record for this account" });
  const provider = await Provider.findById(providerId).lean();
  if (!provider) throw badRequest("Provider not found", { providerId: "Provider not found" });
  if (provider.userId && String(provider.userId) !== String(userId || "")) {
    const linked = await User.exists({ _id: provider.userId, providerId: provider._id });
    if (linked) {
      throw new HttpError(409, "CONFLICT", "This provider is already linked to another account", { providerId: "Already linked to another account" });
    }
  }
  return provider;
}

function requireClinicsForRole(role, clinicIds) {
  if (role !== "Admin" && idList(clinicIds).length === 0) {
    throw badRequest("Assign at least one clinic", { clinicIds: "Assign at least one clinic" });
  }
}

const snapshot = (u) => ({
  name: u.name,
  phone: u.phone || "",
  jobTitle: u.jobTitle || "",
  role: u.role,
  clinicIds: idList(u.clinicIds),
  providerId: u.providerId ? String(u.providerId) : null,
});

// ---------- list ----------
const listQuery = z.object({
  role: opt(z.enum(ROLES)),
  clinicId: opt(objectId),
  q: opt(z.string().trim().max(100)),
  active: opt(z.enum(["true", "false", "all"])),
  page: opt(z.coerce.number().int().min(1)),
  limit: opt(z.coerce.number().int().min(1).max(500)),
});

router.get("/", validate(listQuery, "query"), asyncHandler(async (req, res) => {
  const { role, clinicId, q, active, page = 1, limit = 200 } = req.valid.query;
  const filter = {};
  if (role) filter.role = role;
  if (clinicId) filter.clinicIds = clinicId;
  if (active === "true") filter.isActive = true;
  if (active === "false") filter.isActive = false;
  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ name: rx }, { email: rx }];
  }
  const [rows, total] = await Promise.all([
    User.find(filter).sort({ name: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  const data = await Promise.all(rows.map((u) => publicUser(u)));
  res.json({ data, total });
}));

// ---------- create ----------
const createSchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  role: z.enum(ROLES, { errorMap: () => ({ message: `Role must be one of ${ROLES.join(", ")}` }) }),
  clinicIds: clinicIdsRule.default([]),
  providerId: z.preprocess(blankToUndef, objectId.nullable().optional()),
  phone: opt(phoneRule),
  jobTitle: opt(z.string().trim().max(80)),
  // Optional when a welcome email is sent: the user then chooses their own password from the email link.
  password: opt(passwordRule),
  sendWelcomeEmail: z.boolean().default(true),
});

router.post("/", validate(createSchema), asyncHandler(async (req, res) => {
  const body = req.body;
  if (!body.password && !body.sendWelcomeEmail) {
    throw badRequest("Enter a password or send a welcome email", { password: "Enter a password, or turn on the welcome email so the user sets their own" });
  }
  if (await User.exists({ email: body.email })) {
    throw new HttpError(409, "DUPLICATE", "An account with this email already exists", { email: "An account with this email already exists" });
  }
  let clinicIds = idList(body.clinicIds);
  let providerId = null;
  if (body.role === "Provider") {
    const provider = await resolveProvider(body.providerId);
    providerId = provider._id;
    if (!clinicIds.length) clinicIds = idList(provider.clinicIds); // default to the provider's clinics
  }
  requireClinicsForRole(body.role, clinicIds);
  await assertClinicsExist(clinicIds);

  // No password given: random unusable password + a single-use set-password link (72 h) in the welcome email.
  let setPasswordToken = null;
  const extra = {};
  if (!body.password) {
    setPasswordToken = crypto.randomBytes(24).toString("hex");
    extra.resetPasswordToken = crypto.createHash("sha256").update(setPasswordToken).digest("hex");
    extra.resetPasswordExpiresAt = new Date(Date.now() + SET_PASSWORD_HOURS * 3_600_000);
  }
  const user = await User.create({
    name: body.name,
    email: body.email,
    phone: body.phone,
    jobTitle: body.jobTitle,
    role: body.role,
    clinicIds,
    providerId: providerId || undefined,
    passwordHash: await bcrypt.hash(body.password || crypto.randomBytes(32).toString("hex"), 10),
    ...extra,
  });
  if (providerId) await Provider.updateOne({ _id: providerId }, { $set: { userId: user._id } });
  await logAudit(req, {
    action: "user.create",
    entityType: "User",
    entityId: user._id,
    clinicId: clinicIds[0] || null,
    details: {
      email: user.email, role: user.role, clinicIds, providerId: providerId ? String(providerId) : null,
      welcomeEmail: body.sendWelcomeEmail, passwordSetBy: body.password ? "admin" : "user_via_email",
    },
  });
  let welcomeEmail = { status: "not_sent" };
  if (body.sendWelcomeEmail) {
    const result = await notifyAccountCreated(user, req, { setPasswordToken });
    const mine = result?.emails?.find((e) => e.userId === String(user._id));
    welcomeEmail = mine ? { status: mine.status } : { status: "failed" };
  }
  res.status(201).json({ data: await publicUser(user), meta: { welcomeEmail } });
}));

// ---------- read ----------
router.get("/:id", asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).lean();
  if (!user) throw notFoundError("User");
  res.json({ data: await publicUser(user) });
}));

// ---------- update ----------
const patchSchema = z.object({
  name: opt(z.string().trim().min(2, "Name is too short").max(80)),
  phone: z.string().trim().max(30).regex(/^[0-9+\-() ]*$/, "Use digits, spaces, +, - or ()").optional(),
  jobTitle: z.string().trim().max(80).optional(),
  role: opt(z.enum(ROLES)),
  clinicIds: clinicIdsRule.optional(),
  providerId: z.preprocess(blankToUndef, objectId.nullable().optional()),
});

router.patch("/:id", validate(patchSchema), asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw notFoundError("User");
  const body = req.body;
  const before = snapshot(user);
  const isSelf = String(user._id) === String(req.user._id);
  if (isSelf && body.role && body.role !== user.role) {
    throw new HttpError(422, "INVALID_TRANSITION", "You cannot change your own role");
  }

  const nextRole = body.role || user.role;
  let nextClinicIds = body.clinicIds !== undefined ? idList(body.clinicIds) : idList(user.clinicIds);
  let nextProviderId = null;
  if (nextRole === "Provider") {
    const wanted = body.providerId !== undefined ? body.providerId : user.providerId;
    const provider = await resolveProvider(wanted, user._id);
    nextProviderId = String(provider._id);
    if (!nextClinicIds.length) nextClinicIds = idList(provider.clinicIds);
  }
  requireClinicsForRole(nextRole, nextClinicIds);
  if (body.clinicIds !== undefined) await assertClinicsExist(nextClinicIds);

  const oldProviderId = user.providerId ? String(user.providerId) : null;
  if (body.name !== undefined) user.name = body.name;
  if (body.phone !== undefined) user.phone = body.phone;
  if (body.jobTitle !== undefined) user.jobTitle = body.jobTitle;
  user.role = nextRole;
  user.clinicIds = nextClinicIds;
  user.providerId = nextProviderId || undefined;
  await user.save();

  // Keep Provider.userId in step with the account link.
  if (oldProviderId && oldProviderId !== nextProviderId) {
    await Provider.updateOne({ _id: oldProviderId, userId: user._id }, { $unset: { userId: 1 } });
  }
  if (nextProviderId && nextProviderId !== oldProviderId) {
    await Provider.updateOne({ _id: nextProviderId }, { $set: { userId: user._id } });
  }

  const after = snapshot(user);
  await logAudit(req, {
    action: "user.update",
    entityType: "User",
    entityId: user._id,
    clinicId: after.clinicIds[0] || null,
    details: {
      before,
      after,
      roleChanged: before.role !== after.role,
      clinicsChanged: !sameIds(before.clinicIds, after.clinicIds),
    },
  });
  if (!isSelf && (before.role !== after.role || !sameIds(before.clinicIds, after.clinicIds))) {
    notifyAccessChanged(user.toObject(), req, { before, after, clinicNames: await clinicNamesFor(after.clinicIds) });
  }
  res.json({ data: await publicUser(user) });
}));

// ---------- activate / deactivate ----------
router.post("/:id/deactivate", asyncHandler(async (req, res) => {
  if (String(req.params.id) === String(req.user._id)) {
    throw new HttpError(422, "INVALID_TRANSITION", "You cannot deactivate your own account");
  }
  const user = await User.findById(req.params.id);
  if (!user) throw notFoundError("User");
  const wasActive = user.isActive;
  user.isActive = false;
  await user.save();
  await logAudit(req, {
    action: "user.deactivate",
    entityType: "User",
    entityId: user._id,
    clinicId: user.clinicIds?.[0] || null,
    details: { email: user.email, wasActive },
  });
  if (wasActive) notifyStatusChanged(user.toObject(), req, { active: false });
  res.json({ data: await publicUser(user) });
}));

router.post("/:id/activate", asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw notFoundError("User");
  const wasActive = user.isActive;
  user.isActive = true;
  user.failedLoginCount = 0;
  user.lockedUntil = undefined;
  await user.save();
  await logAudit(req, {
    action: "user.activate",
    entityType: "User",
    entityId: user._id,
    clinicId: user.clinicIds?.[0] || null,
    details: { email: user.email, wasActive },
  });
  if (!wasActive) notifyStatusChanged(user.toObject(), req, { active: true });
  res.json({ data: await publicUser(user) });
}));

// ---------- admin password reset ----------
const resetSchema = z.object({ password: passwordRule });

router.post("/:id/reset-password", validate(resetSchema), asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select("+passwordHash +resetPasswordToken +resetPasswordExpiresAt");
  if (!user) throw notFoundError("User");
  user.passwordHash = await bcrypt.hash(req.body.password, 10);
  user.mustChangePassword = true;
  user.failedLoginCount = 0;
  user.lockedUntil = undefined;
  user.resetPasswordToken = undefined;
  user.resetPasswordExpiresAt = undefined;
  await user.save();
  await logAudit(req, {
    action: "user.password_reset_by_admin",
    entityType: "User",
    entityId: user._id,
    clinicId: user.clinicIds?.[0] || null,
    details: { email: user.email },
  });
  notifyAdminPasswordReset(user.toObject(), req);
  res.json({ data: await publicUser(user) });
}));

export default router;
