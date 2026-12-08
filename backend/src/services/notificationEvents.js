// Domain helpers: one function per notification event. Each builds role-aware content and calls notify().
// Called after the change is committed. All of them are fire-and-forget unless awaited explicitly.
import { Appointment, Clinic, Patient, Provider } from "../models/index.js";
import { APPOINTMENT_POPULATE, toAppointmentDTO } from "./appointmentDto.js";
import { notify, track } from "./notifications.js";
import { portalAccountFor, portalAppointmentMessage } from "./customerEmails.js";

const FRONT_DESK = ["Admin", "ClinicManager", "Receptionist"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0");
// Server local time, same wording as reminder messages: "Tue 24 Nov 2026 at 10:00".
const when = (date) => {
  const d = new Date(date);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} at ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const roleLabel = (r) => ({ ClinicManager: "Clinic manager", Receptionist: "Receptionist", Provider: "Provider", Admin: "Administrator" }[r] || r);

// ---------- accounts and security (direct) ----------

// Awaited by POST /users so the response can report the welcome email status.
export function notifyAccountCreated(user, req, { setPasswordToken = null } = {}) {
  const setUrl = setPasswordToken ? `/reset-password/${setPasswordToken}` : null;
  return notify("account.created", {
    req,
    directUser: user,
    entityType: "User",
    entityId: user._id,
    build: (r, { direct }) => (direct
      ? {
        title: "Welcome to LifeCare",
        body: `Your ${roleLabel(user.role)} account is ready.`,
        link: "/profile",
        severity: "success",
        email: {
          subject: "Your LifeCare account is ready",
          sensitive: !!setUrl,
          paragraphs: [
            `${req?.user?.name || "An administrator"} created a LifeCare staff account for you.`,
            setUrl
              ? "Choose your password with the button below. The link works once and expires in 72 hours."
              : "Your administrator will give you a temporary password. You can also use \"Forgot password\" on the sign-in page.",
          ],
          details: [["Email", user.email], ["Role", roleLabel(user.role)]],
          action: setUrl ? { label: "Set my password", url: setUrl } : { label: "Sign in", url: "/login" },
          note: "If you did not expect this account, ignore this email and tell your administrator.",
        },
      }
      : {
        title: "New staff account created",
        body: `${user.name} (${roleLabel(user.role)}) was added by ${req?.user?.name || "an administrator"}.`,
        link: "/admin/users",
        severity: "info",
        email: { subject: `New LifeCare account: ${user.name}`, paragraphs: [`${user.name} (${user.email}) was added as ${roleLabel(user.role)}.`], action: { label: "Open users", url: "/admin/users" } },
      }),
  });
}

export function notifyAccessChanged(user, req, { before, after, clinicNames = [] }) {
  return notify("account.access_changed", {
    req,
    directUser: user,
    entityType: "User",
    entityId: user._id,
    build: () => ({
      title: "Your LifeCare access changed",
      body: `Role: ${roleLabel(after.role)}. Clinics: ${clinicNames.join(", ") || "all"}.`,
      link: "/profile",
      severity: "info",
      email: {
        subject: "Your LifeCare access changed",
        paragraphs: [`${req?.user?.name || "An administrator"} updated your role or clinic access. The change applies the next time you open LifeCare.`],
        details: [
          ["Previous role", roleLabel(before.role)],
          ["New role", roleLabel(after.role)],
          ["Clinics", clinicNames.join(", ") || (after.role === "Admin" ? "All clinics" : "None")],
        ],
        action: { label: "Open my profile", url: "/profile" },
      },
    }),
  });
}

export function notifyStatusChanged(user, req, { active }) {
  return notify("account.status_changed", {
    req,
    directUser: user,
    entityType: "User",
    entityId: user._id,
    build: () => ({
      title: active ? "Your LifeCare account was reactivated" : "Your LifeCare account was deactivated",
      body: active ? "You can sign in again." : "You can no longer sign in. Contact your administrator if this is unexpected.",
      link: "/profile",
      severity: active ? "success" : "warning",
      email: {
        subject: active ? "Your LifeCare account was reactivated" : "Your LifeCare account was deactivated",
        paragraphs: [active
          ? `${req?.user?.name || "An administrator"} reactivated your account. You can sign in again.`
          : `${req?.user?.name || "An administrator"} deactivated your account. You can no longer sign in. Contact your administrator if this is unexpected.`],
        action: active ? { label: "Sign in", url: "/login" } : null,
      },
    }),
  });
}

export function notifyPasswordReset(user, req, token) {
  return notify("auth.password_reset", {
    req,
    directUser: user,
    entityType: "User",
    entityId: user._id,
    build: () => ({
      title: "Password reset requested",
      body: "A password reset link was sent to your email address.",
      link: "/profile",
      severity: "warning",
      email: {
        subject: "Reset your LifeCare password",
        sensitive: true,
        paragraphs: ["Someone asked to reset the password for your LifeCare account. The link below works once and expires in 30 minutes."],
        action: { label: "Choose a new password", url: `/reset-password/${token}` },
        note: "If you did not ask for this, ignore this email. Your password stays the same.",
      },
    }),
  });
}

export function notifyPasswordChanged(user, req, { via = "profile" } = {}) {
  return notify("auth.password_changed", {
    req,
    directUser: user,
    entityType: "User",
    entityId: user._id,
    build: () => ({
      title: "Your password was changed",
      body: via === "reset" ? "Your password was reset with an email link." : "Your password was changed from your profile.",
      link: "/profile",
      severity: "info",
      email: {
        subject: "Your LifeCare password was changed",
        paragraphs: [
          `Your LifeCare password was changed ${via === "reset" ? "using a reset link" : "from your profile"} on ${when(new Date())}.`,
          "If this was not you, contact your administrator straight away.",
        ],
      },
    }),
  });
}

export function notifyAdminPasswordReset(user, req) {
  return notify("auth.password_reset_by_admin", {
    req,
    directUser: user,
    entityType: "User",
    entityId: user._id,
    build: () => ({
      title: "An administrator reset your password",
      body: "Ask your administrator for the temporary password. You will choose a new one when you sign in.",
      link: "/profile",
      severity: "warning",
      email: {
        subject: "Your LifeCare password was reset",
        paragraphs: [
          `${req?.user?.name || "An administrator"} set a temporary password for your account. For security it is not included in this email.`,
          "Ask your administrator for it, then choose a new password after you sign in.",
        ],
        action: { label: "Sign in", url: "/login" },
      },
    }),
  });
}

export function notifyAccountLocked(user, req, { lockedUntil }) {
  return notify("auth.account_locked", {
    req,
    directUser: user,
    entityType: "User",
    entityId: user._id,
    build: (r, { direct }) => (direct
      ? {
        title: "Your account was locked",
        body: `Too many failed sign-in attempts. Try again after ${lockedUntil.toLocaleTimeString()}.`,
        link: "/profile",
        severity: "error",
        email: {
          subject: "Your LifeCare account was locked",
          paragraphs: [
            `There were 5 failed sign-in attempts for your account, so it is locked until ${when(lockedUntil)}.`,
            "If this was not you, reset your password and tell your administrator.",
          ],
          action: { label: "Reset my password", url: "/forgot-password" },
        },
      }
      : {
        title: "Staff account locked",
        body: `${user.name} (${user.email}) was locked after 5 failed sign-in attempts.`,
        link: "/admin/audit",
        severity: "warning",
        email: { subject: `LifeCare account locked: ${user.email}`, paragraphs: [`${user.name} (${user.email}) was locked until ${when(lockedUntil)} after 5 failed sign-in attempts.`], action: { label: "Open audit log", url: "/admin/audit" } },
      }),
  });
}

// ---------- appointments ----------

const APPT_TEXT = {
  "appointment.booked": { verb: "booked", title: "New appointment", patientSubject: "Your appointment is confirmed", severity: "success" },
  "appointment.rescheduled": { verb: "rescheduled", title: "Appointment rescheduled", patientSubject: "Your appointment has moved", severity: "info" },
  "appointment.cancelled": { verb: "cancelled", title: "Appointment cancelled", patientSubject: "Your appointment was cancelled", severity: "warning" },
};

function apptDetails(a) {
  return [
    ["When", when(a.startAt)],
    ["Service", a.service?.name || "-"],
    ["Clinic", a.clinic?.name || "-"],
    ["Provider", a.provider?.displayName || "-"],
    ["Patient", `${a.patient?.refCode || ""} ${a.patient?.alias || ""}`.trim() || "-"],
    ["Reference", a.refCode || "-"],
  ];
}

const apptLink = (role, id) => (FRONT_DESK.includes(role) ? `/appointments/${id}` : "/provider");

// Background: loads the appointment, the previous one (reschedule) and the patient, then notifies.
export function notifyAppointment(event, appointmentId, req, { previousId = null, late = false, notifyPatient = true } = {}) {
  const meta = APPT_TEXT[event];
  return track((async () => {
    const doc = await Appointment.findById(appointmentId).populate(APPOINTMENT_POPULATE).lean();
    if (!doc) return null;
    const a = toAppointmentDTO(doc);
    const prev = previousId ? toAppointmentDTO(await Appointment.findById(previousId).populate(APPOINTMENT_POPULATE).lean()) : null;
    const patient = a.patient?._id ? await Patient.findById(a.patient._id, "simEmail alias refCode isActive").lean() : null;
    const providerIds = [...new Set([a.provider?._id, prev?.provider?._id].filter(Boolean).map(String))];
    const title = event === "appointment.cancelled" && late ? "Late cancellation" : meta.title;
    const summary = `${a.patient?.alias || "Patient"} - ${a.service?.name || "appointment"} on ${when(a.startAt)} at ${a.clinic?.name || "the clinic"}`;
    const extraLine = prev && event === "appointment.rescheduled" ? `Previously ${when(prev.startAt)} with ${prev.provider?.displayName || "another provider"}.` : null;
    const cancelLine = event === "appointment.cancelled" ? `Reason: ${a.cancelReasonCode || "not given"}${late ? " (inside the late-cancellation window)" : ""}.` : null;

    const build = (r) => ({
      title,
      body: [summary, extraLine, cancelLine].filter(Boolean).join(" "),
      link: apptLink(r.role, a._id),
      severity: late ? "warning" : meta.severity,
      email: {
        subject: `${title}: ${a.service?.name || "appointment"} ${when(a.startAt)}`,
        paragraphs: [`An appointment was ${meta.verb} ${req?.user?.role === "Customer" ? "online by the patient" : `by ${req?.user?.name || "the front desk"}`}.`, extraLine, cancelLine].filter(Boolean),
        details: apptDetails(a),
        action: { label: r.role === "Provider" ? "Open my sessions" : "Open appointment", url: apptLink(r.role, a._id) },
      },
    });

    // Patients with a verified portal account get a real email; everyone else gets a stored (never sent) message.
    const account = patient && patient.isActive !== false ? await portalAccountFor(patient._id) : null;
    const portalMsg = account
      ? (() => {
        const kind = event === "appointment.cancelled" ? "cancelled" : event === "appointment.rescheduled" ? "rescheduled" : "booked";
        return { to: account.email, audience: "customer", patientId: patient._id, ...portalAppointmentMessage(kind, a, account, { extraLine }) };
      })()
      : null;
    const patientMsg = !notifyPatient ? null : portalMsg || (patient?.simEmail && patient.isActive !== false
      ? {
        to: patient.simEmail,
        patientId: patient._id,
        subject: meta.patientSubject,
        heading: meta.patientSubject,
        greeting: `Hello ${patient.alias},`,
        paragraphs: [
          event === "appointment.cancelled"
            ? `Your ${a.service?.name || "clinic"} appointment on ${when(a.startAt)} at ${a.clinic?.name} has been cancelled.`
            : `Your ${a.service?.name || "clinic"} appointment is on ${when(a.startAt)} at ${a.clinic?.name} with ${a.provider?.displayName}.`,
          extraLine,
        ].filter(Boolean),
        details: [["Reference", a.refCode || "-"]],
        note: "Simulated message: LifeCare never contacts real patients.",
      }
      : null);

    // One dispatch per provider involved (reschedule to another provider tells both).
    const results = [];
    for (const [i, providerId] of providerIds.entries()) {
      results.push(await notify(event, {
        req, clinicId: a.clinic?._id, providerId, build, patient: i === 0 ? patientMsg : null, entityType: "Appointment", entityId: a._id,
      }));
    }
    return results;
  })().catch((err) => console.error(`[notify] ${event} failed:`, err.message)));
}

// One notification per clinic for every batch of newly flagged appointments.
export function notifyNeedsReassignment({ providerId, appointments, req }) {
  if (!appointments?.length) return null;
  return track((async () => {
    const provider = await Provider.findById(providerId, "displayName").lean();
    const byClinic = new Map();
    for (const a of appointments) {
      const k = String(a.clinicId);
      if (!byClinic.has(k)) byClinic.set(k, []);
      byClinic.get(k).push(a);
    }
    for (const [clinicId, list] of byClinic) {
      const clinic = await Clinic.findById(clinicId, "name").lean();
      const first = list.reduce((m, a) => (a.startAt < m ? a.startAt : m), list[0].startAt);
      const n = list.length;
      const body = `${n} future appointment${n === 1 ? "" : "s"} for ${provider?.displayName || "a provider"} at ${clinic?.name || "the clinic"} no longer fit the roster (first: ${when(first)}).`;
      await notify("appointment.needs_reassignment", {
        req,
        clinicId,
        providerId,
        entityType: "Provider",
        entityId: providerId,
        build: (r) => ({
          title: `${n} appointment${n === 1 ? "" : "s"} need reassignment`,
          body,
          link: r.role === "Provider" ? "/provider" : r.role === "Receptionist" ? "/reception" : "/manager",
          severity: "warning",
          email: {
            subject: `Action needed: ${n} appointment${n === 1 ? "" : "s"} to reassign at ${clinic?.name || "your clinic"}`,
            paragraphs: [body, "Reschedule each flagged appointment or move it to another provider. Nothing was cancelled automatically."],
            action: { label: "Review follow-ups", url: r.role === "Receptionist" ? "/reception" : "/manager" },
          },
        }),
      });
    }
  })().catch((err) => console.error("[notify] needs_reassignment failed:", err.message)));
}

export function notifyNoShow(appointmentId, req) {
  return track((async () => {
    const doc = await Appointment.findById(appointmentId).populate(APPOINTMENT_POPULATE).lean();
    if (!doc) return;
    const a = toAppointmentDTO(doc);
    await notify("appointment.no_show", {
      req,
      clinicId: a.clinic?._id,
      entityType: "Appointment",
      entityId: a._id,
      build: (r) => ({
        title: "No-show recorded",
        body: `${a.patient?.refCode} ${a.patient?.alias} did not attend ${a.service?.name} with ${a.provider?.displayName} (${when(a.startAt)}).`,
        link: apptLink(r.role, a._id),
        severity: "warning",
        email: { subject: `No-show: ${a.refCode}`, paragraphs: ["A no-show was recorded."], details: apptDetails(a), action: { label: "Open appointment", url: apptLink(r.role, a._id) } },
      }),
    });
  })().catch((err) => console.error("[notify] no_show failed:", err.message)));
}

export function notifyUnmet(unmet, req) {
  const reasonText = { no_slot: "no free slot", provider_unavailable: "provider unavailable", outside_hours: "outside opening hours", other: "other" };
  return notify("unmet.recorded", {
    req,
    clinicId: unmet.clinic?._id || unmet.clinicId,
    entityType: "UnmetRequest",
    entityId: unmet._id,
    build: () => ({
      title: "Unmet request recorded",
      body: `${unmet.service?.name || "A service"} at ${unmet.clinic?.name || "the clinic"} could not be booked (${reasonText[unmet.reason] || unmet.reason}).`,
      link: "/manager",
      severity: "info",
      email: {
        subject: `Unmet request: ${unmet.service?.name || "service"} at ${unmet.clinic?.name || "clinic"}`,
        paragraphs: [`${req?.user?.name || "The front desk"} recorded demand that could not be booked.`],
        details: [["Service", unmet.service?.name || "-"], ["Clinic", unmet.clinic?.name || "-"], ["Reason", reasonText[unmet.reason] || unmet.reason], ["Note", unmet.note || "-"]],
        action: { label: "Open operations", url: "/manager" },
      },
    }),
  });
}

export function notifyRemindersFailed({ clinicId, count }) {
  if (!count) return null;
  return track((async () => {
    const clinic = await Clinic.findById(clinicId, "name").lean();
    await notify("reminders.failed", {
      clinicId,
      entityType: "Clinic",
      entityId: clinicId,
      build: () => ({
        title: `${count} reminder${count === 1 ? "" : "s"} failed`,
        body: `${count} reminder${count === 1 ? "" : "s"} for ${clinic?.name || "your clinic"} could not be delivered. You can try again from the Reminders page.`,
        link: "/manager/reminders",
        severity: "error",
        email: {
          subject: `${count} reminder${count === 1 ? "" : "s"} failed at ${clinic?.name || "your clinic"}`,
          paragraphs: [`${count} reminder${count === 1 ? "" : "s"} could not be delivered.`, "Open the Reminders page to try again."],
          action: { label: "Open reminders", url: "/manager/reminders" },
        },
      }),
    });
  })().catch((err) => console.error("[notify] reminders.failed failed:", err.message)));
}

export function notifyLeaveChanged({ exception, provider, req, action }) {
  const clinicIds = exception.clinicId ? [exception.clinicId] : (provider.clinicIds || []);
  const kind = exception.type === "blocked" ? "Blocked time" : "Leave";
  const range = `${when(exception.startAt)} to ${when(exception.endAt)}`;
  return notify("roster.leave_changed", {
    req,
    clinicIds,
    providerId: provider._id,
    entityType: "RosterException",
    entityId: exception._id,
    build: (r) => ({
      title: `${kind} ${action === "removed" ? "removed" : "added"}`,
      body: `${kind} for ${provider.displayName}: ${range}${exception.reason ? ` (${exception.reason})` : ""}. Changed by ${req?.user?.name || "a manager"}.`,
      link: r.role === "Provider" ? "/provider/availability" : "/manager/rosters",
      severity: "info",
      email: {
        subject: `${kind} ${action === "removed" ? "removed" : "added"}: ${provider.displayName}`,
        paragraphs: [`${req?.user?.name || "A manager"} ${action === "removed" ? "removed" : "added"} ${kind.toLowerCase()} for ${provider.displayName}.`],
        details: [["From", when(exception.startAt)], ["To", when(exception.endAt)], ["Reason", exception.reason || "-"]],
        action: { label: r.role === "Provider" ? "Open my availability" : "Open rosters", url: r.role === "Provider" ? "/provider/availability" : "/manager/rosters" },
      },
    }),
  });
}

export function notifyPolicyUpdated({ clinic = null, req, changed = [] }) {
  const scope = clinic ? clinic.name : "all clinics (global policy)";
  return notify("policy.updated", {
    req,
    clinicIds: clinic ? [clinic._id] : null,
    entityType: "Policy",
    entityId: clinic ? clinic._id : "global",
    build: (r) => ({
      title: "Policy settings changed",
      body: `${req?.user?.name || "An administrator"} changed policy for ${scope}${changed.length ? `: ${changed.join(", ")}` : ""}.`,
      link: r.role === "Admin" ? "/admin/policies" : "/manager/clinic-setup",
      severity: "info",
      email: {
        subject: `LifeCare policy changed for ${scope}`,
        paragraphs: [`${req?.user?.name || "An administrator"} changed policy settings for ${scope}.`, changed.length ? `Changed: ${changed.join(", ")}.` : null].filter(Boolean),
        action: { label: "Review settings", url: r.role === "Admin" ? "/admin/policies" : "/manager/clinic-setup" },
      },
    }),
  });
}

// Clinic names for a list of ids (used by access-change emails).
export async function clinicNamesFor(ids = []) {
  if (!ids.length) return [];
  const rows = await Clinic.find({ _id: { $in: ids } }, "name").sort("name").lean();
  return rows.map((c) => c.name);
}
