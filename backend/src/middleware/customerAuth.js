// Customer (patient portal) authentication. Separate cookie, separate signing secret and separate
// account collection from staff, so a customer token can never pass the staff `authenticate` check.
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { CustomerAccount } from "../models/index.js";
import { unauthorized, forbidden, HttpError } from "./errors.js";

export const CUSTOMER_COOKIE = "lc_cust";
const TTL_SECONDS = 8 * 60 * 60;

export function signCustomerToken(account) {
  return jwt.sign({ sub: String(account._id), typ: "customer" }, env.customer.jwtSecret, { expiresIn: TTL_SECONDS });
}

export function setCustomerCookie(res, token) {
  res.cookie(CUSTOMER_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.nodeEnv === "production",
    maxAge: TTL_SECONDS * 1000,
    path: "/api/v1/customer",
  });
}

export function clearCustomerCookie(res) {
  res.clearCookie(CUSTOMER_COOKIE, { httpOnly: true, sameSite: "lax", secure: env.nodeEnv === "production", path: "/api/v1/customer" });
}

// 404 for every customer route while the portal is switched off.
export function requirePortalEnabled(req, res, next) {
  if (!env.customer.enabled) return next(new HttpError(404, "NOT_FOUND", "Not found"));
  return next();
}

// Sets req.customer (lean CustomerAccount). 401 without a valid customer session.
export async function authenticateCustomer(req, res, next) {
  try {
    const token = req.cookies?.[CUSTOMER_COOKIE];
    if (!token) throw unauthorized();
    let payload;
    try {
      payload = jwt.verify(token, env.customer.jwtSecret);
    } catch {
      throw unauthorized("Your session has expired. Please sign in again.");
    }
    if (payload.typ !== "customer") throw unauthorized();
    const account = await CustomerAccount.findById(payload.sub).lean();
    if (!account || account.status === "disabled") throw unauthorized("This account is not available");
    req.customer = account;
    return next();
  } catch (err) {
    return next(err);
  }
}

// Only customers whose email is verified and whose profile is complete.
export function requireActiveCustomer(req, res, next) {
  if (req.customer?.status !== "active") return next(forbidden("Finish setting up your account first"));
  return next();
}
