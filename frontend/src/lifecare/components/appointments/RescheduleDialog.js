import React, { useCallback, useEffect, useRef, useState } from "react";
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
import SlotPicker from "./SlotPicker";
import {
  apptErrorMessage,
  idOf,
  isBeforeStart,
  listOf,
  localHHMM,
  localYMD,
  todayLocalYMD,
  tomorrowLocalYMD,
} from "./apptUtils";
import { NotifyPatientCheckbox } from "./EmailPatient";

/**
 * Move an appointment to a new free slot (optionally another provider).
 * Props: open, appointment (DTO), onClose(), onRescheduled(newDTO)
 */
export default function RescheduleDialog({ open, appointment, onClose, onRescheduled }) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const clinicId = idOf(appointment?.clinic);
  const serviceId = idOf(appointment?.service);
  const [date, setDate] = useState(tomorrowLocalYMD());
  const [providerId, setProviderId] = useState("");
  const [providers, setProviders] = useState([]);
  const [slots, setSlots] = useState([]);
  const [slotMessage, setSlotMessage] = useState("");
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selected, setSelected] = useState(null);
  const [reason, setReason] = useState("");
  const [notifyPatient, setNotifyPatient] = useState(true);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const slotReq = useRef(0); // ignore late responses from superseded slot queries
  const apptRef = useRef(appointment);
  apptRef.current = appointment;
  const apptId = appointment?._id;

  // Reset when opened (keyed on id so parent re-renders do not wipe the selection).
  useEffect(() => {
    const appt = apptRef.current;
    if (!open || !appt) return;
    const start = appt.startAt && isBeforeStart(appt) ? localYMD(appt.startAt) : tomorrowLocalYMD();
    setDate(start < todayLocalYMD() ? tomorrowLocalYMD() : start);
    setProviderId("");
    setSelected(null);
    setReason(appt.needsReassignment ? appt.reassignmentReason || "" : "");
    setNotifyPatient(true);
    setError(null);
  }, [open, apptId]);

  useEffect(() => {
    if (!open || !clinicId) return undefined;
    let alive = true;
    api
      .get("/providers", { clinicId, ...(serviceId ? { serviceId } : {}), active: true })
      .then((body) => alive && setProviders(listOf(body)))
      .catch(() => alive && setProviders([]));
    return () => {
      alive = false;
    };
  }, [open, clinicId, serviceId]);

  const loadSlots = useCallback(async () => {
    if (!clinicId || !serviceId || !date) return;
    const reqId = ++slotReq.current;
    setSlotsLoading(true);
    setSlotMessage("");
    try {
      const body = await api.get("/availability/slots", {
        clinicId,
        serviceId,
        date,
        ...(providerId ? { providerId } : {}),
      });
      if (reqId !== slotReq.current) return;
      setSlots(listOf(body));
      setSlotMessage(body?.meta?.message || "");
    } catch (e) {
      if (reqId !== slotReq.current) return;
      setSlots([]);
      setSlotMessage(apptErrorMessage(e, "Could not load free slots."));
    } finally {
      if (reqId === slotReq.current) setSlotsLoading(false);
    }
  }, [clinicId, serviceId, date, providerId]);

  useEffect(() => {
    if (!open) return;
    setSelected(null);
    loadSlots();
  }, [open, loadSlots]);

  if (!appointment) return null;

  const submit = async () => {
    if (!selected) return;
    setSubmitting(true);
    setError(null);
    try {
      const body = await api.post(`/appointments/${appointment._id}/reschedule`, {
        startAt: selected.startAt,
        providerId: idOf(selected.providerId),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
        notifyPatient,
      });
      onRescheduled && onRescheduled(body?.data || body);
    } catch (e) {
      setError(e);
      if (e?.code === "SLOT_TAKEN" || e?.status === 409) {
        setSelected(null);
        loadSlots();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog slotProps={{ paper: { sx: { borderRadius: fullScreen ? 0 : "24px" } } }} open={open} onClose={submitting ? undefined : onClose} fullWidth maxWidth="md" fullScreen={fullScreen}
      aria-labelledby="reschedule-title">
      <DialogTitle id="reschedule-title">Reschedule {appointment.refCode || "appointment"}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Currently {fmtDate(appointment.startAt)} {localHHMM(appointment.startAt)} with{" "}
            {appointment.provider?.displayName || "provider"} - {appointment.service?.name || "service"} (
            {appointment.service?.durationMin || "?"} min) at {appointment.clinic?.name || "clinic"}.
          </Typography>
          {appointment.needsReassignment && (
            <Alert severity="warning">
              Needs reassignment{appointment.reassignmentReason ? `: ${appointment.reassignmentReason}` : ""}.
            </Alert>
          )}
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField
              type="date"
              label="New date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: todayLocalYMD() } }}
              sx={{ minWidth: 180 }}
            />
            <TextField
              select
              label="Provider"
              value={providerId}
              onChange={(e) => setProviderId(e.target.value)}
              sx={{ minWidth: 220 }}
            >
              <MenuItem value="">Any provider</MenuItem>
              {providers.map((p) => (
                <MenuItem key={p._id} value={p._id}>
                  {p.displayName}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
          <SlotPicker
            slots={slots}
            loading={slotsLoading}
            selected={selected}
            onSelect={setSelected}
            emptyMessage={slotMessage || "No free slots on this date. Try another date or provider."}
            maxHeight={fullScreen ? undefined : 320}
          />
          {slotMessage && slots.length > 0 && (
            <Typography variant="caption" color="text.secondary">
              {slotMessage}
            </Typography>
          )}
          <TextField
            label="Reason for reschedule (optional)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            fullWidth
            helperText="Administrative only - no clinical information."
            slotProps={{ htmlInput: { maxLength: 200 } }}
          />
          <NotifyPatientCheckbox checked={notifyPatient} onChange={setNotifyPatient} />
          {error && <Alert severity="error">{apptErrorMessage(error)}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submitting}>
          Close
        </Button>
        <Button variant="contained" onClick={submit} disabled={!selected || submitting}>
          {submitting
            ? "Rescheduling..."
            : selected
            ? `Move to ${fmtDate(selected.startAt, { weekday: "short", day: "numeric", month: "short" })} ${localHHMM(selected.startAt)}`
            : "Pick a slot"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
