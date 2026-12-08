import React from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import api from "../../../api/client";
import { ErrorAlert, LoadingBlock } from "../../../components";
import { ChartCard, ChartEmpty, DarkTooltip, PillSelect, axisProps, barProps, gridProps, yAxisProps } from "../../../components/charts";
import { SeriesLegend } from "./AnalyticsTrendChart";
import { CHART, LEAD_TIME_BANDS, WEEKDAYS, listOf, toPercent, useLoader } from "./AnalyticsHelpers";

export const BREAKDOWN_DIMENSIONS = [
  { value: "weekday", label: "Weekday" },
  { value: "service", label: "Service" },
  { value: "provider", label: "Provider" },
  { value: "clinic", label: "Clinic" },
  { value: "leadTimeBand", label: "Booking lead time" },
];

const pctTick = (v) => `${v}%`;
const pctTip = (v) => (v == null ? "n/a" : `${Number(v).toFixed(1)}%`);

function rowLabel(r, dimension) {
  if (r.label) return String(r.label);
  const key = String(r.key ?? "");
  if (dimension === "weekday") return WEEKDAYS.find((w) => w.value === key)?.label || key;
  if (dimension === "leadTimeBand") return LEAD_TIME_BANDS.find((b) => b.value === key)?.label || key;
  return key;
}

/** Bar chart of KPIs grouped by a selectable dimension. */
export default function AnalyticsBreakdownChart({ query, dimension, onDimensionChange }) {
  const key = JSON.stringify({ ...query, dimension });
  const { data, error, loading } = useLoader(() => api.get("/analytics/breakdown", { ...query, dimension }), key);
  const rows = listOf(data).map((r) => ({
    label: rowLabel(r, dimension),
    noShow: toPercent(r.noShowRate),
    utilisation: toPercent(r.utilisation),
    cancellation: toPercent(r.cancellationRate),
    appointments: r.appointments ?? r.total,
  }));
  const showUtil = rows.some((r) => r.utilisation != null);
  const manyBars = rows.length > 5;

  const series = [
    ...(showUtil ? [{ key: "utilisation", name: "Utilisation", color: CHART.green }] : []),
    { key: "noShow", name: "No-show rate", color: CHART.red },
    { key: "cancellation", name: "Cancellation rate", color: CHART.amber },
  ];

  return (
    <ChartCard
      id="breakdown"
      title="Breakdown"
      height={null}
      action={
        <Stack direction="row" sx={{ alignItems: "center", gap: 1 }}>
          <Typography variant="body2" color="text.secondary" component="span" aria-hidden="true" sx={{ display: { xs: "none", sm: "inline" } }}>
            Group by
          </Typography>
          <PillSelect
            value={dimension}
            onChange={(v) => onDimensionChange(v)}
            options={BREAKDOWN_DIMENSIONS}
            label="Group by"
            sx={{ minWidth: 150 }}
          />
        </Stack>
      }
      footer={
        <>
          {rows.length ? <SeriesLegend series={series} /> : null}
          {dimension === "leadTimeBand" && (
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
              Utilisation is not defined per booking lead-time band (capacity is not booked in advance).
            </Typography>
          )}
        </>
      }
    >
      {error && <ErrorAlert error={error} />}
      {loading && !rows.length ? (
        <LoadingBlock />
      ) : !rows.length ? (
        <ChartEmpty message="No breakdown data for the selected filters." height={300} />
      ) : (
        <Box sx={{ width: "100%", height: manyBars ? 340 : 300 }} role="img" aria-label={`Bar chart of KPIs by ${dimension}`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: manyBars ? 40 : 4 }} barGap={4} barCategoryGap="22%">
              <CartesianGrid {...gridProps} />
              <XAxis
                dataKey="label"
                {...axisProps}
                interval={0}
                angle={manyBars ? -30 : 0}
                textAnchor={manyBars ? "end" : "middle"}
                height={manyBars ? 60 : 30}
              />
              <YAxis tickFormatter={pctTick} {...yAxisProps} />
              <Tooltip content={<DarkTooltip valueFormatter={pctTip} />} cursor={{ fill: "rgba(41,45,50,0.04)" }} />
              {series.map((x) => (
                <Bar key={x.key} dataKey={x.key} name={x.name} {...barProps(x.color)} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </Box>
      )}
    </ChartCard>
  );
}
