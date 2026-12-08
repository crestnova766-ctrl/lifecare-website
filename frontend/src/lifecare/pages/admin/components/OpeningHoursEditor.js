import React from "react";
import Box from "@mui/material/Box";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { WEEKDAYS } from "./formUtils";

const DEFAULT_OPEN = "08:00";
const DEFAULT_CLOSE = "17:00";

// Problems with an opening-hours array, keyed by weekday. Empty object = valid.
export function openingHoursErrors(hours = []) {
  const errs = {};
  for (const h of hours) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(h.open || "") || !/^([01]\d|2[0-3]):[0-5]\d$/.test(h.close || "")) {
      errs[h.weekday] = "Enter times as HH:MM";
    } else if (h.close <= h.open) {
      errs[h.weekday] = "Closing time must be after opening time";
    }
  }
  return errs;
}

// "Mon-Fri 08:00-17:00, Sat 09:00-13:00" (consecutive days with the same hours are merged).
export function summarizeOpeningHours(hours = []) {
  const byDay = new Map((hours || []).map((h) => [h.weekday, h]));
  const groups = [];
  for (const d of WEEKDAYS) {
    const h = byDay.get(d.value);
    const key = h ? `${h.open}-${h.close}` : null;
    const last = groups[groups.length - 1];
    if (key && last && last.key === key && last.endIdx === WEEKDAYS.indexOf(d) - 1) {
      last.end = d.short;
      last.endIdx += 1;
    } else if (key) {
      groups.push({ key, start: d.short, end: d.short, endIdx: WEEKDAYS.indexOf(d) });
    }
  }
  if (!groups.length) return "Closed all week";
  return groups.map((g) => `${g.start}${g.end !== g.start ? `-${g.end}` : ""} ${g.key}`).join(", ");
}

// Weekly opening hours: one open/close range per weekday (0 = Sunday, shown Monday first).
export default function OpeningHoursEditor({ value = [], onChange, error }) {
  const byDay = new Map((value || []).map((h) => [h.weekday, h]));
  const errs = openingHoursErrors(value);

  const update = (weekday, patch) => {
    const next = WEEKDAYS
      .map((d) => {
        const current = byDay.get(d.value);
        if (d.value !== weekday) return current;
        if (patch === null) return null;
        return { weekday, open: DEFAULT_OPEN, close: DEFAULT_CLOSE, ...(current || {}), ...patch };
      })
      .filter(Boolean)
      .sort((a, b) => a.weekday - b.weekday);
    onChange(next);
  };

  return (
    <Box component="fieldset" sx={{ border: 1, borderColor: error ? "error.main" : "divider", borderRadius: 1, p: 2, m: 0 }}>
      <Typography component="legend" variant="subtitle2" sx={{ px: 0.5 }}>Weekly opening hours</Typography>
      {error && <Typography variant="caption" color="error" sx={{ display: "block", mb: 1 }}>{error}</Typography>}
      <Box sx={{ display: "grid", gap: 1.5 }}>
        {WEEKDAYS.map((d) => {
          const h = byDay.get(d.value);
          const open = Boolean(h);
          return (
            <Box key={d.value} sx={{ display: "grid", gap: 1, alignItems: "center", gridTemplateColumns: { xs: "1fr 1fr", sm: "150px 1fr 1fr" } }}>
              <FormControlLabel
                sx={{ gridColumn: { xs: "1 / -1", sm: "auto" }, m: 0 }}
                control={<Switch checked={open} onChange={(e) => update(d.value, e.target.checked ? {} : null)} />}
                label={<Typography variant="body2">{d.label}{open ? "" : " (closed)"}</Typography>}
              />
              {open ? (
                <>
                  <TextField size="small" type="time" label={`${d.short} opens`} value={h.open}
                    onChange={(e) => update(d.value, { open: e.target.value })}
                    error={Boolean(errs[d.value])} helperText={errs[d.value] || ""}
                    slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 300 } }} />
                  <TextField size="small" type="time" label={`${d.short} closes`} value={h.close}
                    onChange={(e) => update(d.value, { close: e.target.value })}
                    error={Boolean(errs[d.value])}
                    slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 300 } }} />
                </>
              ) : (
                <Box sx={{ display: { xs: "none", sm: "block" }, gridColumn: "span 2" }} />
              )}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
