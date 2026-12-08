// Central configuration. Secrets come only from backend/.env (see .env.example). No fallback secrets.
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(here, "..", "..", ".env") });

const isTest = process.env.NODE_ENV === "test";
const required = ["MONGO_URI", "JWT_SECRET"];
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
  // Email delivery. "outbox" (default) stores every email in the email log and sends nothing.
  // "smtp" sends staff emails through SMTP_*. Patients are never emailed (simulated only).
  email: Object.freeze({
    transport: isTest ? "outbox" : (String(process.env.EMAIL_TRANSPORT || "outbox").trim().toLowerCase() === "smtp" ? "smtp" : "outbox"),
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
