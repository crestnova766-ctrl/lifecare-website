// LifeCare data model (MongoDB / Mongoose). FROZEN CONTRACT: only the supervisor edits this file.
// All patient data is fictional. No clinical fields are stored anywhere.
import mongoose from "mongoose";

const { Schema, model, Types } = mongoose;
const ObjectId = Schema.Types.ObjectId;

export const ROLES = Object.freeze(["Admin", "ClinicManager", "Receptionist", "Provider"]);
export const APPOINTMENT_STATUSES = Object.freeze([
  "booked", "checked_in", "attended", "cancelled", "late_cancelled", "no_show", "rescheduled",
]);
// Statuses that occupy provider time (hold slot locks).
export const ACTIVE_STATUSES = Object.freeze(["booked", "checked_in", "attended"]);
export const REMINDER_STATUSES = Object.freeze(["queued", "sent_simulated", "failed", "cancelled"]);
export const REMINDER_CHANNELS = Object.freeze(["email_sim", "sms_sim"]);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// ---------- Users (staff accounts only; patients never log in) ----------
const userSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  phone: { type: String, trim: true, maxlength: 30 },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ROLES, required: true },
  clinicIds: [{ type: ObjectId, ref: "Clinic" }], // clinic scope; Admin ignores scope
  providerId: { type: ObjectId, ref: "Provider" }, // set when role === "Provider"
  jobTitle: { type: String, trim: true, maxlength: 80 },
  isActive: { type: Boolean, default: true },
  mustChangePassword: { type: Boolean, default: false },
  lastLoginAt: Date,
  failedLoginCount: { type: Number, default: 0 },
  lockedUntil: Date,
  resetPasswordToken: { type: String, select: false },
  resetPasswordExpiresAt: { type: Date, select: false },
  // Personal notification opt-outs (event keys). Mandatory account/security emails ignore these.
  notificationPrefs: {
    inAppOff: { type: [String], default: [] },
    emailOff: { type: [String], default: [] },
  },
}, { timestamps: true });
export const User = model("User", userSchema);

// ---------- Master data ----------
const openingHoursSchema = new Schema({
  weekday: { type: Number, min: 0, max: 6, required: true }, // 0 = Sunday
  open: { type: String, match: HHMM, required: true },
  close: { type: String, match: HHMM, required: true },
}, { _id: false });

const clinicSchema = new Schema({
  code: { type: String, required: true, unique: true, trim: true, uppercase: true },
  name: { type: String, required: true, trim: true },
  address: { type: String, trim: true },
  phone: { type: String, trim: true },
  openingHours: [openingHoursSchema],
  serviceIds: [{ type: ObjectId, ref: "Service" }], // services offered at this clinic
  isActive: { type: Boolean, default: true },
}, { timestamps: true });
export const Clinic = model("Clinic", clinicSchema);

const serviceSchema = new Schema({
  code: { type: String, required: true, unique: true, trim: true, uppercase: true },
  name: { type: String, required: true, trim: true },
  durationMin: { type: Number, required: true, min: 5, max: 240 },
  color: { type: String, default: "#2E7D32" },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });
export const Service = model("Service", serviceSchema);

const providerSchema = new Schema({
  code: { type: String, required: true, unique: true, trim: true, uppercase: true },
  displayName: { type: String, required: true, trim: true },
  specialty: { type: String, trim: true },
  clinicIds: [{ type: ObjectId, ref: "Clinic" }],
  serviceIds: [{ type: ObjectId, ref: "Service" }],
  userId: { type: ObjectId, ref: "User" },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });
export const Provider = model("Provider", providerSchema);

const cancellationReasonSchema = new Schema({
  code: { type: String, required: true, unique: true, trim: true, uppercase: true },
  label: { type: String, required: true, trim: true },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });
export const CancellationReason = model("CancellationReason", cancellationReasonSchema);

// Policy settings. One global doc (clinicId: null) plus optional per-clinic overrides.
const policySchema = new Schema({
  clinicId: { type: ObjectId, ref: "Clinic", default: null },
  lateCancelWindowHours: { type: Number, default: 24, min: 0, max: 168 },
  reminderOffsetsHours: { type: [Number], default: [48, 24] },
  bookingHorizonDays: { type: Number, default: 56, min: 1, max: 365 },
  noShowGraceMinutes: { type: Number, default: 15, min: 0, max: 240 },
  slotGranularityMin: { type: Number, default: 5, enum: [5] },
  defaultReminderChannel: { type: String, enum: REMINDER_CHANNELS, default: "email_sim" },
  updatedBy: { type: ObjectId, ref: "User" },
}, { timestamps: true });
policySchema.index({ clinicId: 1 }, { unique: true });
export const Policy = model("Policy", policySchema);

