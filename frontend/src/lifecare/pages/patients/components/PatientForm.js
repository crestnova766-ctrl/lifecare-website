import React, { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import Button from "@mui/material/Button";
import Alert from "@mui/material/Alert";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import api from "../../../api/client";
import { CHANNEL_LABELS, apptErrorMessage, fieldErrors, idOf, listOf } from "../../../components/appointments/apptUtils";

export const FICTIONAL_NOTICE = "Fictional patient references only - never enter real patient or clinical information.";

const emptyForm = {
  refCode: "",
  alias: "",
  simEmail: "",
  simPhone: "",
  preferredChannel: "email_sim",
  reminderOptIn: true,
  homeClinicId: "",
};

function toForm(patient, defaultClinicId) {
  if (!patient) return { ...emptyForm, homeClinicId: defaultClinicId || "" };
  return {
    refCode: patient.refCode || "",
    alias: patient.alias || "",
    simEmail: patient.simEmail || "",
    simPhone: patient.simPhone || "",
    preferredChannel: patient.preferredChannel || "email_sim",
    reminderOptIn: patient.reminderOptIn !== false,
    homeClinicId: idOf(patient.homeClinicId || patient.homeClinic) || "",
  };
}

/** Load clinics visible to the current user (for the home clinic select). */
export function useClinicOptions() {
  const [clinics, setClinics] = useState([]);
  useEffect(() => {
    let alive = true;
    api
      .get("/clinics")
      .then((body) => alive && setClinics(listOf(body)))
      .catch(() => alive && setClinics([]));
    return () => {
      alive = false;
    };
  }, []);
  return clinics;
}

/**
 * Create / edit a fictional patient. Does the POST / PATCH itself.
 * Props: patient (null = create), onSaved(patient), onCancel(), submitLabel, defaultClinicId, clinics (optional)
 */
export default function PatientForm({ patient, onSaved, onCancel, submitLabel, defaultClinicId, clinics: clinicsProp }) {
  const loadedClinics = useClinicOptions();
  const clinics = clinicsProp && clinicsProp.length ? clinicsProp : loadedClinics;
  const [form, setForm] = useState(() => toForm(patient, defaultClinicId));
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const isEdit = Boolean(patient?._id);

  useEffect(() => {
    setForm(toForm(patient, defaultClinicId));
    setError(null);
  }, [patient, defaultClinicId]);

  const set = (key) => (e) => {
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [key]: v }));
  };

  const errs = fieldErrors(error);

  const submit = async (e) => {
    e.preventDefault();
    if (!form.alias.trim()) {
      setError({ message: "Alias is required.", fields: { alias: "Enter a made-up alias" } });
      return;
    }
    if (!isEdit && form.refCode.trim() && !/^PT-\d{4,6}$/.test(form.refCode.trim())) {
      setError({ message: "Check the reference code.", fields: { refCode: "Format PT-1234 (4-6 digits), or leave blank" } });
      return;
    }
    setSaving(true);
    setError(null);
    const payload = {
      alias: form.alias.trim(),
      // Empty strings are sent on purpose: the API maps them to null (clears the field on edit).
      simEmail: form.simEmail.trim(),
      simPhone: form.simPhone.trim(),
      preferredChannel: form.preferredChannel,
      reminderOptIn: Boolean(form.reminderOptIn),
      homeClinicId: form.homeClinicId || "",
    };
    if (!isEdit && form.refCode.trim()) payload.refCode = form.refCode.trim();
    try {
      const body = isEdit ? await api.patch(`/patients/${patient._id}`, payload) : await api.post("/patients", payload);
      onSaved && onSaved(body?.data || body);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box component="form" onSubmit={submit} noValidate>
      <Stack spacing={2}>
        <Alert severity="info">{FICTIONAL_NOTICE}</Alert>
        {error && (!Object.keys(errs).length || error.status) && (
          <Alert severity="error">{apptErrorMessage(error, "Could not save the patient.")}</Alert>
        )}
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <TextField
            label="Reference code"
            value={form.refCode}
            onChange={set("refCode")}
            disabled={isEdit}
            placeholder="Auto (PT-xxxx)"
            helperText={errs.refCode || (isEdit ? "Reference codes cannot be changed" : "Leave blank to auto-generate")}
            error={Boolean(errs.refCode)}
            sx={{ flex: 1 }}
          />
          <TextField
            label="Alias"
            required
            value={form.alias}
            onChange={set("alias")}
            helperText={errs.alias || "A made-up alias, e.g. Blue Heron"}
            error={Boolean(errs.alias)}
            slotProps={{ htmlInput: { maxLength: 80 } }}
            sx={{ flex: 2 }}
          />
        </Stack>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <TextField
            label="Simulated email"
            type="email"
            value={form.simEmail}
            onChange={set("simEmail")}
            placeholder="heron@example.test"
            helperText={errs.simEmail || "Simulation only - nothing is sent"}
            error={Boolean(errs.simEmail)}
            sx={{ flex: 1 }}
          />
          <TextField
            label="Simulated phone"
            value={form.simPhone}
            onChange={set("simPhone")}
            placeholder="+00 0000 0000"
            helperText={errs.simPhone || "Simulation only"}
            error={Boolean(errs.simPhone)}
            sx={{ flex: 1 }}
          />
        </Stack>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <TextField
            select
            label="Preferred reminder channel"
            value={form.preferredChannel}
            onChange={set("preferredChannel")}
            helperText={errs.preferredChannel || " "}
            error={Boolean(errs.preferredChannel)}
            sx={{ flex: 1 }}
          >
            {Object.entries(CHANNEL_LABELS).map(([value, label]) => (
              <MenuItem key={value} value={value}>
                {label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Home clinic"
            value={form.homeClinicId}
            onChange={set("homeClinicId")}
            helperText={errs.homeClinicId || " "}
            error={Boolean(errs.homeClinicId)}
            sx={{ flex: 1 }}
          >
            <MenuItem value="">None</MenuItem>
            {clinics.map((c) => (
              <MenuItem key={c._id || c.id} value={c._id || c.id}>
                {c.name}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
        <FormControlLabel
          control={<Switch checked={Boolean(form.reminderOptIn)} onChange={set("reminderOptIn")} />}
          label="Opted in to (simulated) appointment reminders"
        />
        <Stack direction="row" spacing={1} justifyContent="flex-end">
          {onCancel && (
            <Button onClick={onCancel} disabled={saving}>
              Cancel
            </Button>
          )}
          <Button type="submit" variant="contained" disabled={saving}>
            {saving ? "Saving..." : submitLabel || (isEdit ? "Save changes" : "Register patient")}
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}

/** Dialog wrapper. Props: open, patient (null = create), onClose(), onSaved(patient), defaultClinicId */
export function PatientFormDialog({ open, patient, onClose, onSaved, defaultClinicId }) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
  return (
    <Dialog slotProps={{ paper: { sx: { borderRadius: fullScreen ? 0 : "24px" } } }} open={open} onClose={onClose} fullWidth maxWidth="sm" fullScreen={fullScreen} aria-labelledby="patient-form-title">
      <DialogTitle id="patient-form-title">
        {patient?._id ? `Edit patient ${patient.refCode || ""}` : "New fictional patient"}
      </DialogTitle>
      <DialogContent dividers>
        {open && <PatientForm patient={patient} onSaved={onSaved} onCancel={onClose} defaultClinicId={defaultClinicId} />}
      </DialogContent>
    </Dialog>
  );
}
