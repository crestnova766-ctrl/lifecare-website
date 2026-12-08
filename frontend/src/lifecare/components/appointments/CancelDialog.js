import React, { useEffect, useState } from "react";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogActions from "@mui/material/DialogActions";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Alert from "@mui/material/Alert";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import api from "../../api/client";
import { fmtDate } from "../../utils/format";
import { apptErrorMessage, fieldErrors, hoursUntil, idOf, listOf, localHHMM } from "./apptUtils";
import { NotifyPatientCheckbox } from "./EmailPatient";

/**
 * Cancel an appointment with a reason code.
 * Props: open, appointment (DTO), onClose(), onCancelled(updatedDTO)
 */
export default function CancelDialog({ open, appointment, onClose, onCancelled }) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const [reasons, setReasons] = useState([]);
  const [policy, setPolicy] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [reasonCode, setReasonCode] = useState("");
  const [note, setNote] = useState("");
  const [notifyPatient, setNotifyPatient] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const clinicId = idOf(appointment?.clinic);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setReasonCode("");
    setNote("");
    setNotifyPatient(true);
    setError(null);
    setLoadError(null);
    api
      .get("/cancellation-reasons")
      .then((body) => {
        if (alive) setReasons(listOf(body).filter((r) => r.isActive !== false));
      })
      .catch((e) => alive && setLoadError(e));
    if (clinicId) {
      api
        .get("/policies/effective", { clinicId })
        .then((body) => alive && setPolicy(body?.data || null))
        .catch(() => alive && setPolicy(null));
    }
    return () => {
      alive = false;
    };
  }, [open, clinicId]);

  if (!appointment) return null;

  const windowHours = Number(policy?.lateCancelWindowHours ?? 24);
  const hoursLeft = hoursUntil(appointment.startAt);
  const isLate = hoursLeft < windowHours;
  const errs = fieldErrors(error);

  const submit = async () => {
    if (!reasonCode) {
      setError({ message: "Choose a cancellation reason.", fields: { reasonCode: "Required" } });
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const body = await api.post(`/appointments/${appointment._id}/cancel`, {
        reasonCode,
        ...(note.trim() ? { note: note.trim() } : {}),
        notifyPatient,
      });
      onCancelled && onCancelled(body?.data || body);
    } catch (e) {
      setError(e);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog slotProps={{ paper: { sx: { borderRadius: fullScreen ? 0 : "24px" } } }} open={open} onClose={submitting ? undefined : onClose} fullWidth maxWidth="sm" fullScreen={fullScreen}
      aria-labelledby="cancel-appt-title">
      <DialogTitle id="cancel-appt-title">Cancel appointment {appointment.refCode || ""}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            {appointment.patient?.refCode} {appointment.patient?.alias ? `(${appointment.patient.alias})` : ""} -{" "}
            {fmtDate(appointment.startAt)} {localHHMM(appointment.startAt)} with{" "}
            {appointment.provider?.displayName || "provider"} at {appointment.clinic?.name || "clinic"}
          </Typography>
          {isLate && (
            <Alert severity="warning">
              Inside the late-cancellation window ({windowHours} h) - this will be recorded as a late cancellation.
            </Alert>
          )}
          {loadError && <Alert severity="error">{apptErrorMessage(loadError, "Could not load cancellation reasons.")}</Alert>}
          {error && !errs.reasonCode && <Alert severity="error">{apptErrorMessage(error)}</Alert>}
          <TextField
            select
            required
            label="Cancellation reason"
            value={reasonCode}
            onChange={(e) => setReasonCode(e.target.value)}
            error={Boolean(errs.reasonCode)}
            helperText={errs.reasonCode || " "}
            fullWidth
          >
            {reasons.length === 0 && (
              <MenuItem value="" disabled>
                No reasons configured
              </MenuItem>
            )}
            {reasons.map((r) => (
              <MenuItem key={r._id || r.code} value={r.code}>
                {r.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Note (optional, administrative only)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            multiline
            minRows={2}
            fullWidth
            error={Boolean(errs.note)}
            helperText={errs.note || "No clinical information."}
            slotProps={{ htmlInput: { maxLength: 200 } }}
          />
          <NotifyPatientCheckbox checked={notifyPatient} onChange={setNotifyPatient} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submitting}>
          Keep appointment
        </Button>
        <Button variant="contained" color="error" onClick={submit} disabled={submitting}>
          {submitting ? "Cancelling..." : isLate ? "Record late cancellation" : "Cancel appointment"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
