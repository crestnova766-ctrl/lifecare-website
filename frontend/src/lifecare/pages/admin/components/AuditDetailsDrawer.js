import React from "react";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import CloseIcon from "@mui/icons-material/Close";
import { fmtDateTime } from "../../../utils/format";
import { roleLabel } from "./formUtils";

export const OUTCOME_COLORS = { success: "success", denied: "error", failure: "warning" };

export function OutcomeChip({ outcome }) {
  const o = outcome || "success";
  const text = { success: "Done", denied: "Blocked", failure: "Failed" }[o] || o.charAt(0).toUpperCase() + o.slice(1);
  return <Chip size="small" label={text} color={OUTCOME_COLORS[o] || "default"} variant={o === "success" ? "outlined" : "filled"} />;
}

// Plain-English names for audit action codes. Unknown codes are tidied up ("roster.update" -> "Roster: update").
export const AUDIT_ACTION_LABELS = {
  "access.denied": "Tried to open something not allowed",
  "analytics.export": "Downloaded analytics",
  "appointment.cancel": "Cancelled an appointment",
  "appointment.check_in": "Checked in a patient",
  "appointment.clear_reassignment": "Cleared a 'needs new time' flag",
  "appointment.create": "Booked an appointment",
  "appointment.flag_reassignment": "Marked an appointment as needing a new time",
  "appointment.no_show": "Recorded a no-show",
  "appointment.reschedule": "Moved an appointment",
  "appointment.seen": "Marked a patient as seen",
  "appointment.attend": "Marked an appointment as attended",
  "auth.login": "Signed in",
  "auth.login_failed": "Sign-in failed",
  "auth.logout": "Signed out",
  "auth.password_reset": "Reset own password",
  "auth.password_reset_requested": "Asked for a password reset link",
  "cancellation_reason.create": "Added a cancellation reason",
  "cancellation_reason.update": "Changed a cancellation reason",
  "clinic.create": "Added a clinic",
  "clinic.update": "Changed a clinic",
  "customer.login": "Patient signed in (portal)",
  "customer.profile.create": "Patient finished portal sign-up",
  "customer.profile.update": "Patient changed portal details",
  "customer.signup": "Patient created a portal account",
  "customer.verify_email": "Patient confirmed their email",
  "customer.verify_email.resend": "Patient asked for a new email code",
  "email.retry": "Tried sending an email again",
  "email.test": "Sent a test email",
  "notification.preferences_update": "Changed notification choices",
  "notification.routing_reset": "Reset who gets notifications",
  "notification.routing_update": "Changed who gets notifications",
  "patient.create": "Registered a patient",
  "patient.update": "Changed a patient",
  "policy.update": "Changed clinic rules",
  "provider.create": "Added a provider",
  "provider.update": "Changed a provider",
  "reminder.retry": "Tried a reminder again",
  "reminder.run": "Sent due reminders",
  "roster.create": "Added working hours",
  "roster.delete": "Removed working hours",
  "roster.update": "Changed working hours",
  "roster_exception.create": "Added leave or blocked time",
  "roster_exception.delete": "Removed leave or blocked time",
  "scenario.create": "Saved a what-if scenario",
  "service.create": "Added a service",
  "service.update": "Changed a service",
  "unmet.create": "Noted a patient who could not be booked",
  "user.activate": "Reactivated a staff account",
  "user.create": "Created a staff account",
  "user.deactivate": "Deactivated a staff account",
  "user.password_change": "Changed own password",
  "user.password_reset_by_admin": "Reset someone's password",
  "user.profile_update": "Changed own profile",
  "user.update": "Changed a staff account",
};

export function auditActionLabel(code) {
  if (!code) return "-";
  if (AUDIT_ACTION_LABELS[code]) return AUDIT_ACTION_LABELS[code];
  const [area, ...rest] = String(code).split(".");
  const tidy = (t) => t.replace(/_/g, " ");
  const head = tidy(area).replace(/^./, (c) => c.toUpperCase());
  return rest.length ? `${head}: ${tidy(rest.join(" "))}` : head;
}

