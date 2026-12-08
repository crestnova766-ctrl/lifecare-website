// Real emails to patients who use the patient portal (verified Google address, portal switched on).
// Patients without a portal account keep the old behaviour: messages are stored, never sent.
import { CustomerAccount, Appointment } from "../models/index.js";
import { env } from "../config/env.js";
import { enqueueEmail, renderEmail } from "./email.js";
import { APPOINTMENT_POPULATE, toAppointmentDTO } from "./appointmentDto.js";

// Active, email-verified portal account linked to this patient, or null.
export async function portalAccountFor(patientId) {
  if (!env.customer.enabled || !patientId) return null;
  return CustomerAccount.findOne({ patientId, status: "active", emailVerifiedAt: { $ne: null } }, "email name patientId").lean();
}

export async function portalAccountsByPatient(patientIds) {
  if (!env.customer.enabled || !patientIds.length) return new Map();
  const rows = await CustomerAccount.find({ patientId: { $in: patientIds }, status: "active", emailVerifiedAt: { $ne: null } }, "email name patientId").lean();
  return new Map(rows.map((r) => [String(r.patientId), r]));
}

export const firstName = (account, fallback = "") => (account?.name || fallback || "").trim().split(/\s+/)[0] || "";

export function whenText(d) {
  return new Date(d).toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

export function appointmentDetails(a) {
  return [
    ["When", whenText(a.startAt)],
    ["Clinic", a.clinic?.name || "-"],
    ["Service", a.service?.name || "-"],
    ["Clinician", a.provider?.displayName || "-"],
    ["Reference", a.refCode || "-"],
  ];
}

// Reminder for one appointment, sent to the patient's portal email.
export async function sendPortalReminder({ appointmentId, account, offsetHours }) {
  const doc = await Appointment.findById(appointmentId).populate(APPOINTMENT_POPULATE).lean();
  if (!doc) return null;
  const a = toAppointmentDTO(doc);
  const name = firstName(account, a.patient?.alias);
  const { text, html } = renderEmail({
    heading: "Appointment reminder",
    greeting: name ? `Hello ${name},` : "Hello,",
    paragraphs: [`This is a reminder of your ${a.service?.name || "clinic"} appointment ${offsetHours ? `in about ${offsetHours} hours` : "soon"}.`],
    details: appointmentDetails(a),
    action: { label: "See my appointments", url: "/portal/appointments" },
    note: "If you can no longer come, please cancel in the patient portal so someone else can use the time.",
  });
  return enqueueEmail({
    to: account.email, patientId: a.patient?._id || null, audience: "customer", event: "customer.reminder",
    subject: `Reminder: ${a.service?.name || "appointment"} on ${whenText(a.startAt)}`, text, html, clinicId: a.clinic?._id || null,
  });
}

// Email content for a portal patient about one appointment. kind: booked | rescheduled | cancelled | attended.
export function portalAppointmentMessage(kind, a, account, { extraLine = null } = {}) {
  const service = a.service?.name || "clinic";
  const name = firstName(account, a.patient?.alias);
  const base = { greeting: name ? `Hello ${name},` : "Hello,", details: appointmentDetails(a) };
  if (kind === "attended") {
    return {
      ...base,
      subject: `Thank you for visiting ${a.clinic?.name || "LifeCare"}`,
      heading: "Thank you for your visit",
      paragraphs: [`Thank you for coming to your ${service} appointment at ${a.clinic?.name || "the clinic"}.`],
      action: { label: "Book your next visit", url: "/portal/book" },
      note: null,
    };
  }
  if (kind === "cancelled") {
    return {
      ...base,
      subject: `Appointment cancelled: ${service}, ${whenText(a.startAt)}`,
      heading: "Appointment cancelled",
      paragraphs: [`Your ${service} appointment at ${a.clinic?.name || "the clinic"} has been cancelled.`, extraLine].filter(Boolean),
      action: { label: "Book another time", url: "/portal/book" },
      note: null,
    };
  }
  return {
    ...base,
    subject: `${kind === "rescheduled" ? "Appointment moved" : "Appointment booked"}: ${service}, ${whenText(a.startAt)}`,
    heading: kind === "rescheduled" ? "Your appointment has moved" : "Appointment booked",
    paragraphs: [kind === "rescheduled" ? `Your ${service} appointment has moved to a new time.` : `Your ${service} appointment is booked.`, extraLine].filter(Boolean),
    action: { label: "See my appointments", url: "/portal/appointments" },
    note: "If you can no longer come, please cancel in the patient portal so someone else can use the time.",
  };
}

// Staff-triggered email to the patient about an appointment. Returns the queued message, or null when
// the patient has no verified portal account (so there is no real address to write to).
export async function sendPortalAppointmentEmail({ appointmentId, kind }) {
  const doc = await Appointment.findById(appointmentId).populate(APPOINTMENT_POPULATE).lean();
  if (!doc) return null;
  const a = toAppointmentDTO(doc);
  const account = await portalAccountFor(a.patient?._id);
  if (!account) return null;
  const { subject, ...tpl } = portalAppointmentMessage(kind, a, account);
  const { text, html } = renderEmail(tpl);
  return enqueueEmail({
    to: account.email, patientId: a.patient?._id || null, audience: "customer", event: `appointment.${kind}`,
    subject, text, html, clinicId: a.clinic?._id || null,
  });
}
