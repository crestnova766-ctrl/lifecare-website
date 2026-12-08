// Central configuration. Secrets come only from backend/.env (see .env.example). No fallback secrets.
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(here, "..", "..", ".env") });

const isTest = process.env.NODE_ENV === "test";
// The patient portal never stops the server from starting: if it is switched on without its settings,
// it stays off and a warning is logged.
const customerRequested = String(process.env.CUSTOMER_PORTAL_ENABLED || "").trim().toLowerCase() === "true";
const customerMissing = ["GOOGLE_CLIENT_ID", ...(isTest ? [] : ["CUSTOMER_JWT_SECRET"])].filter((k) => !process.env[k]);
const customerEnabled = customerRequested && customerMissing.length === 0;
if (customerRequested && customerMissing.length) {
  console.warn(`[env] Patient portal requested but missing ${customerMissing.join(", ")}: the portal stays OFF.`);
}
const required = ["MONGO_URI", "JWT_SECRET"];

// Email delivery: "outbox" (store only, default), "smtp", "brevo" (Brevo HTTP API) or "gmail" (Gmail API).
// Brevo and Gmail use HTTPS, so they work where SMTP ports are blocked (Render's free plan).
const transportWanted = String(process.env.EMAIL_TRANSPORT || "outbox").trim().toLowerCase();
const brevoApiKey = (process.env.BREVO_API_KEY || "").trim();
const gmailClientId = (process.env.GMAIL_CLIENT_ID || "").trim();
const gmailClientSecret = (process.env.GMAIL_CLIENT_SECRET || "").trim();
const gmailRefreshToken = (process.env.GMAIL_REFRESH_TOKEN || "").trim();
let emailTransport = isTest ? "outbox" : (["smtp", "brevo", "gmail"].includes(transportWanted) ? transportWanted : "outbox");
if (emailTransport === "brevo" && !brevoApiKey) {
  console.warn("[env] EMAIL_TRANSPORT=brevo but BREVO_API_KEY is missing: emails stay in the Email log (outbox).");
  emailTransport = "outbox";
}
const gmailMissing = [["GMAIL_CLIENT_ID", gmailClientId], ["GMAIL_CLIENT_SECRET", gmailClientSecret], ["GMAIL_REFRESH_TOKEN", gmailRefreshToken]]
  .filter(([, v]) => !v).map(([k]) => k);
if (emailTransport === "gmail" && gmailMissing.length) {
  console.warn(`[env] EMAIL_TRANSPORT=gmail but ${gmailMissing.join(", ")} missing: emails stay in the Email log (outbox).`);
  emailTransport = "outbox";
}
const missing = required.filter((k) => !process.env[k]);
if (missing.length && !isTest) {
  throw new Error(`Missing environment variables: ${missing.join(", ")} (copy backend/.env.example to backend/.env)`);
}

export const env = Object.freeze({
  nodeEnv: process.env.NODE_ENV || "development",
  isTest,
  port: Number(process.env.PORT) || 5001,
  mongoUri: process.env.MONGO_URI,
  jwtSecret: process.env.JWT_SECRET || (isTest ? "test-only-secret" : undefined),
  clientUrl: process.env.CLIENT_URL || "http://localhost:5173",
  // Hosting: number of proxies in front of the app (Render: 1). Default "loopback" for local use.
  trustProxy: /^\d+$/.test(String(process.env.TRUST_PROXY || "")) ? Number(process.env.TRUST_PROXY) : (process.env.TRUST_PROXY || "loopback"),
  // Hosting: built React app to serve from the API origin (relative paths resolve from backend/).
  webDir: process.env.WEB_DIR ? path.resolve(here, "..", "..", process.env.WEB_DIR) : null,
  enableJobs: process.env.LIFECARE_ENABLE_JOBS !== "false" && !isTest,
  // Customer (patient) portal: Google sign-in plus an emailed 6-digit code. Off unless CUSTOMER_PORTAL_ENABLED=true.
  customer: Object.freeze({
    enabled: customerEnabled,
    googleClientId: (process.env.GOOGLE_CLIENT_ID || "").trim(),
    jwtSecret: process.env.CUSTOMER_JWT_SECRET || (isTest ? "test-only-customer-secret" : undefined),
    // Optional allow-list for demos: comma-separated emails or @domains. Empty = any Google account.
    allowedEmails: (process.env.CUSTOMER_ALLOWED_EMAILS || "").split(",").map((v) => v.trim().toLowerCase()).filter(Boolean),
    // Local development only: return the code in the API response when emails are not really sent.
    showDevCodes: process.env.NODE_ENV !== "production" && process.env.CUSTOMER_SHOW_DEV_CODES !== "false",
  }),
  // Email delivery. "outbox" (default) stores every email in the email log and sends nothing.
  // "smtp" sends staff emails through SMTP_*. Patients are never emailed (simulated only).
  email: Object.freeze({
    transport: emailTransport,
    brevoApiKey,
    gmailClientId,
    gmailClientSecret,
    gmailRefreshToken,
    from: (process.env.EMAIL_FROM || "LifeCare <no-reply@lifecare.local>").trim(),
    redirectTo: (process.env.EMAIL_REDIRECT_TO || "").trim(),
    smtpHost: (process.env.SMTP_HOST || "").trim(),
    smtpPort: Number(process.env.SMTP_PORT) || 587,
    smtpSecure: String(process.env.SMTP_SECURE || "").trim() === "true",
    smtpUser: (process.env.SMTP_USER || "").trim(),
    smtpPass: process.env.SMTP_PASS || "",
  }),
});

export default env;
