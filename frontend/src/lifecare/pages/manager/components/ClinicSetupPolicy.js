// Clinic policy overrides -> PUT /policies/clinic/:clinicId. Empty field = inherit the global default.
import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import InputAdornment from "@mui/material/InputAdornment";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import api from "../../../api/client";
import { ErrorAlert } from "../../../components";
import { fieldErr, fieldErrPrefix, showTopError } from "./OpsShared";

const CHANNEL_LABEL = { email_sim: "Email", sms_sim: "SMS" };

const FIELDS = [
  {
    key: "lateCancelWindowHours",
    label: "Late cancellation (hours before)",
    unit: "hours",
    min: 0,
    max: 168,
    help: "A cancellation made less than this many hours before the appointment counts as late. A bigger number means more cancellations count as late.",
  },
  {
    key: "bookingHorizonDays",
    label: "Book up to (days ahead)",
    unit: "days",
    min: 1,
    max: 365,
    help: "How far ahead patients can be booked. A bigger number opens more future slots, and patients tend to book further ahead.",
  },
  {
    key: "noShowGraceMinutes",
    label: "Not-arrived alert (minutes)",
    unit: "min",
    min: 0,
    max: 240,
    help: "How many minutes after the start time a patient who has not arrived is flagged as a possible no-show.",
  },
];

const fmtOffsets = (arr) => (Array.isArray(arr) && arr.length ? arr.join(", ") : "");

function formFromOverrides(o) {
  return {
    lateCancelWindowHours: o?.lateCancelWindowHours ?? "",
    bookingHorizonDays: o?.bookingHorizonDays ?? "",
    noShowGraceMinutes: o?.noShowGraceMinutes ?? "",
    reminderOffsetsHours: fmtOffsets(o?.reminderOffsetsHours),
    defaultReminderChannel: o?.defaultReminderChannel ?? "",
  };
}

function parseOffsets(text) {
  const parts = String(text)
    .split(/[,\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const nums = parts.map(Number);
  if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > 168)) return { error: "Whole hours between 1 and 168" };
  if (nums.length > 3) return { error: "At most 3 reminders" };
  if (new Set(nums).size !== nums.length) return { error: "Use each number only once" };
  return { value: nums.sort((a, b) => b - a) };
}

