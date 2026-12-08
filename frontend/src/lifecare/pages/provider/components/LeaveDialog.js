// "Add leave / block time" dialog for providers. Posts to /rosters/exceptions and hands the
// response (including conflicts) back to the page.
import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import api from "../../../api/client";
import { ErrorAlert } from "../../../components";
import { addDays, ymd } from "../../reception/components/f2utils";

function emptyForm() {
  const tomorrow = addDays(ymd(), 1);
  return {
    clinicId: "",
    type: "leave",
    allDay: true,
    startDate: tomorrow,
    endDate: tomorrow,
    startTime: `${tomorrow}T09:00`,
    endTime: `${tomorrow}T12:00`,
    reason: "",
  };
}

export default function LeaveDialog({ open, onClose, onSaved, providerId, clinics }) {
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [apiError, setApiError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(emptyForm());
      setErrors({});
      setApiError(null);
    }
  }, [open]);

  const set = (field) => (e) => {
    const value = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [field]: value }));
  };

  const validate = () => {
    const next = {};
    if (form.allDay) {
      if (!form.startDate) next.startAt = "Choose the first day";
      if (!form.endDate) next.endAt = "Choose the last day";
      if (form.startDate && form.endDate && form.endDate < form.startDate) next.endAt = "Last day must be on or after the first day";
    } else {
      const s = new Date(form.startTime);
      const e = new Date(form.endTime);
      if (Number.isNaN(s.getTime())) next.startAt = "Choose a start date and time";
      if (Number.isNaN(e.getTime())) next.endAt = "Choose an end date and time";
      if (!next.startAt && !next.endAt && e <= s) next.endAt = "End must be after start";
    }
    if (form.reason.length > 200) next.reason = "Keep the reason under 200 characters";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async () => {
    if (!validate()) return;
    setBusy(true);
    setApiError(null);
    const body = {
      providerId,
      clinicId: form.clinicId || null,
      type: form.type,
      startAt: form.allDay ? form.startDate : new Date(form.startTime).toISOString(),
      endAt: form.allDay ? form.endDate : new Date(form.endTime).toISOString(),
      reason: form.reason.trim() || undefined,
    };
    try {
      const res = await api.post("/rosters/exceptions", body);
      onSaved(res);
    } catch (err) {
      setApiError(err);
      if (err?.fields) setErrors((prev) => ({ ...prev, ...err.fields }));
    } finally {
      setBusy(false);
    }
  };

  const fieldError = (k) => (typeof errors[k] === "string" ? errors[k] : errors[k]?.message || "");

  return (
    <Dialog slotProps={{ paper: { sx: { borderRadius: "24px" } } }} open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm" aria-labelledby="leave-dialog-title">
      <DialogTitle id="leave-dialog-title">Add leave / block time</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Alert severity="warning" variant="outlined">
            Booked appointments in this period are flagged for reception to rebook. Nothing is cancelled automatically.
          </Alert>
          {apiError && <ErrorAlert error={apiError} />}
          <TextField select label="Type" value={form.type} onChange={set("type")} fullWidth>
            <MenuItem value="leave">Leave</MenuItem>
            <MenuItem value="blocked">Blocked time</MenuItem>
          </TextField>
          <TextField
            select
            label="Clinic"
            value={form.clinicId}
            onChange={set("clinicId")}
            fullWidth
            helperText="Leave as All clinics unless the block only applies to one clinic"
            slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
            error={!!fieldError("clinicId")}
          >
            <MenuItem value="">All clinics</MenuItem>
            {(clinics || []).map((c) => (
              <MenuItem key={c._id} value={c._id}>
                {c.name || c.code}
              </MenuItem>
            ))}
          </TextField>
          <FormControlLabel control={<Switch checked={form.allDay} onChange={set("allDay")} />} label="Whole days" />
          {form.allDay ? (
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField
                label="First day"
                type="date"
                value={form.startDate}
                onChange={set("startDate")}
                fullWidth
                slotProps={{ inputLabel: { shrink: true } }}
                error={!!fieldError("startAt")}
                helperText={fieldError("startAt")}
              />
              <TextField
                label="Last day"
                type="date"
                value={form.endDate}
                onChange={set("endDate")}
                fullWidth
                slotProps={{ inputLabel: { shrink: true } }}
                error={!!fieldError("endAt")}
                helperText={fieldError("endAt")}
              />
            </Stack>
          ) : (
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField
                label="Start"
                type="datetime-local"
                value={form.startTime}
                onChange={set("startTime")}
                fullWidth
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 300 } }}
                error={!!fieldError("startAt")}
                helperText={fieldError("startAt")}
              />
              <TextField
                label="End"
                type="datetime-local"
                value={form.endTime}
                onChange={set("endTime")}
                fullWidth
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 300 } }}
                error={!!fieldError("endAt")}
                helperText={fieldError("endAt")}
              />
            </Stack>
          )}
          <TextField
            label="Reason (optional)"
            value={form.reason}
            onChange={set("reason")}
            fullWidth
            multiline
            minRows={2}
            slotProps={{ htmlInput: { maxLength: 200 } }}
            error={!!fieldError("reason")}
            helperText={fieldError("reason") || "Administrative note only, for example annual leave or training"}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={submit} disabled={busy}>
          {busy ? "Saving..." : "Save"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
