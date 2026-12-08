import React, { useMemo } from "react";
import Paper from "@mui/material/Paper";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Checkbox from "@mui/material/Checkbox";
import ListItemText from "@mui/material/ListItemText";
import Button from "@mui/material/Button";
import FilterAltOffIcon from "@mui/icons-material/FilterAltOff";
import AnalyticsPeriodPicker from "./AnalyticsPeriodPicker";
import { LEAD_TIME_BANDS, WEEKDAYS, clinicLabel, idOf, providerLabel } from "./AnalyticsHelpers";

function providerClinicIds(p) {
  const ids = p.clinicIds || p.clinics || [];
  return (Array.isArray(ids) ? ids : []).map(idOf);
}

/**
 * Filter bar for management analytics.
 * filters: {clinicIds:[], serviceId, providerId, weekday, leadTimeBand, preset, from, to}
 */
export default function AnalyticsFilterBar({ filters, onChange, onReset, lookups }) {
  const { clinics = [], services = [], providers = [] } = lookups || {};
  const selectedClinics = useMemo(() => filters.clinicIds || [], [filters.clinicIds]);

  const providerOptions = useMemo(() => {
    if (!selectedClinics.length) return providers;
    return providers.filter((p) => {
      const ids = providerClinicIds(p);
      return !ids.length || ids.some((id) => selectedClinics.includes(id));
    });
  }, [providers, selectedClinics]);

  const clinicName = (id) => clinicLabel(clinics.find((c) => idOf(c) === id)) || id;

  return (
    <Paper elevation={1} sx={{ p: { xs: 2, sm: 2.5 }, mb: 2.5, borderRadius: "22px" }} component="section" aria-label="Analytics filters">
      <Box
        sx={{
          display: "grid",
          gap: 1.5,
          gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(5, minmax(0, 1fr))" },
        }}
      >
        <TextField
          select
          size="small"
          id="analytics-clinics"
          label="Clinics"
          value={selectedClinics}
          onChange={(e) => {
            const v = e.target.value;
            onChange({ clinicIds: typeof v === "string" ? v.split(",").filter(Boolean) : v, providerId: "" });
          }}
          slotProps={{
            select: {
              multiple: true,
              displayEmpty: true,
              renderValue: (sel) => (sel.length ? sel.map(clinicName).join(", ") : "All clinics in scope"),
            },
            inputLabel: { shrink: true },
          }}
        >
          {clinics.map((c) => (
            <MenuItem key={idOf(c)} value={idOf(c)}>
              <Checkbox size="small" checked={selectedClinics.includes(idOf(c))} />
              <ListItemText primary={clinicLabel(c)} />
            </MenuItem>
          ))}
        </TextField>

        <TextField
          select
          size="small"
          id="analytics-service"
          label="Service"
          value={filters.serviceId || ""}
          onChange={(e) => onChange({ serviceId: e.target.value })}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
        >
          <MenuItem value="">All services</MenuItem>
          {services.map((s) => (
            <MenuItem key={idOf(s)} value={idOf(s)}>
              {s.name || s.code}
            </MenuItem>
          ))}
        </TextField>

        <TextField
          select
          size="small"
          id="analytics-provider"
          label="Provider"
          value={providerOptions.some((p) => idOf(p) === filters.providerId) ? filters.providerId : ""}
          onChange={(e) => onChange({ providerId: e.target.value })}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
        >
          <MenuItem value="">All providers</MenuItem>
          {providerOptions.map((p) => (
            <MenuItem key={idOf(p)} value={idOf(p)}>
              {providerLabel(p)}
            </MenuItem>
          ))}
        </TextField>

        <TextField
          select
          size="small"
          id="analytics-weekday"
          label="Weekday"
          value={filters.weekday ?? ""}
          onChange={(e) => onChange({ weekday: e.target.value })}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
        >
          <MenuItem value="">All weekdays</MenuItem>
          {WEEKDAYS.map((w) => (
            <MenuItem key={w.value} value={w.value}>
              {w.label}
            </MenuItem>
          ))}
        </TextField>

        <TextField
          select
          size="small"
          id="analytics-leadtime"
          label="Booking lead time"
          value={filters.leadTimeBand || ""}
          onChange={(e) => onChange({ leadTimeBand: e.target.value })}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
        >
          <MenuItem value="">Any lead time</MenuItem>
          {LEAD_TIME_BANDS.map((b) => (
            <MenuItem key={b.value} value={b.value}>
              {b.label}
            </MenuItem>
          ))}
        </TextField>
      </Box>

      <Stack
        direction={{ xs: "column", md: "row" }}
        spacing={1.5}
        sx={{ mt: 1.5, alignItems: { xs: "stretch", md: "flex-start" }, justifyContent: "space-between" }}
      >
        <AnalyticsPeriodPicker
          idPrefix="analytics-period"
          value={{ preset: filters.preset, from: filters.from, to: filters.to }}
          onChange={(p) => onChange(p)}
        />
        <Button variant="text" startIcon={<FilterAltOffIcon />} onClick={onReset} sx={{ alignSelf: { xs: "flex-start", md: "center" } }}>
          Reset filters
        </Button>
      </Stack>
    </Paper>
  );
}
