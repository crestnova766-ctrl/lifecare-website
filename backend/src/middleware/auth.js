// Server-side authentication, role authorisation and clinic scope. FROZEN CONTRACT.
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { User } from "../models/index.js";
import { logAudit } from "../utils/audit.js";
import { unauthorized, forbidden } from "./errors.js";

export const TOKEN_COOKIE = "lc_token";
const TOKEN_TTL_SECONDS = 8 * 60 * 60; // one working day

export function signToken(user) {
  return jwt.sign({ sub: String(user._id), role: user.role }, env.jwtSecret, { expiresIn: TOKEN_TTL_SECONDS });
}

export function setAuthCookie(res, token) {
  res.cookie(TOKEN_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.nodeEnv === "production",
    maxAge: TOKEN_TTL_SECONDS * 1000,
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(TOKEN_COOKIE, { httpOnly: true, sameSite: "lax", secure: env.nodeEnv === "production" });
}

// authenticate: requires a valid token (cookie lc_token or "Authorization: Bearer <token>").
// Sets req.user (lean user doc, no password) on success; 401 otherwise.
export async function authenticate(req, res, next) {
  try {
    let token = req.cookies?.[TOKEN_COOKIE];
    const header = req.headers.authorization;
    if (!token && header?.startsWith("Bearer ")) token = header.slice(7);
    if (!token) throw unauthorized();
    let payload;
    try {
      payload = jwt.verify(token, env.jwtSecret);
    } catch {
      throw unauthorized("Your session has expired. Please sign in again.");
    }
    const user = await User.findById(payload.sub).lean();
    if (!user || !user.isActive) throw unauthorized("Account is inactive or no longer exists");
    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

// authorize("Admin", "ClinicManager"): 403 + audit "access.denied" unless req.user.role is listed.
export const authorize = (...roles) => async (req, res, next) => {
  if (!req.user) return next(unauthorized());
  if (roles.includes(req.user.role)) return next();
  await logAudit(req, {
    action: "access.denied",
    outcome: "denied",
    details: { method: req.method, path: req.originalUrl, requiredRoles: roles },
  });
  return next(forbidden());
};

const idStr = (v) => (v && v._id ? String(v._id) : String(v));

// null means "all clinics" (Admin). Otherwise an array of clinic id strings.
export function allowedClinicIds(user) {
  if (!user) return [];
  if (user.role === "Admin") return null;
  return (user.clinicIds || []).map(idStr);
}

export function canAccessClinic(user, clinicId) {
  if (!clinicId) return false;
  const allowed = allowedClinicIds(user);
  return allowed === null || allowed.includes(idStr(clinicId));
}

// Throws 403 (and writes an access.denied audit row) when the user is outside the clinic's scope.
export async function assertClinicAccess(req, clinicId, { entityType, entityId, action = "access.denied" } = {}) {
  if (canAccessClinic(req.user, clinicId)) return;
  await logAudit(req, {
    action,
    outcome: "denied",
    entityType,
    entityId,
    clinicId,
    details: { method: req.method, path: req.originalUrl, reason: "outside clinic scope" },
  });
  throw forbidden("This record belongs to a clinic outside your assignment");
}

// Mongo filter fragment restricting a query to the user's clinics, e.g. Appointment.find({ ...clinicScopeFilter(req.user) }).
export function clinicScopeFilter(user, field = "clinicId") {
  const allowed = allowedClinicIds(user);
  if (allowed === null) return {};
  return { [field]: { $in: allowed } };
}

// Shorthand role groups used across routers.
export const ROLE_GROUPS = Object.freeze({
  staff: ["Admin", "ClinicManager", "Receptionist", "Provider"],
  frontDesk: ["Admin", "ClinicManager", "Receptionist"], // booking, check-in, patients
  management: ["Admin", "ClinicManager"], // config, analytics, scenarios
  admin: ["Admin"],
});
