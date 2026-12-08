import React from "react";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Grid from "@mui/material/Grid";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import Chip from "@mui/material/Chip";
import Table from "@mui/material/Table";
import TableHead from "@mui/material/TableHead";
import TableBody from "@mui/material/TableBody";
import TableRow from "@mui/material/TableRow";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import ScienceOutlinedIcon from "@mui/icons-material/ScienceOutlined";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import { DarkTooltip, axisProps, barProps, chartColors, gridProps, yAxisProps } from "../../../components/charts";
import { SeriesLegend } from "./AnalyticsTrendChart";
import { fmtNumber, fmtRate, fmtYmd, idOf, isNum, kpiValue, toPercent } from "./AnalyticsHelpers";

export const SCENARIO_LABEL = "An estimate only. It does not prove that care would improve.";

export const SCENARIO_METRICS = [
  { key: "availableSlots", label: "Available slots", short: "Available", kind: "count", better: "high" },
  { key: "bookableSlots", label: "Slots patients can book", short: "Bookable", kind: "count", better: "high" },
  { key: "expectedNoShowRate", label: "Likely no-show rate", short: "No-show", kind: "rate", better: "low" },
  { key: "expectedAttended", label: "Likely to attend", short: "Attended", kind: "count", better: "high" },
  { key: "utilisation", label: "Utilisation", short: "Utilisation", kind: "rate", better: "high" },
  { key: "unservedDemand", label: "Patients who could not be booked", short: "Not booked", kind: "count", better: "low" },
  { key: "overflowRisk", label: "Risk of more patients than slots", kind: "count", better: "low" },
];

function fmtMetric(m, v) {
  if (v == null) return "n/a";
  if (m.kind === "rate") return fmtRate(v);
  if (typeof v === "string") return v;
  const n = kpiValue(v);
  return fmtNumber(n, n != null && Math.abs(n) < 100 ? 1 : 0);
}

function deltaOf(m, baseline, results, deltas) {
  const d = deltas && deltas[m.key];
  let absolute = d && typeof d === "object" ? kpiValue(d.absolute) : kpiValue(d);
  let pct = d && typeof d === "object" ? kpiValue(d.pct) : null;
  const b = kpiValue(baseline?.[m.key]);
  const r = kpiValue(results?.[m.key]);
  if (absolute == null && b != null && r != null) absolute = r - b;
  // Relative change in percent, computed locally so the scale never depends on the API.
  if (absolute != null && b) pct = (absolute / Math.abs(b)) * 100;
  else if (pct != null && Math.abs(pct) <= 1) pct *= 100;
  return { absolute, pct };
}

function DeltaChip({ metric, delta }) {
  const { absolute, pct } = delta;
  if (absolute == null) return <Typography variant="body2" color="text.secondary">n/a</Typography>;
  const zero = Math.abs(absolute) < 1e-9;
  const sign = absolute > 0 ? "+" : absolute < 0 ? "-" : "";
  let text;
  if (metric.kind === "rate") {
    const pp = (toPercent(Math.abs(absolute)) ?? 0).toFixed(1);
    text = `${sign}${pp} pp`;
  } else {
    text = `${sign}${fmtNumber(Math.abs(absolute), Math.abs(absolute) < 100 ? 1 : 0)}`;
    if (isNum(pct) && !zero) text += ` (${pct > 0 ? "+" : "-"}${Math.abs(pct).toFixed(1)}%)`;
  }
  const good = metric.better === "high" ? absolute > 0 : absolute < 0;
  const color = zero ? "default" : good ? "success" : "error";
  return (
    <Chip
      size="small"
      color={color}
      variant={zero ? "outlined" : "filled"}
      label={zero ? "No change" : text}
      aria-label={zero ? "No change" : `${text}, ${good ? "better" : "worse"} than the real period`}
    />
  );
}

/**
 * One-line summary of saved/previewed assumptions. When the baseline's own assumptions are
 * available (saved with the scenario) they are the reference, so old scenarios stay traceable
 * even after service durations change.
 */
export function summariseAssumptions(assumptions, services = [], baselineAssumptions = null) {
  if (!assumptions) return "";
  const parts = [];
  const baseCov = baselineAssumptions?.reminderCoveragePct;
  if (assumptions.reminderCoveragePct != null) {
    const base = baseCov != null && Math.round(baseCov) !== Math.round(assumptions.reminderCoveragePct) ? ` (baseline ${Math.round(baseCov)}%)` : "";
    parts.push(`Reminders ${Math.round(assumptions.reminderCoveragePct)}%${base}`);
  }
  parts.push(`Reserved ${Math.round(assumptions.reservedSlotsPct || 0)}%`);
  const ob = Math.round(assumptions.overbookingPct || 0);
  parts.push(ob ? `Overbooking ${ob}% (what-if only)` : "No overbooking");
  const lengths = assumptions.appointmentLengthByService || {};
  const baseLengths = baselineAssumptions?.appointmentLengthByService || null;
  const changed = Object.entries(lengths)
    .map(([id, min]) => {
      const s = services.find((x) => idOf(x) === id);
      const ref = baseLengths && baseLengths[id] != null ? baseLengths[id] : s?.durationMin;
      if (ref != null && Number(ref) === Number(min)) return null;
      const name = s ? s.name || s.code : "Service";
      return ref != null ? `${name} ${ref} to ${min} min` : `${name} ${min} min`;
    })
    .filter(Boolean);
  parts.push(changed.length ? `Lengths: ${changed.join(", ")}` : "Lengths unchanged");
  return parts.join(" | ");
}