// Plain names for the kind of record an audit row is about.
export const AUDIT_RECORD_LABELS = {
  AnalyticsExport: "Analytics download", Appointment: "Appointment", AuditEvent: "Audit entry", CancellationReason: "Cancellation reason",
  Clinic: "Clinic", CustomerAccount: "Patient portal account", EmailMessage: "Email", NotificationRule: "Notification setting",
  Patient: "Patient", Policy: "Clinic rules", Provider: "Provider", Reminder: "Reminder", RosterException: "Leave or blocked time",
  RosterTemplate: "Working hours", Scenario: "What-if scenario", Service: "Service", UnmetRequest: "Could not book", User: "Staff account",
};
export const auditRecordLabel = (type) => (type ? AUDIT_RECORD_LABELS[type] || type : "-");

export const actorName = (row) => row.actor?.name || row.actorName || row.actorEmail || row.actor?.email || (row.actorUserId ? "Unknown user" : "System / anonymous");

function Field({ label, children }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "120px 1fr", gap: 1, py: 0.5 }}>
      <Typography component="dt" variant="body2" color="text.secondary">{label}</Typography>
      <Typography component="dd" variant="body2" sx={{ m: 0, wordBreak: "break-word" }}>{children ?? "-"}</Typography>
    </Box>
  );
}

// Side panel with the full audit row and its JSON details.
export default function AuditDetailsDrawer({ row, clinicName, onClose }) {
  const json = row?.details !== undefined && row?.details !== null ? JSON.stringify(row.details, null, 2) : null;
  return (
    <Drawer anchor="right" open={Boolean(row)} onClose={onClose}
      // The theme styles Drawer paper as the green nav; reset it for this content panel.
      slotProps={{ paper: { sx: { width: { xs: "100%", sm: 480 }, maxWidth: "100%", bgcolor: "background.paper", backgroundImage: "none", color: "text.primary", borderTopLeftRadius: { sm: 24 }, borderBottomLeftRadius: { sm: 24 } } } }}>
      {row && (
        <Box sx={{ p: 2 }} role="region" aria-label="Audit event details">
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, mb: 1 }}>
            <Box>
              <Typography variant="h6" component="h2" sx={{ wordBreak: "break-word" }}>{auditActionLabel(row.action)}</Typography>
              <Typography variant="caption" color="text.secondary" sx={{ fontFamily: "monospace" }}>{row.action}</Typography>
            </Box>
            <IconButton aria-label="Close details" onClick={onClose}><CloseIcon /></IconButton>
          </Box>
          <OutcomeChip outcome={row.outcome} />
          <Divider sx={{ my: 2 }} />
          <Box component="dl" sx={{ m: 0 }}>
            <Field label="Time">{fmtDateTime(row.occurredAt || row.createdAt)}</Field>
            <Field label="Who">{actorName(row)}</Field>
            {row.actorEmail && row.actorEmail !== actorName(row) && <Field label="Email">{row.actorEmail}</Field>}
            <Field label="Role">{row.actorRole ? roleLabel(row.actorRole) : "-"}</Field>
            <Field label="Record">{[auditRecordLabel(row.entityType), row.entityId].filter((v) => v && v !== "-").join(" ") || "-"}</Field>
            <Field label="Clinic">{clinicName || "-"}</Field>
            <Field label="IP address">{row.ip || "-"}</Field>
            <Field label="Event ID">{row._id}</Field>
          </Box>
          <Divider sx={{ my: 2 }} />
          <Typography variant="subtitle2" sx={{ mb: 1 }}>Details</Typography>
          {json ? (
            <Box component="pre" tabIndex={0} aria-label="Details JSON"
              sx={{ m: 0, p: 1.75, bgcolor: "#F4F5F7", borderRadius: "14px", fontSize: 12, fontFamily: "monospace", overflowX: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
              {json}
            </Box>
          ) : (
            <Typography variant="body2" color="text.secondary">No additional details were recorded.</Typography>
          )}
        </Box>
      )}
    </Drawer>
  );
}
