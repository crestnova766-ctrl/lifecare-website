// Notification event catalog: what can happen, who receives it by default, and on which channels.
// Admins override the role defaults at /admin/notifications (NotificationRule). Users can mute
// routed events for themselves. "direct" events go to the account owner on both channels and cannot be muted.
import { ROLES } from "../models/index.js";

const on = (inApp, email) => Object.freeze({ inApp, email });

export const NOTIFICATION_EVENTS = Object.freeze([
  // Accounts and security (direct to the account owner)
  {
    event: "account.created", group: "Accounts and security", label: "New staff account",
    description: "Welcome email with a sign-in or set-password link to the new user. Admins see the new account in-app.",
    direct: true, defaults: { Admin: on(true, false) },
  },
  {
    event: "account.access_changed", group: "Accounts and security", label: "Role or clinic access changed",
    description: "Tells the user when an administrator changes their role or clinics.",
    direct: true, defaults: {},
  },
  {
    event: "account.status_changed", group: "Accounts and security", label: "Account deactivated or reactivated",
    description: "Tells the user when their account is deactivated or reactivated.",
    direct: true, defaults: {},
  },
  {
    event: "auth.password_reset", group: "Accounts and security", label: "Password reset link",
    description: "Reset link requested from the sign-in page (valid 30 minutes).",
    direct: true, defaults: {},
  },
  {
    event: "auth.password_changed", group: "Accounts and security", label: "Password changed",
    description: "Security notice after a password change or reset.",
    direct: true, defaults: {},
  },
  {
    event: "auth.password_reset_by_admin", group: "Accounts and security", label: "Password reset by an administrator",
    description: "Tells the user an administrator set a temporary password. The password is never emailed.",
    direct: true, defaults: {},
  },
  {
    event: "auth.account_locked", group: "Accounts and security", label: "Account locked",
    description: "Sent after 5 failed sign-in attempts lock the account for 15 minutes.",
    direct: true, defaults: { Admin: on(true, true) },
  },
  // Appointments
  {
    event: "appointment.booked", group: "Appointments", label: "Appointment booked",
    description: "A new appointment with the provider. The patient gets a demo confirmation (not really sent).",
    defaults: { Provider: on(true, true), ClinicManager: on(false, false), Receptionist: on(false, false) },
  },
  {
    event: "appointment.rescheduled", group: "Appointments", label: "Appointment rescheduled",
    description: "An appointment moved to a new time or provider. The patient gets a demo update (not really sent).",
    defaults: { Provider: on(true, true), ClinicManager: on(false, false), Receptionist: on(false, false) },
  },
  {
    event: "appointment.cancelled", group: "Appointments", label: "Appointment cancelled",
    description: "Cancellations and late cancellations. The patient gets a demo notice (not really sent).",
    defaults: { Provider: on(true, true), ClinicManager: on(true, false), Receptionist: on(false, false) },
  },
  {
    event: "appointment.needs_reassignment", group: "Appointments", label: "Appointments need a new time",
    description: "A change to working hours or leave means some future appointments now fall outside the provider's hours.",
    defaults: { ClinicManager: on(true, true), Receptionist: on(true, true), Provider: on(true, false) },
  },
  {
    event: "appointment.no_show", group: "Appointments", label: "No-show recorded",
    description: "A patient did not attend.",
    defaults: { ClinicManager: on(true, false), Receptionist: on(false, false) },
  },
  // Capacity, reminders, rosters, configuration
  {
    event: "unmet.recorded", group: "Capacity", label: "Patient could not be booked",
    description: "Reception noted a patient they could not book (no free time, provider away or clinic closed).",
    defaults: { ClinicManager: on(true, false), Admin: on(false, false) },
  },
  {
    event: "reminders.failed", group: "Reminders", label: "Reminders failed",
    description: "Reminders that could not be delivered, one notice per clinic each time reminders are sent.",
    defaults: { Receptionist: on(true, false), ClinicManager: on(true, true) },
  },
  {
    event: "roster.leave_changed", group: "Working hours", label: "Leave or blocked time changed",
    description: "Leave or blocked time added or removed for a provider.",
    defaults: { Provider: on(true, true), ClinicManager: on(true, false) },
  },
  {
    event: "policy.updated", group: "Configuration", label: "Clinic rules changed",
    description: "The standard or a clinic's rules changed (late cancellation, reminder times, how far ahead to book, not-arrived alert).",
    defaults: { ClinicManager: on(true, true), Admin: on(true, false) },
  },
].map((e) => Object.freeze({ direct: false, ...e })));

// Internal event used by the admin "send test email" action (not routable).
export const TEST_EVENT = "system.test_email";

const BY_KEY = new Map(NOTIFICATION_EVENTS.map((e) => [e.event, e]));
export const getEventDef = (event) => BY_KEY.get(event) || null;
export const EVENT_KEYS = Object.freeze(NOTIFICATION_EVENTS.map((e) => e.event));

// Roles an event can be routed to (null for the others).
export function applicableRoles(def) {
  return ROLES.filter((r) => def.defaults[r]);
}

// defaults as { role: {inApp,email} | null } for every role.
export function defaultRules(def) {
  return Object.fromEntries(ROLES.map((r) => [r, def.defaults[r] ? { ...def.defaults[r] } : null]));
}
