// LifeCare API application. FROZEN CONTRACT: only the supervisor edits mounts here.
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { notFound, errorHandler } from "./middleware/errors.js";
import { authenticate } from "./middleware/auth.js";

import healthRoutes from "./modules/health/health.routes.js";
import authRoutes from "./modules/auth/auth.routes.js";
import usersRoutes from "./modules/users/users.routes.js";
import clinicsRoutes from "./modules/clinics/clinics.routes.js";
import servicesRoutes from "./modules/services/services.routes.js";
import cancellationReasonsRoutes from "./modules/masterdata/cancellationReasons.routes.js";
import policiesRoutes from "./modules/policies/policies.routes.js";
import providersRoutes from "./modules/providers/providers.routes.js";
import rostersRoutes from "./modules/rosters/rosters.routes.js";
import availabilityRoutes from "./modules/availability/availability.routes.js";
import patientsRoutes from "./modules/patients/patients.routes.js";
import appointmentsRoutes from "./modules/appointments/appointments.routes.js";
import outcomesRoutes from "./modules/appointments/outcomes.routes.js";
import sessionsRoutes from "./modules/provider/sessions.routes.js";
import remindersRoutes from "./modules/reminders/reminders.routes.js";
import dashboardRoutes from "./modules/dashboard/dashboard.routes.js";
import analyticsRoutes from "./modules/analytics/analytics.routes.js";
import scenariosRoutes from "./modules/scenarios/scenarios.routes.js";
import auditRoutes from "./modules/audit/audit.routes.js";
import unmetRoutes from "./modules/unmet/unmet.routes.js";
import notificationsRoutes from "./modules/notifications/notifications.routes.js";

export function createApp({ clientUrl = "http://localhost:5173" } = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");
  app.use(cors({ origin: [clientUrl, "http://localhost:5173", "http://127.0.0.1:5173"], credentials: true }));
  app.use(express.json({ limit: "200kb" }));
  app.use(cookieParser());

  const v1 = express.Router();
  // Public
  v1.use("/health", healthRoutes);
  v1.use("/auth", authRoutes); // login/forgot/reset are public; /me etc. authenticate inside

  // Everything below requires a signed-in staff user. Role and clinic checks happen inside each router.
  v1.use(authenticate);
  v1.use("/users", usersRoutes);
  v1.use("/clinics", clinicsRoutes);
  v1.use("/services", servicesRoutes);
  v1.use("/cancellation-reasons", cancellationReasonsRoutes);
  v1.use("/policies", policiesRoutes);
  v1.use("/providers", providersRoutes);
  v1.use("/rosters", rostersRoutes);
  v1.use("/availability", availabilityRoutes);
  v1.use("/patients", patientsRoutes);
  v1.use("/appointments", appointmentsRoutes);
  v1.use("/appointments", outcomesRoutes);
  v1.use("/provider", sessionsRoutes);
  v1.use("/reminders", remindersRoutes);
  v1.use("/dashboard", dashboardRoutes);
  v1.use("/analytics", analyticsRoutes);
  v1.use("/scenarios", scenariosRoutes);
  v1.use("/audit", auditRoutes);
  v1.use("/unmet-requests", unmetRoutes);
  v1.use("/notifications", notificationsRoutes);

  app.use("/api/v1", v1);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

export default createApp;