// ---------- Rosters ----------
const breakSchema = new Schema({
  start: { type: String, match: HHMM, required: true },
  end: { type: String, match: HHMM, required: true },
  label: { type: String, default: "Break" },
}, { _id: false });

const rosterTemplateSchema = new Schema({
  providerId: { type: ObjectId, ref: "Provider", required: true },
  clinicId: { type: ObjectId, ref: "Clinic", required: true },
  weekday: { type: Number, min: 0, max: 6, required: true },
  start: { type: String, match: HHMM, required: true },
  end: { type: String, match: HHMM, required: true },
  breaks: [breakSchema],
  serviceIds: [{ type: ObjectId, ref: "Service" }], // empty = all provider services
  slotCapacity: { type: Number, default: 1, min: 1, max: 1 }, // one patient per slot (no real overbooking)
  effectiveFrom: { type: Date, required: true },
  effectiveTo: { type: Date, default: null },
  isActive: { type: Boolean, default: true },
  updatedBy: { type: ObjectId, ref: "User" },
}, { timestamps: true });
rosterTemplateSchema.index({ providerId: 1, weekday: 1 });
export const RosterTemplate = model("RosterTemplate", rosterTemplateSchema);

// Leave / blocked time. Whole day when allDay; otherwise [startAt, endAt).
const rosterExceptionSchema = new Schema({
  providerId: { type: ObjectId, ref: "Provider", required: true },
  clinicId: { type: ObjectId, ref: "Clinic", default: null }, // null = all clinics
  type: { type: String, enum: ["leave", "blocked"], default: "leave" },
  startAt: { type: Date, required: true },
  endAt: { type: Date, required: true },
  reason: { type: String, trim: true, maxlength: 200 },
  createdBy: { type: ObjectId, ref: "User" },
}, { timestamps: true });
rosterExceptionSchema.index({ providerId: 1, startAt: 1 });
export const RosterException = model("RosterException", rosterExceptionSchema);

// ---------- Patients (fictional references only) ----------
const patientSchema = new Schema({
  refCode: { type: String, required: true, unique: true, match: /^PT-\d{4,6}$/ },
  alias: { type: String, required: true, trim: true, maxlength: 80 },
  simEmail: { type: String, lowercase: true, trim: true },
  simPhone: { type: String, trim: true },
  preferredChannel: { type: String, enum: REMINDER_CHANNELS, default: "email_sim" },
  reminderOptIn: { type: Boolean, default: true },
  homeClinicId: { type: ObjectId, ref: "Clinic" },
  isActive: { type: Boolean, default: true },
  createdBy: { type: ObjectId, ref: "User" },
}, { timestamps: true });
patientSchema.index({ alias: "text", refCode: "text" });
export const Patient = model("Patient", patientSchema);

// ---------- customer (patient portal) accounts ----------
// A customer signs in with Google, proves the address with an emailed 6-digit code, then completes a
// profile that creates (and links) their Patient record. Separate from staff Users on purpose.
export const CUSTOMER_STATUSES = Object.freeze(["pending_verification", "pending_profile", "active", "disabled"]);
const customerVerificationSchema = new Schema({
  codeHash: String,          // HMAC of the code; the code itself is never stored here
  expiresAt: Date,
  attempts: { type: Number, default: 0 },
  sentAt: Date,
  windowStartAt: Date,       // start of the current one-hour send window
  windowCount: { type: Number, default: 0 },
}, { _id: false });
const customerAccountSchema = new Schema({
  googleSub: { type: String, required: true, unique: true },
  email: { type: String, required: true, lowercase: true, trim: true, unique: true },
  name: { type: String, trim: true, maxlength: 120 },
  status: { type: String, enum: CUSTOMER_STATUSES, default: "pending_verification" },
  emailVerifiedAt: Date,
  verification: { type: customerVerificationSchema, default: () => ({}) },
  patientId: { type: ObjectId, ref: "Patient" },
  consentVersion: String,
  consentAt: Date,
  lastLoginAt: Date,
}, { timestamps: true });
customerAccountSchema.index({ patientId: 1 }, { unique: true, partialFilterExpression: { patientId: { $type: "objectId" } } });
export const CustomerAccount = model("CustomerAccount", customerAccountSchema);