/** Baseline vs scenario table, delta chips and grouped bar charts. */
export default function ScenarioResults({ result, services, title = "Real period vs what-if" }) {
  if (!result) return null;
  const { baseline = {}, results = {}, deltas = {} } = result;
  const label = result.label || SCENARIO_LABEL;
  const overbooking = Number(result.assumptions?.overbookingPct || 0) > 0;
  const countData = SCENARIO_METRICS.filter((m) => m.kind === "count" && m.key !== "overflowRisk").map((m) => ({
    metric: m.short || m.label,
    Baseline: kpiValue(baseline[m.key]),
    Scenario: kpiValue(results[m.key]),
  }));
  const rateData = SCENARIO_METRICS.filter((m) => m.kind === "rate").map((m) => ({
    metric: m.short || m.label,
    Baseline: toPercent(baseline[m.key]),
    Scenario: toPercent(results[m.key]),
  }));

  return (
    <Paper elevation={1} sx={{ p: { xs: 2, sm: 2.75 }, borderRadius: "22px" }} component="section" aria-labelledby="scenario-results-title">
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, mb: 1.5 }}>
        <Typography id="scenario-results-title" variant="h6" component="h2" sx={{ flexGrow: 1, fontWeight: 500, fontSize: "1.2rem" }}>
          {title}
        </Typography>
        {(overbooking || result.simulationOnly) && (
          <Chip icon={<ScienceOutlinedIcon />} label="WHAT-IF ONLY" color="warning" size="small" sx={{ fontWeight: 700 }} />
        )}
      </Box>
      <Alert severity="warning" icon={<ScienceOutlinedIcon />} sx={{ mb: 2, fontWeight: 600 }}>
        {label}
      </Alert>
      {(result.baselineFrom || result.baselineTo) && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
          Compared with: {fmtYmd(result.baselineFrom)} to {fmtYmd(result.baselineTo)}
        </Typography>
      )}
      {result.assumptions && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Assumptions: {summariseAssumptions(result.assumptions, services, result.baseline?.assumptions)}
        </Typography>
      )}

      <TableContainer sx={{ overflowX: "auto", mb: 2.5, borderRadius: "16px", border: "1px solid", borderColor: "divider" }}>
        <Table size="small" aria-label="Baseline versus scenario metrics">
          <TableHead>
            <TableRow>
              <TableCell>Metric</TableCell>
              <TableCell align="right">Baseline</TableCell>
              <TableCell align="right">Scenario</TableCell>
              <TableCell align="right">Change</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {SCENARIO_METRICS.map((m) => (
              <TableRow key={m.key}>
                <TableCell component="th" scope="row">
                  {m.label}
                </TableCell>
                <TableCell align="right">{fmtMetric(m, baseline[m.key])}</TableCell>
                <TableCell align="right" sx={{ fontWeight: 600 }}>
                  {fmtMetric(m, results[m.key])}
                </TableCell>
                <TableCell align="right">
                  <DeltaChip metric={m} delta={deltaOf(m, baseline, results, deltas)} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 7 }}>
          <Typography variant="subtitle2" component="h3" sx={{ mb: 1, fontWeight: 500 }}>
            Slots and demand
          </Typography>
          <Box sx={{ width: "100%", height: 280 }} role="img" aria-label="Grouped bar chart of slots, attended and unserved demand, baseline versus scenario">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={countData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }} barGap={4} barCategoryGap="24%">
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="metric" {...axisProps} tick={{ ...axisProps.tick, fontSize: 11 }} interval={0} />
                <YAxis {...yAxisProps} width={48} />
                <Tooltip content={<DarkTooltip valueFormatter={(v) => (v == null ? "n/a" : fmtNumber(v, 1))} />} cursor={{ fill: "rgba(41,45,50,0.04)" }} />
                <Bar dataKey="Baseline" {...barProps(chartColors.grey)} />
                <Bar dataKey="Scenario" {...barProps(chartColors.accent)} />
              </BarChart>
            </ResponsiveContainer>
          </Box>
        </Grid>
        <Grid size={{ xs: 12, md: 5 }}>
          <Typography variant="subtitle2" component="h3" sx={{ mb: 1, fontWeight: 500 }}>
            Rates
          </Typography>
          <Box sx={{ width: "100%", height: 280 }} role="img" aria-label="Grouped bar chart of expected no-show rate and utilisation, baseline versus scenario">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rateData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }} barGap={4} barCategoryGap="28%">
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="metric" {...axisProps} tick={{ ...axisProps.tick, fontSize: 11 }} interval={0} />
                <YAxis tickFormatter={(v) => `${v}%`} {...yAxisProps} />
                <Tooltip content={<DarkTooltip valueFormatter={(v) => (v == null ? "n/a" : `${Number(v).toFixed(1)}%`)} />} cursor={{ fill: "rgba(41,45,50,0.04)" }} />
                <Bar dataKey="Baseline" {...barProps(chartColors.grey)} />
                <Bar dataKey="Scenario" {...barProps(chartColors.teal)} />
              </BarChart>
            </ResponsiveContainer>
          </Box>
        </Grid>
      </Grid>

      <Box sx={{ mt: 1.5 }}>
        <SeriesLegend
          series={[
            { key: "baseline", name: "Baseline", color: chartColors.grey },
            { key: "scenario", name: "Scenario (slots: green, rates: teal)", color: chartColors.accent },
          ]}
        />
      </Box>

      {Array.isArray(result.notes) && result.notes.length > 0 && (
        <Box component="ul" sx={{ mt: 1.5, mb: 0, pl: 2.5 }}>
          {result.notes.map((n, i) => (
            <Typography component="li" variant="caption" color="text.secondary" key={i}>
              {n}
            </Typography>
          ))}
        </Box>
      )}
    </Paper>
  );
}
