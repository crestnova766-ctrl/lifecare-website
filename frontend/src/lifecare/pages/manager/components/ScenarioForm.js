import React from "react";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Slider from "@mui/material/Slider";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import Button from "@mui/material/Button";
import ScienceOutlinedIcon from "@mui/icons-material/ScienceOutlined";
import AnalyticsPeriodPicker from "./AnalyticsPeriodPicker";
import { clinicLabel, idOf } from "./AnalyticsHelpers";

export const LENGTH_MIN = 5;
export const LENGTH_MAX = 240;

export function lengthError(v) {
  if (v === "" || v == null) return "Required";
  const n = Number(v);
  if (!Number.isInteger(n)) return "Whole minutes";
  if (n < LENGTH_MIN || n > LENGTH_MAX) return `${LENGTH_MIN}-${LENGTH_MAX} min`;
  if (n % 5 !== 0) return "Use 5-minute steps";
  return "";
}

function SliderField({ id, label, value, onChange, min, max, step = 1, marks, help, color = "primary", disabled = false }) {
  return (
    <Box>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 1 }}>
        <Typography id={`${id}-label`} variant="body2" sx={{ fontWeight: 600 }}>
          {label}
        </Typography>
        <Typography variant="body2" sx={{ fontWeight: 700 }} aria-hidden="true">
          {value}%
        </Typography>
      </Box>
      <Slider
        aria-labelledby={`${id}-label`}
        value={value}
        min={min}
        max={max}
        step={step}
        marks={marks}
        valueLabelDisplay="auto"
        getAriaValueText={(v) => `${v}%`}
        onChange={(_, v) => onChange(Array.isArray(v) ? v[0] : v)}
        color={color}
        disabled={disabled}
        sx={{ mx: 1, width: "calc(100% - 16px)" }}
      />
      {help && (
        <Typography variant="caption" color="text.secondary" component="div">
          {help}
        </Typography>
      )}
    </Box>
  );
}

/**
 * Controlled scenario assumption form.
 * value: {clinicId, period, reminderCoveragePct, lengths:{serviceId: string|number}, reservedSlotsPct, overbookingPct}
 */
export default function ScenarioForm({ value, onChange, clinics, services, baselineCoverage, baselineLoading, onPreview, previewing, onResetAssumptions }) {
  // onChange is a state setter; functional updates avoid stale values on quick edits.
  const set = (patch) => onChange((prev) => ({ ...prev, ...(typeof patch === "function" ? patch(prev) : patch) }));
  const coverage = value.reminderCoveragePct ?? (baselineCoverage != null ? Math.round(baselineCoverage) : 0);
  const coverageHelp =
    baselineCoverage != null
      ? `Current baseline coverage: ${Number(baselineCoverage).toFixed(1)}% of appointments had a (simulated) reminder sent.`
      : baselineLoading
      ? "Loading current baseline coverage..."
      : "Current baseline coverage is not available yet.";

  return (
    <Paper elevation={1} sx={{ p: { xs: 2, sm: 2.75 }, borderRadius: "22px" }} component="form" aria-labelledby="scenario-form-title" onSubmit={(e) => {
      e.preventDefault();
      onPreview();
    }}>
      <Typography id="scenario-form-title" variant="h6" component="h2" sx={{ mb: 2, fontWeight: 500, fontSize: "1.2rem" }}>
        Assumptions
      </Typography>

      <Stack spacing={2}>
        <TextField
          select
          size="small"
          id="scenario-clinic"
          label="Clinic"
          value={value.clinicId || ""}
          onChange={(e) => set({ clinicId: e.target.value })}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
        >
          <MenuItem value="">All clinics in my scope</MenuItem>
          {clinics.map((c) => (
            <MenuItem key={idOf(c)} value={idOf(c)}>
              {clinicLabel(c)}
            </MenuItem>
          ))}
        </TextField>

        <AnalyticsPeriodPicker
          idPrefix="scenario-baseline"
          label="Baseline period"
          value={value.period}
          onChange={(p) => set((prev) => ({ period: { ...prev.period, ...p } }))}
        />

        <Divider />

        <SliderField
          id="scenario-reminder"
          label="Reminder coverage"
          value={coverage}
          min={0}
          max={100}
          marks={baselineCoverage != null ? [{ value: Math.round(baselineCoverage), label: "Now" }] : undefined}
          onChange={(v) => set({ reminderCoveragePct: v })}
          disabled={value.reminderCoveragePct == null && baselineCoverage == null && baselineLoading}
          help={coverageHelp}
        />

        <SliderField
          id="scenario-reserved"
          label="Reserved slots"
          value={value.reservedSlotsPct}
          min={0}
          max={50}
          onChange={(v) => set({ reservedSlotsPct: v })}
          help="Share of slots held back (e.g. for urgent or same-day use) and not bookable in advance."
        />

        <Box sx={{ border: 1, borderColor: "warning.main", borderRadius: "16px", p: 1.5, bgcolor: "rgba(217,130,0,0.04)" }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", mb: 1 }}>
            <Chip icon={<ScienceOutlinedIcon />} label="SIMULATION ONLY" color="warning" size="small" sx={{ fontWeight: 700 }} />
          </Box>
          <SliderField
            id="scenario-overbooking"
            label="Controlled overbooking"
            value={value.overbookingPct}
            min={0}
            max={20}
            color="warning"
            onChange={(v) => set({ overbookingPct: v })}
          />
          <Alert severity="warning" sx={{ mt: 1 }}>
            Overbooking is modelled as a simulation only. LifeCare never overbooks real appointments and this scenario does not change any
            schedule.
          </Alert>
        </Box>

        <Divider />

        <Box>
          <Typography variant="body2" sx={{ fontWeight: 600, mb: 1 }}>
            Appointment length per service (minutes)
          </Typography>
          {services.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              No active services found.
            </Typography>
          ) : (
            <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" } }}>
              {services.map((s) => {
                const id = idOf(s);
                const v = value.lengths[id] ?? s.durationMin ?? "";
                const err = lengthError(v);
                const changed = !err && Number(v) !== Number(s.durationMin);
                return (
                  <TextField
                    key={id}
                    size="small"
                    type="number"
                    id={`scenario-length-${id}`}
                    label={s.name || s.code}
                    value={v}
                    onChange={(e) => {
                      const v = e.target.value;
                      set((prev) => ({ lengths: { ...prev.lengths, [id]: v } }));
                    }}
                    error={Boolean(err)}
                    helperText={err || (changed ? `Changed from ${s.durationMin} min` : `Current: ${s.durationMin} min`)}
                    slotProps={{ htmlInput: { min: LENGTH_MIN, max: LENGTH_MAX, step: 5 } }}
                  />
                );
              })}
            </Box>
          )}
        </Box>

        <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
          <Button type="submit" variant="contained" disabled={previewing}>
            {previewing ? "Calculating..." : "Preview"}
          </Button>
          <Button type="button" variant="text" onClick={onResetAssumptions}>
            Reset to baseline values
          </Button>
        </Stack>
      </Stack>
    </Paper>
  );
}