// ---------- Appointments ----------
const appointmentSchema = new Schema({
  refCode: { type: String, unique: true, sparse: true }, // AP-000123
  clinicId: { type: ObjectId, ref: "Clinic", required: true },
  providerId: { type: ObjectId, ref: "Provider", required: true },
  serviceId: { type: ObjectId, ref: "Service", required: true },
  patientId: { type: ObjectId, ref: "Patient", required: true },
  startAt: { type: Date, required: true },
  endAt: { type: Date, required: true },
  status: { type: String, enum: APPOINTMENT_STATUSES, default: "booked" },
  bookedBy: { type: ObjectId, ref: "User" },
  bookedAt: { type: Date, default: Date.now }, // lead time = startAt - bookedAt
  arrivedAt: Date, // check-in
  seenAt: Date, // optional, enables average delay KPI
  completedAt: Date,
  cancelledAt: Date,
  cancelReasonCode: String,
  cancelNote: { type: String, maxlength: 200 },
  attendedOverrideReason: { type: String, maxlength: 200 },
  rescheduledFromId: { type: ObjectId, ref: "Appointment" },
  rescheduledToId: { type: ObjectId, ref: "Appointment" },
  needsReassignment: { type: Boolean, default: false },
  reassignmentReason: { type: String, maxlength: 200 },
  reminderCoverage: { type: Boolean, default: false }, // true once any reminder is sent_simulated
  notes: { type: String, maxlength: 200 }, // administrative only, never clinical
}, { timestamps: true });
appointmentSchema.index({ clinicId: 1, startAt: 1 });
appointmentSchema.index({ providerId: 1, startAt: 1 });
appointmentSchema.index({ status: 1, startAt: 1 });
appointmentSchema.index({ patientId: 1, startAt: -1 });
appointmentSchema.pre("validate", function checkRange(next) {
  if (this.startAt && this.endAt && this.endAt <= this.startAt) {
    return next(new Error("endAt must be after startAt"));
  }
  return next();
});
export const Appointment = model("Appointment", appointmentSchema);

// Double-booking guard: one lock row per provider per 5-minute tick of an active appointment.
// Written inside the booking transaction; the unique index rejects any overlap.
const slotLockSchema = new Schema({
  providerId: { type: ObjectId, ref: "Provider", required: true },
  tick: { type: Date, required: true }, // start of a 5-minute tick
  appointmentId: { type: ObjectId, ref: "Appointment", required: true },
}, { timestamps: false });
slotLockSchema.index({ providerId: 1, tick: 1 }, { unique: true });
slotLockSchema.index({ appointmentId: 1 });
export const SlotLock = model("SlotLock", slotLockSchema);

// Append-only status history.
const appointmentEventSchema = new Schema({
  appointmentId: { type: ObjectId, ref: "Appointment", required: true },
  fromStatus: { type: String, default: null },
  toStatus: { type: String, required: true },
  actorUserId: { type: ObjectId, ref: "User" },
  actorRole: String,
  reason: { type: String, maxlength: 300 },
  meta: Schema.Types.Mixed,
  occurredAt: { type: Date, default: Date.now },
}, { timestamps: false });
appointmentEventSchema.index({ appointmentId: 1, occurredAt: 1 });
export const AppointmentEvent = model("AppointmentEvent", appointmentEventSchema);

// ---------- Reminders (simulated only: never sent to real people) ----------
const reminderSchema = new Schema({
  appointmentId: { type: ObjectId, ref: "Appointment", required: true },
  patientId: { type: ObjectId, ref: "Patient", required: true },
  clinicId: { type: ObjectId, ref: "Clinic", required: true },
  channel: { type: String, enum: REMINDER_CHANNELS, required: true },
  offsetHours: { type: Number, required: true },
  scheduledFor: { type: Date, required: true },
  status: { type: String, enum: REMINDER_STATUSES, default: "queued" },
  sentAt: Date,
  failureReason: String,
  message: { type: String, maxlength: 500 },
  attempts: { type: Number, default: 0 },
}, { timestamps: true });
reminderSchema.index({ status: 1, scheduledFor: 1 });
reminderSchema.index({ appointmentId: 1, offsetHours: 1 }, { unique: true });
export const Reminder = model("Reminder", reminderSchema);

// Demand that could not be booked (feeds capacity planning).
const unmetRequestSchema = new Schema({
  clinicId: { type: ObjectId, ref: "Clinic", required: true },
  serviceId: { type: ObjectId, ref: "Service", required: true },
  providerId: { type: ObjectId, ref: "Provider" },
  requestedDate: { type: Date, required: true },
  reason: { type: String, enum: ["no_slot", "provider_unavailable", "outside_hours", "other"], default: "no_slot" },
  note: { type: String, maxlength: 200 },
  createdBy: { type: ObjectId, ref: "User" },
}, { timestamps: true });
unmetRequestSchema.index({ clinicId: 1, requestedDate: 1 });
export const UnmetRequest = model("UnmetRequest", unmetRequestSchema);

