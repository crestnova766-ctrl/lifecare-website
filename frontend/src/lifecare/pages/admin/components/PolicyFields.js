import React, { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormHelperText from "@mui/material/FormHelperText";
import MenuItem from "@mui/material/MenuItem";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { REMINDER_CHANNEL_OPTIONS, channelLabel } from "./formUtils";

// Policy settings, their limits and the explanation shown under each input.
export const POLICY_FIELDS = [
  {
    key: "lateCancelWindowHours", label: "Late-cancellation window", unit: "hours", min: 0, max: 168,
    help: "A cancellation made less than this many hours before the start is recorded as a late cancellation (0-168).",
  },
  {
    key: "bookingHorizonDays", label: "Booking horizon", unit: "days", min: 1, max: 365,
    help: "How far ahead staff can book an appointment (1-365 days).",
  },
  {
    key: "noShowGraceMinutes", label: "No-show grace period", unit: "minutes", min: 0, max: 240,
    help: "Minutes after the start time before a booked patient who has not arrived is suggested as a possible no-show (0-240).",
  },
  {
    key: "defaultReminderChannel", label: "Default reminder channel", select: true,
    help: "Simulated channel used when a patient has no preferred channel.",
  },
  {
    key: "reminderOffsetsHours", label: "Reminder times", unit: "hours before", min: 1, max: 168, list: true,
    help: "Simulated reminders are queued this many hours before each appointment. 1 to 3 distinct values, 1-168 h. No real messages are sent.",
  },
];

export const POLICY_KEYS = POLICY_FIELDS.map((f) => f.key);

export function formatPolicyValue(key, value) {
  if (value === undefined || value === null || value === "") return "-";
  if (key === "reminderOffsetsHours") return (value || []).length ? `${[...value].sort((a, b) => b - a).join(" h, ")} h before` : "None";
  if (key === "defaultReminderChannel") return channelLabel(value);
  const f = POLICY_FIELDS.find((x) => x.key === key);
  return `${value} ${f?.unit || ""}`.trim();
}

// Client-side checks mirroring the API. Returns { key: message }.
export function validatePolicy(values, keys = POLICY_KEYS) {
  const errs = {};
  for (const f of POLICY_FIELDS) {
    if (!keys.includes(f.key)) continue;
    const v = values[f.key];
    if (f.list) {
      const arr = Array.isArray(v) ? v : [];
      if (arr.length < 1 || arr.length > 3) errs[f.key] = "Set 1 to 3 reminder times";
      else if (arr.some((n) => !Number.isInteger(n) || n < f.min || n > f.max)) errs[f.key] = `Each value must be a whole number from ${f.min} to ${f.max}`;
      else if (new Set(arr).size !== arr.length) errs[f.key] = "Reminder times must be different";
    } else if (f.select) {
      if (!REMINDER_CHANNEL_OPTIONS.some((o) => o.value === v)) errs[f.key] = "Choose a channel";
    } else {
      const n = Number(v);
      if (v === "" || v === null || v === undefined || !Number.isInteger(n) || n < f.min || n > f.max) {
        errs[f.key] = `Enter a whole number from ${f.min} to ${f.max}`;
      }
    }
  }
  return errs;
}

// Convert form strings to numbers for the API.
export function normalizePolicy(values, keys = POLICY_KEYS) {
  const out = {};
  for (const f of POLICY_FIELDS) {
    if (!keys.includes(f.key)) continue;
    const v = values[f.key];
    if (f.list) out[f.key] = (v || []).map(Number);
    else if (f.select) out[f.key] = v;
    else out[f.key] = Number(v);
  }
  return out;
}

function OffsetsInput({ value = [], onChange, disabled, error, field }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const n = Number(draft);
    if (!draft || !Number.isInteger(n) || n < field.min || n > field.max || value.includes(n) || value.length >= 3) return;
    onChange([...value, n].sort((a, b) => b - a));
    setDraft("");
  };
  const draftInvalid = draft !== "" && (!Number.isInteger(Number(draft)) || Number(draft) < field.min || Number(draft) > field.max || value.includes(Number(draft)));
  return (
    <Box>
      <Typography variant="body2" sx={{ fontWeight: 500, mb: 1 }} id={`${field.key}-label`}>{field.label}</Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center", mb: 1 }} aria-labelledby={`${field.key}-label`}>
        {value.map((n) => (
          <Chip key={n} label={`${n} h before`} color="primary" variant="outlined" disabled={disabled}
            onDelete={disabled ? undefined : () => onChange(value.filter((x) => x !== n))}
            aria-label={`Reminder ${n} hours before`} />
        ))}
        {!value.length && <Typography variant="body2" color="text.secondary">No reminder times</Typography>}
      </Box>
      {!disabled && value.length < 3 && (
        <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
          <TextField size="small" type="number" label="Add hours" value={draft} sx={{ width: 140 }}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
            error={draftInvalid}
            slotProps={{ htmlInput: { min: field.min, max: field.max, step: 1 } }} />
          <Button variant="outlined" onClick={add} disabled={!draft || draftInvalid}>Add</Button>
        </Box>
      )}
      <FormHelperText error={Boolean(error)}>{error || field.help}</FormHelperText>
    </Box>
  );
}

// Renders the policy inputs. In override mode each field has an "Override" switch; off = inherit `inherited`.
export default function PolicyFields({ values, onChange, errors = {}, overrideMode = false, overridden = {}, onToggleOverride, inherited = {} }) {
  return (
    <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
      {POLICY_FIELDS.map((f) => {
        const isOn = !overrideMode || Boolean(overridden[f.key]);
        const v = isOn ? values[f.key] : inherited[f.key];
        const err = errors[f.key];
        let input;
        if (f.list) {
          input = <OffsetsInput field={f} value={Array.isArray(v) ? v : []} disabled={!isOn} error={err} onChange={(nv) => onChange(f.key, nv)} />;
        } else if (f.select) {
          input = (
            <TextField select fullWidth label={f.label} value={v || ""} disabled={!isOn}
              onChange={(e) => onChange(f.key, e.target.value)} error={Boolean(err)} helperText={err || f.help}>
              {REMINDER_CHANNEL_OPTIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
            </TextField>
          );
        } else {
          input = (
            <TextField fullWidth type="number" label={`${f.label} (${f.unit})`} value={v ?? ""} disabled={!isOn}
              onChange={(e) => onChange(f.key, e.target.value)} error={Boolean(err)} helperText={err || f.help}
              slotProps={{ htmlInput: { min: f.min, max: f.max, step: 1 } }} />
          );
        }
        return (
          <Box key={f.key} sx={{ gridColumn: f.list ? { md: "1 / -1" } : undefined }}>
            {overrideMode && (
              <FormControlLabel
                sx={{ mb: 0.5 }}
                control={<Switch size="small" checked={isOn} onChange={(e) => onToggleOverride(f.key, e.target.checked)} />}
                label={<Typography variant="caption">{isOn ? "Override for this clinic" : `Inherit global (${formatPolicyValue(f.key, inherited[f.key])})`}</Typography>}
              />
            )}
            {input}
          </Box>
        );
      })}
    </Box>
  );
}
