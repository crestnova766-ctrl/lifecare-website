import React from "react";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import { PERIOD_PRESETS, rangeForPreset } from "./AnalyticsHelpers";

/**
 * Period preset select plus custom from/to date inputs.
 * value: {preset, from, to}. onChange receives a patch: {preset, from, to} on preset change,
 * {preset:"custom", from} or {preset:"custom", to} on date edits (merge it with the latest state).
 */
export default function AnalyticsPeriodPicker({ value, onChange, idPrefix = "period", label = "Period", size = "small" }) {
  const preset = value?.preset || "90";
  const handlePreset = (e) => {
    const next = e.target.value;
    if (next === "custom") {
      // Keep the currently shown range as the starting point for editing.
      const cur = value?.from && value?.to ? value : rangeForPreset(preset);
      onChange({ preset: "custom", from: cur.from, to: cur.to });
    } else {
      onChange({ preset: next, ...rangeForPreset(next) });
    }
  };
  const fromInvalid = preset === "custom" && value?.from && value?.to && value.from > value.to;
  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ minWidth: 0 }}>
      <TextField
        select
        size={size}
        id={`${idPrefix}-preset`}
        label={label}
        value={preset}
        onChange={handlePreset}
        sx={{ minWidth: 170 }}
      >
        {PERIOD_PRESETS.map((p) => (
          <MenuItem key={p.value} value={p.value}>
            {p.label}
          </MenuItem>
        ))}
      </TextField>
      {preset === "custom" && (
        <>
          <TextField
            type="date"
            size={size}
            id={`${idPrefix}-from`}
            label="From"
            value={value?.from || ""}
            onChange={(e) => onChange({ preset: "custom", from: e.target.value })}
            error={Boolean(fromInvalid)}
            helperText={fromInvalid ? "From must be on or before To" : undefined}
            slotProps={{ inputLabel: { shrink: true } }}
            sx={{ minWidth: 160 }}
          />
          <TextField
            type="date"
            size={size}
            id={`${idPrefix}-to`}
            label="To"
            value={value?.to || ""}
            onChange={(e) => onChange({ preset: "custom", to: e.target.value })}
            slotProps={{ inputLabel: { shrink: true } }}
            sx={{ minWidth: 160 }}
          />
        </>
      )}
    </Stack>
  );
}