export default function ClinicSetupPolicy({ clinicId, clinicName, policies, onSaved }) {
  const global = policies?.global || {};
  const entry = useMemo(
    () => (policies?.clinics || []).find((c) => String(c.clinicId?._id || c.clinicId) === String(clinicId)) || null,
    [policies, clinicId]
  );
  const overrides = useMemo(() => entry?.overrides || {}, [entry]);
  const initial = useMemo(() => formFromOverrides(overrides), [overrides]);
  const [form, setForm] = useState(initial);
  const [local, setLocal] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setForm(initial);
    setLocal({});
    setError(null);
  }, [initial]);

  const set = (k, v) => {
    setSaved(false);
    setForm((f) => ({ ...f, [k]: v }));
  };
  const err = (k) => local[k] || fieldErr(error, k) || (k === "reminderOffsetsHours" ? fieldErrPrefix(error, k) : "");
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const overrideCount = Object.keys(overrides).filter((k) => overrides[k] !== null && overrides[k] !== undefined).length;

  const save = async (nextForm) => {
    const f = nextForm || form;
    const errs = {};
    const body = {};
    FIELDS.forEach((def) => {
      const raw = f[def.key];
      if (raw === "" || raw === null || raw === undefined) {
        body[def.key] = null;
        return;
      }
      const n = Number(raw);
      if (!Number.isInteger(n) || n < def.min || n > def.max) errs[def.key] = `Whole number ${def.min}-${def.max}`;
      else body[def.key] = n;
    });
    if (String(f.reminderOffsetsHours).trim() === "") body.reminderOffsetsHours = null;
    else {
      const p = parseOffsets(f.reminderOffsetsHours);
      if (p.error) errs.reminderOffsetsHours = p.error;
      else body.reminderOffsetsHours = p.value;
    }
    body.defaultReminderChannel = f.defaultReminderChannel || null;
    setLocal(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    setError(null);
    try {
      await api.put(`/policies/clinic/${clinicId}`, body);
      setSaved(true);
      onSaved && onSaved();
    } catch (e) {
      setError(e);
    } finally {
      setSaving(false);
    }
  };

  const clearAll = () => {
    const empty = formFromOverrides({});
    setForm(empty);
    save(empty);
  };

  return (
    <Box>
      <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap" sx={{ mb: 1 }}>
        <Chip
          size="small"
          color={overrideCount ? "primary" : "default"}
          label={overrideCount ? `${overrideCount} clinic-specific setting${overrideCount === 1 ? "" : "s"}` : "Using the standard settings"}
        />
        <Typography variant="body2" color="text.secondary">
          Leave a field empty to use the standard setting. Anything you fill in applies to {clinicName || "this clinic"} only.
        </Typography>
      </Stack>
      {showTopError(error, ["lateCancelWindowHours", "reminderOffsetsHours", "bookingHorizonDays", "noShowGraceMinutes", "defaultReminderChannel"]) ? (
        <Box sx={{ mb: 2 }}>
          <ErrorAlert error={error} />
        </Box>
      ) : null}
      {saved && !dirty ? (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSaved(false)}>
          Clinic policy saved. New values apply to bookings, cancellations and reminders from now on.
        </Alert>
      ) : null}
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, mt: 2 }}>
        {FIELDS.map((def) => (
          <TextField
            key={def.key}
            type="number"
            label={def.label}
            value={form[def.key]}
            placeholder={`${global[def.key] ?? ""} (standard)`}
            onChange={(e) => set(def.key, e.target.value)}
            error={!!err(def.key)}
            helperText={
              <>
                <strong>
                  Standard: {global[def.key] ?? "-"} {def.unit}.
                </strong>{" "}
                {err(def.key) || def.help}
              </>
            }
            slotProps={{
              inputLabel: { shrink: true },
              htmlInput: { min: def.min, max: def.max, step: 1 },
              input: { endAdornment: <InputAdornment position="end">{def.unit}</InputAdornment> },
            }}
            fullWidth
          />
        ))}
        <TextField
          label="Send reminders (hours before)"
          value={form.reminderOffsetsHours}
          placeholder={`${fmtOffsets(global.reminderOffsetsHours)} (standard)`}
          onChange={(e) => set("reminderOffsetsHours", e.target.value)}
          error={!!err("reminderOffsetsHours")}
          helperText={
            <>
              <strong>Standard: {fmtOffsets(global.reminderOffsetsHours) || "-"} hours before.</strong>{" "}
              {err("reminderOffsetsHours") ||
                "Up to 3 numbers, separated by commas, e.g. 48, 24. Applies to appointments booked after you save."}
            </>
          }
          slotProps={{
            inputLabel: { shrink: true },
            input: { endAdornment: <InputAdornment position="end">hours</InputAdornment> },
          }}
          fullWidth
        />
        <TextField
          select
          label="Default reminder channel"
          value={form.defaultReminderChannel}
          onChange={(e) => set("defaultReminderChannel", e.target.value)}
          error={!!err("defaultReminderChannel")}
          helperText={
            <>
              <strong>Standard: {CHANNEL_LABEL[global.defaultReminderChannel] || "-"}.</strong>{" "}
              {err("defaultReminderChannel") ||
                "Used for patients who have not chosen email or SMS. Demo: no real messages are sent."}
            </>
          }
          slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
          fullWidth
        >
          <MenuItem value="">
            <em>Use the standard setting</em>
          </MenuItem>
          <MenuItem value="email_sim">Email</MenuItem>
          <MenuItem value="sms_sim">SMS</MenuItem>
        </TextField>
      </Box>
      <Stack direction="row" gap={1} sx={{ mt: 2 }} flexWrap="wrap">
        <Button variant="contained" onClick={() => save()} disabled={!dirty || saving}>
          {saving ? "Saving..." : "Save clinic rules"}
        </Button>
        <Button onClick={() => setForm(initial)} disabled={!dirty || saving}>
          Reset
        </Button>
        <Button color="inherit" onClick={clearAll} disabled={!overrideCount || saving}>
          Use standard settings for everything
        </Button>
      </Stack>
    </Box>
  );
}
