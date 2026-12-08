// Staff choose whether the patient is emailed. Only patients who use the patient portal (verified email) can be
// emailed; for others the API answers NO_PORTAL_EMAIL and we say so.
import React, { useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import Snackbar from "@mui/material/Snackbar";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import MailOutlineRoundedIcon from "@mui/icons-material/MailOutlineRounded";
import api from "../../api/client";

export const EMAILABLE_STATUSES = ["booked", "checked_in", "attended", "cancelled", "late_cancelled"];

export function emailResultMessage(data) {
  if (!data) return "Email sent.";
  const what = { booked: "Confirmation", rescheduled: "New-time email", attended: "Thank-you email", cancelled: "Cancellation email" }[data.kind] || "Email";
  return data.status === "logged" ? `${what} saved in the Email log (email sending is not set up).` : `${what} sent to ${data.sentTo}.`;
}

export async function emailPatient(appointmentId) {
  const res = await api.post(`/appointments/${appointmentId}/email-patient`, {});
  return res?.data || res;
}

// Checkbox for the reschedule / cancel dialogs.
export function NotifyPatientCheckbox({ checked, onChange, label = "Email the patient about this change" }) {
  return (
    <div>
      <FormControlLabel control={<Checkbox checked={checked} onChange={(e) => onChange(e.target.checked)} />} label={label} />
      <Typography variant="caption" color="text.secondary" component="p" sx={{ ml: 4, mt: -0.5 }}>
        Only patients who use the patient portal get emails.
      </Typography>
    </div>
  );
}

// "Email patient" button (or icon) that sends the email matching the appointment's current status.
export default function EmailPatientButton({ appointment, icon = false, size = "small" }) {
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  if (!appointment?._id || !EMAILABLE_STATUSES.includes(appointment.status)) return null;

  const send = async (e) => {
    e?.stopPropagation?.();
    setBusy(true);
    try {
      setToast({ severity: "success", message: emailResultMessage(await emailPatient(appointment._id)) });
    } catch (err) {
      setToast({ severity: err?.code === "NO_PORTAL_EMAIL" ? "info" : "error", message: err?.message || "Could not send the email." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {icon ? (
        <Tooltip title="Email the patient">
          <span>
            <IconButton size={size} onClick={send} disabled={busy} aria-label="Email the patient">
              <MailOutlineRoundedIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      ) : (
        <Button size={size} variant="outlined" color="inherit" startIcon={<MailOutlineRoundedIcon />} onClick={send} disabled={busy} sx={{ borderRadius: 999 }}>
          {busy ? "Sending..." : "Email patient"}
        </Button>
      )}
      <Snackbar open={Boolean(toast)} autoHideDuration={6000} onClose={() => setToast(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {toast ? <Alert severity={toast.severity} variant="filled" onClose={() => setToast(null)}>{toast.message}</Alert> : <span />}
      </Snackbar>
    </>
  );
}