// ---------- Audit (append-only) ----------
const auditEventSchema = new Schema({
  actorUserId: { type: ObjectId, ref: "User", default: null },
  actorEmail: String,
  actorRole: String,
  action: { type: String, required: true }, // e.g. auth.login, appointment.create, access.denied
  entityType: String,
  entityId: String,
  clinicId: { type: ObjectId, ref: "Clinic", default: null },
  outcome: { type: String, enum: ["success", "denied", "failure"], default: "success" },
  details: Schema.Types.Mixed,
  ip: String,
  occurredAt: { type: Date, default: Date.now },
}, { timestamps: false });
auditEventSchema.index({ occurredAt: -1 });
auditEventSchema.index({ action: 1, occurredAt: -1 });
auditEventSchema.index({ clinicId: 1, occurredAt: -1 });
export const AuditEvent = model("AuditEvent", auditEventSchema);

// ---------- Capacity scenarios (simulation only) ----------
const scenarioSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  clinicId: { type: ObjectId, ref: "Clinic", default: null }, // null = all clinics in scope
  baselineFrom: { type: Date, required: true },
  baselineTo: { type: Date, required: true },
  assumptions: {
    reminderCoveragePct: { type: Number, min: 0, max: 100 },
    appointmentLengthByService: { type: Map, of: Number, default: {} }, // serviceId -> minutes
    reservedSlotsPct: { type: Number, min: 0, max: 50, default: 0 },
    overbookingPct: { type: Number, min: 0, max: 20, default: 0 }, // SIMULATION ONLY
  },
  baseline: Schema.Types.Mixed, // computed baseline metrics
  results: Schema.Types.Mixed, // computed scenario metrics + deltas
  label: { type: String, default: "Estimate - not a verified clinical improvement." },
  createdBy: { type: ObjectId, ref: "User" },
}, { timestamps: true });
export const Scenario = model("Scenario", scenarioSchema);

// ---------- Notifications (added 2026-11-20, session 2) ----------
export const NOTIFICATION_SEVERITIES = Object.freeze(["info", "success", "warning", "error"]);
export const EMAIL_STATUSES = Object.freeze(["queued", "sent", "failed", "logged", "simulated", "skipped"]);
export const EMAIL_AUDIENCES = Object.freeze(["staff", "patient", "customer"]);

// In-app notification for one staff user.
const notificationSchema = new Schema({
  userId: { type: ObjectId, ref: "User", required: true },
  event: { type: String, required: true },
  title: { type: String, required: true, maxlength: 160 },
  body: { type: String, maxlength: 600 },
  link: { type: String, maxlength: 300 },
  severity: { type: String, enum: NOTIFICATION_SEVERITIES, default: "info" },
  clinicId: { type: ObjectId, ref: "Clinic", default: null },
  entityType: String,
  entityId: String,
  readAt: { type: Date, default: null },
}, { timestamps: true });
notificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 180 }); // keep 180 days
export const Notification = model("Notification", notificationSchema);

// Email log + outbound queue. Patient messages are stored as "simulated" and never reach a mail transport.
const emailMessageSchema = new Schema({
  to: { type: String, lowercase: true, trim: true, default: "" },
  toUserId: { type: ObjectId, ref: "User", default: null },
  patientId: { type: ObjectId, ref: "Patient", default: null },
  audience: { type: String, enum: EMAIL_AUDIENCES, required: true },
  event: { type: String, required: true },
  subject: { type: String, required: true, maxlength: 200 },
  text: { type: String, required: true },
  html: String,
  status: { type: String, enum: EMAIL_STATUSES, default: "queued" },
  transport: { type: String, enum: ["outbox", "smtp", "brevo", "gmail", "none"], default: "outbox" },
  deliveredTo: String, // actual recipient when EMAIL_REDIRECT_TO is set
  statusReason: String, // why skipped / simulated / logged
  attempts: { type: Number, default: 0 },
  nextAttemptAt: Date,
  lockedAt: Date,
  lastError: String,
  sentAt: Date,
  providerMessageId: String,
  sensitive: { type: Boolean, default: false }, // carries a credential link: redacted once delivered
  redacted: { type: Boolean, default: false },
  clinicId: { type: ObjectId, ref: "Clinic", default: null },
}, { timestamps: true });
emailMessageSchema.index({ status: 1, nextAttemptAt: 1 });
emailMessageSchema.index({ createdAt: -1 });
emailMessageSchema.index({ toUserId: 1, createdAt: -1 });
export const EmailMessage = model("EmailMessage", emailMessageSchema);

// Admin overrides of the default event -> role -> channel routing (defaults live in services/notificationCatalog.js).
const channelPairSchema = new Schema({ inApp: Boolean, email: Boolean }, { _id: false });
const notificationRuleSchema = new Schema({
  event: { type: String, required: true, unique: true },
  roles: { type: Map, of: channelPairSchema, default: {} },
  updatedBy: { type: ObjectId, ref: "User" },
}, { timestamps: true });
export const NotificationRule = model("NotificationRule", notificationRuleSchema);

export { Types };
