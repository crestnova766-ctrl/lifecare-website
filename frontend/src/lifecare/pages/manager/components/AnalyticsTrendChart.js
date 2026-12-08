import React from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import api from "../../../api/client";
import { ErrorAlert, LoadingBlock } from "../../../components";
import {
  ChartCard,
  ChartEmpty,
  DarkTooltip,
  PillSelect,
  areaProps,
  axisProps,
  cursorProps,
  gradientDefs,
  gridProps,
  yAxisProps,
} from "../../../components/charts";
import { CHART, fmtYmd, listOf, toPercent, useLoader } from "./AnalyticsHelpers";

const pctTick = (v) => `${v}%`;
const pctTip = (v) => (v == null ? "n/a" : `${Number(v).toFixed(1)}%`);

const SERIES = [
  { key: "utilisation", name: "Utilisation", color: CHART.green, grad: "trend-util" },
  { key: "noShow", name: "No-show rate", color: CHART.red, grad: "trend-noshow" },
  { key: "cancellation", name: "Cancellation rate", color: CHART.amber, grad: "trend-cancel" },
];

const GRANULARITY_OPTIONS = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

function periodLabel(row, granularity) {
  if (granularity === "week" && row.from) return `Wk of ${fmtYmd(row.from)}`;
  if (granularity === "month" && /^\d{4}-\d{2}$/.test(String(row.period || ""))) {
    const [y, m] = row.period.split("-").map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "short", year: "numeric" });
  }
  return row.label || row.period || row.key || fmtYmd(row.from);
}

export function SeriesLegend({ series }) {
  return (
    <Stack direction="row" sx={{ gap: 2, flexWrap: "wrap" }}>
      {series.map((s) => (
        <Stack key={s.key} direction="row" sx={{ alignItems: "center", gap: 0.75 }}>
          <Box component="span" sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: s.color }} />
          <Typography variant="caption" color="text.secondary">
            {s.name}
          </Typography>
        </Stack>
      ))}
    </Stack>
  );
}

/** No-show, utilisation and cancellation rate over time. */
export default function AnalyticsTrendChart({ query, granularity, onGranularityChange }) {
  const key = JSON.stringify({ ...query, granularity });
  const { data, error, loading } = useLoader(() => api.get("/analytics/trend", { ...query, granularity }), key);
  const rows = listOf(data).map((r) => ({
    period: periodLabel(r, granularity),
    noShow: toPercent(r.noShowRate),
    utilisation: toPercent(r.utilisation),
    cancellation: toPercent(r.cancellationRate),
    appointments: r.appointments ?? r.total,
  }));
  const hasData = rows.some((r) => r.noShow != null || r.utilisation != null || r.cancellation != null);

  return (
    <ChartCard
      id="trend"
      title="Trend"
      height={null}
      action={
        <PillSelect
          value={granularity}
          onChange={(v) => v && onGranularityChange(v)}
          options={GRANULARITY_OPTIONS}
          label="Trend granularity"
        />
      }
      footer={hasData ? <SeriesLegend series={SERIES} /> : null}
    >
      {error && <ErrorAlert error={error} />}
      {loading && !rows.length ? (
        <LoadingBlock />
      ) : !hasData ? (
        <ChartEmpty message="No trend data for the selected filters." height={300} />
      ) : (
        <Box sx={{ width: "100%", height: 300 }} role="img" aria-label="Area chart of no-show rate, utilisation and cancellation rate per period">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
              {SERIES.map((s) => gradientDefs({ id: s.grad, color: s.color, from: s.key === "utilisation" ? 0.26 : 0.12 }))}
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="period" {...axisProps} minTickGap={16} />
              <YAxis tickFormatter={pctTick} {...yAxisProps} domain={[0, "auto"]} />
              <Tooltip content={<DarkTooltip valueFormatter={pctTip} />} cursor={cursorProps} />
              {SERIES.map((s) => (
                <Area key={s.key} dataKey={s.key} name={s.name} {...areaProps(s.color, s.grad)} />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        </Box>
      )}
    </ChartCard>
  );
}
