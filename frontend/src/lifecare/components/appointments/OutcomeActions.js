import React, { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Snackbar from "@mui/material/Snackbar";
import Alert from "@mui/material/Alert";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogActions from "@mui/material/DialogActions";
import TextField from "@mui/material/TextField";
import HowToRegIcon from "@mui/icons-material/HowToReg";
import VisibilityIcon from "@mui/icons-material/Visibility";
import TaskAltIcon from "@mui/icons-material/TaskAlt";
import PersonOffIcon from "@mui/icons-material/PersonOff";
import EventRepeatIcon from "@mui/icons-material/EventRepeat";
import EventBusyIcon from "@mui/icons-material/EventBusy";
import api from "../../api/client";
import { emailPatient, emailResultMessage } from "./EmailPatient";
import CancelDialog from "./CancelDialog";
import RescheduleDialog from "./RescheduleDialog";
import { apptErrorMessage, isBeforeStart, localHHMM } from "./apptUtils";

const OVERRIDE_TEXT = "Marking attended before the scheduled start needs a documented reason.";

function ReasonDialog({ open, title, text, label, required, confirmText, confirmColor, busy, error, onConfirm, onClose }) {
  const [reason, setReason] = useState("");
  const trimmed = reason.trim();
  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      fullWidth
      maxWidth="xs"
      slotProps={{ paper: { sx: { borderRadius: "24px" } }, transition: { onExited: () => setReason("") } }}
      aria-labelledby="outcome-reason-title"
    >
      <DialogTitle id="outcome-reason-title">{title}</DialogTitle>
      <DialogContent>
        {text && <DialogContentText sx={{ mb: 2 }}>{text}</DialogContentText>}
        <TextField
          autoFocus
          fullWidth
          multiline
          minRows={2}
          label={label}
          required={required}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          helperText="Administrative only - no clinical information."
          slotProps={{ htmlInput: { maxLength: 200 } }}
        />
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Back
        </Button>
        <Button
          variant="contained"
          color={confirmColor || "primary"}
          disabled={busy || (required && !trimmed)}
          onClick={() => onConfirm(trimmed)}
        >
          {busy ? "Saving..." : confirmText}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * Front-desk outcome buttons for one appointment.
 * <OutcomeActions appointment={dto} onChanged={(updatedDto) => ...} size="small" />
 * booked: Check in, Attended (override reason before start), No-show (after start), Reschedule, Cancel.
 * checked_in: Mark seen (if not yet seen), Attended. Other statuses: nothing.
 * Optional: hide={["reschedule","cancel",...]} to drop buttons.
 */
export default function OutcomeActions({ appointment, onChanged, size = "small", hide = [] }) {
  const [busy, setBusy] = useState("");
  const [toast, setToast] = useState(null); // {severity, message}
  const [dialog, setDialog] = useState(""); // attend | noshow | cancel | reschedule
  const [dialogError, setDialogError] = useState("");

  const snackbar = (
    <Snackbar
      key={toast?.id || "toast"}
      open={Boolean(toast)}
      autoHideDuration={toast?.emailId ? 10000 : toast?.severity === "error" ? 8000 : 4000}
      onClose={(_, why) => why !== "clickaway" && setToast(null)}
      anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
    >
      {toast ? (
        <Alert severity={toast.severity} variant="filled" onClose={() => setToast(null)} sx={{ width: "100%" }}
          action={toast.emailId ? (
            <Button color="inherit" size="small" onClick={async () => {
              try {
                setToast({ id: Date.now(), severity: "success", message: emailResultMessage(await emailPatient(toast.emailId)) });
              } catch (e) {
                setToast({ id: Date.now(), severity: e?.code === "NO_PORTAL_EMAIL" ? "info" : "error", message: e?.message || "Could not send the email." });
              }
            }}>Send thank-you email</Button>
          ) : undefined}>
          {toast.message}
        </Alert>
      ) : (
        <span />
      )}
    </Snackbar>
  );

  const stop = (e) => e.stopPropagation();
  if (!appointment || !appointment._id) return <span onClick={stop}>{snackbar}</span>;
  const status = appointment.status;
  // Keep the snackbar mounted after the status moves on (e.g. attended), so the success toast stays visible.
  if (status !== "booked" && status !== "checked_in") return <span onClick={stop}>{snackbar}</span>;

  const beforeStart = isBeforeStart(appointment);
  const id = appointment._id;
  const show = (key) => !hide.includes(key);

  const done = (updated, message, opts = {}) => {
    setToast({ id: Date.now(), severity: "success", message, emailId: opts.emailId });
    setDialog("");
    setDialogError("");
    onChanged && onChanged(updated);
  };

  const run = async (key, path, body, successMessage) => {
    setBusy(key);
    setDialogError("");
    try {
      const res = await api.post(`/appointments/${id}/${path}`, body || {});
      done(res?.data || res, successMessage, key === "attend" ? { emailId: id } : {});
    } catch (e) {
      if (e?.code === "OVERRIDE_REQUIRED") {
        setDialog("attend");
        setDialogError(e.fields?.overrideReason || e.message || OVERRIDE_TEXT);
      } else if (dialog) {
        setDialogError(apptErrorMessage(e));
      } else {
        setToast({ id: Date.now(), severity: "error", message: apptErrorMessage(e) });
      }
    } finally {
      setBusy("");
    }
  };

  const ref = appointment.refCode || "Appointment";
  const onAttend = () => {
    if (beforeStart) {
      setDialogError("");
      setDialog("attend");
    } else {
      run("attend", "attend", {}, `${ref} marked attended`);
    }
  };

  const btnSx = { whiteSpace: "nowrap", borderRadius: 999, textTransform: "none", px: 1.75, boxShadow: "none" };

  return (
    <Box
      sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {status === "booked" && show("checkin") && (
        <Button
          size={size}
          variant="contained"
          startIcon={<HowToRegIcon />}
          disabled={Boolean(busy)}
          onClick={() => run("checkin", "check-in", {}, `${ref} checked in`)}
          sx={btnSx}
        >
          {busy === "checkin" ? "Checking in..." : "Check in"}
        </Button>
      )}
      {status === "checked_in" && !appointment.seenAt && show("seen") && (
        <Button
          size={size}
          variant="contained"
          startIcon={<VisibilityIcon />}
          disabled={Boolean(busy)}
          onClick={() => run("seen", "seen", {}, `${ref} marked as seen`)}
          sx={btnSx}
        >
          {busy === "seen" ? "Saving..." : "Mark seen"}
        </Button>
      )}
      {show("attend") && (
        <Button
          size={size}
          variant="outlined"
          color="success"
          startIcon={<TaskAltIcon />}
          disabled={Boolean(busy)}
          onClick={onAttend}
          sx={btnSx}
        >
          {busy === "attend" ? "Saving..." : "Attended"}
        </Button>
      )}
      {status === "booked" && show("noshow") && (
        <Tooltip
          title={
            beforeStart
              ? `No-show can only be recorded after the scheduled start (${localHHMM(appointment.startAt)}).`
              : "Record that the patient did not attend"
          }
        >
          <span>
            <Button
              size={size}
              variant="outlined"
              color="warning"
              startIcon={<PersonOffIcon />}
              disabled={Boolean(busy) || beforeStart}
              onClick={() => {
                setDialogError("");
                setDialog("noshow");
              }}
              sx={btnSx}
            >
              No-show
            </Button>
          </span>
        </Tooltip>
      )}
      {status === "booked" && show("reschedule") && (
        <Button
          size={size}
          variant="outlined"
          startIcon={<EventRepeatIcon />}
          disabled={Boolean(busy)}
          onClick={() => setDialog("reschedule")}
          sx={btnSx}
        >
          Reschedule
        </Button>
      )}
      {status === "booked" && show("cancel") && (
        <Button
          size={size}
          variant="outlined"
          color="error"
          startIcon={<EventBusyIcon />}
          disabled={Boolean(busy)}
          onClick={() => setDialog("cancel")}
          sx={btnSx}
        >
          Cancel
        </Button>
      )}

      <ReasonDialog
        open={dialog === "attend"}
        title="Mark attended before start"
        text={`${OVERRIDE_TEXT} Scheduled start: ${localHHMM(appointment.startAt)}.`}
        label="Override reason"
        required
        confirmText="Mark attended"
        busy={busy === "attend"}
        error={dialogError}
        onClose={() => setDialog("")}
        onConfirm={(reason) => run("attend", "attend", { overrideReason: reason }, `${ref} marked attended (override recorded)`)}
      />
      <ReasonDialog
        open={dialog === "noshow"}
        title={`Record no-show for ${ref}`}
        text="The patient did not arrive. This is recorded in the status history and audit log."
        label="Note (optional)"
        confirmText="Record no-show"
        confirmColor="warning"
        busy={busy === "noshow"}
        error={dialogError}
        onClose={() => setDialog("")}
        onConfirm={(reason) => run("noshow", "no-show", reason ? { reason } : {}, `${ref} recorded as no-show`)}
      />
      <CancelDialog
        open={dialog === "cancel"}
        appointment={appointment}
        onClose={() => setDialog("")}
        onCancelled={(updated) =>
          done(updated, `${ref} ${updated?.status === "late_cancelled" ? "late-cancelled" : "cancelled"}`)
        }
      />
      <RescheduleDialog
        open={dialog === "reschedule"}
        appointment={appointment}
        onClose={() => setDialog("")}
        onRescheduled={(updated) => done(updated, `Rescheduled - new appointment ${updated?.refCode || ""}`.trim())}
      />
      {snackbar}
    </Box>
  );
}
