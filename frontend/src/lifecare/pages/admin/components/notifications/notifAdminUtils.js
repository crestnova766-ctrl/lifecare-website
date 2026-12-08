// Labels and colours for the admin notification screens.

export const ROLES = ["Admin", "ClinicManager", "Receptionist", "Provider"];

// Email log statuses (CONTRACT.md addendum A).
export const EMAIL_STATUS = {
  queued: { label: "Queued", color: "info", help: "Waiting to be handed to the mail server." },
  sent: { label: "Sent", color: "success", help: "Accepted by the mail server." },
  failed: { label: "Failed", color: "error", help: "Delivery failed. You can retry it." },
  logged: { label: "Saved, not sent", color: "default", help: "Practice mode: saved here, not emailed." },
  simulated: { label: "Not sent", color: "secondary", help: "Message to a patient: saved here, not sent." },
  skipped: { label: "Skipped", color: "warning", help: "Not sent: test address or no address." },
};
export const EMAIL_STATUS_KEYS = Object.keys(EMAIL_STATUS);

export const statusMeta = (s) => EMAIL_STATUS[s] || { label: s || "Unknown", color: "default", help: "" };

export const AUDIENCE_LABELS = { staff: "Staff", patient: "Patient" };

export const TRANSPORT_LABELS = {
  outbox: "Practice mode (saved here, nothing is sent)",
  smtp: "Real email (through a mail server)",
  brevo: "Real email (Brevo email service)",
  gmail: "Real email (Gmail account)",
};

// Example .env block shown on the delivery tab. Values are placeholders, never real secrets.
export const ENV_EXAMPLE = [
  "# Option A - a Gmail account through the Gmail API (free, no domain needed, works on Render's free plan)",
  "EMAIL_TRANSPORT=gmail",
  "GMAIL_CLIENT_ID=your-client-id.apps.googleusercontent.com",
  "GMAIL_CLIENT_SECRET=your-client-secret",
  "GMAIL_REFRESH_TOKEN=your-refresh-token",
  'EMAIL_FROM="LifeCare <you@gmail.com>"',
  "",
  "# Option B - Brevo email service (works on Render's free plan)",
  "EMAIL_TRANSPORT=brevo",
  "BREVO_API_KEY=your-brevo-api-key",
  'EMAIL_FROM="LifeCare <you@example.com>"',
  "",
  "# Option C - a mail server (SMTP); blocked on Render's free plan",
  "EMAIL_TRANSPORT=smtp",
  "SMTP_HOST=smtp.gmail.com",
  "SMTP_PORT=587",
  "SMTP_SECURE=false",
  "SMTP_USER=you@example.com",
  "SMTP_PASS=your-app-password",
  'EMAIL_FROM="LifeCare <you@example.com>"',
  "# Optional: send every staff email to one inbox (useful with test accounts)",
  "EMAIL_REDIRECT_TO=you@example.com",
].join("\n");

export function groupEvents(events) {
  const groups = [];
  const byName = new Map();
  (events || []).forEach((ev) => {
    const name = ev.group || "Other";
    if (!byName.has(name)) {
      const g = { name, events: [] };
      byName.set(name, g);
      groups.push(g);
    }
    byName.get(name).events.push(ev);
  });
  return groups;
}

export function fmtWhen(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}
