// Recharts visuals for the operations dashboard (UI refresh: monotone gradient areas, dark tooltip, soft donut).
// Green accent for bookings/attendance; amber/red only for warnings and no-shows.
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartEmpty,
  DarkTooltip,
  areaProps,
  axisProps,
  chartColors,
  cursorProps,
  gradientDefs,
  gridProps,
  yAxisProps,
} from "../../../components/charts";

const STATUS_META = [
  { key: "booked", label: "Booked", color: chartColors.accentLight },
  { key: "checked_in", label: "Checked in", color: chartColors.teal },
  { key: "attended", label: "Attended", color: chartColors.accent },
  { key: "rescheduled", label: "Rescheduled", color: chartColors.sky },
  { key: "cancelled", label: "Cancelled", color: chartColors.grey },
  { key: "late_cancelled", label: "Late cancelled", color: chartColors.amber },
  { key: "no_show", label: "No-show", color: chartColors.red },
];

export const BY_HOUR_VIEWS = [
  { value: "both", label: "Booked vs capacity" },
  { value: "booked", label: "Booked only" },
  { value: "free", label: "Free slots" },
];

const hourLabel = (h) => `${String(h).padStart(2, "0")}:00`;

// view: "both" (booked area + capacity line), "booked", "free" (capacity minus booked, never below 0).
export function OpsByHourChart({ byHour, view = "both", height = 280 }) {
  const rows = (Array.isArray(byHour) ? byHour : []).map((r) => {
    const booked = Number(r.booked) || 0;
    const capacity = Number(r.capacitySlots) || 0;
    return { hour: hourLabel(r.hour), Booked: booked, "Capacity (slots)": capacity, "Free slots": Math.max(0, capacity - booked) };
  });
  const hasData = rows.some((r) => r.Booked > 0 || r["Capacity (slots)"] > 0);
  if (!hasData) return <ChartEmpty message="No rostered capacity or bookings for this day." height={height} />;
  const totalBooked = rows.reduce((s, r) => s + r.Booked, 0);
  const totalCap = rows.reduce((s, r) => s + r["Capacity (slots)"], 0);
  return (
    <Box
      role="img"
      aria-label={`Bookings versus capacity by hour: ${totalBooked} booked against ${totalCap} capacity slots across ${rows.length} hours.`}
      sx={{ width: "100%", height }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 12, right: 12, left: -8, bottom: 0 }}>
          {gradientDefs({ id: "ops-booked", color: chartColors.accent })}
          {gradientDefs({ id: "ops-capacity", color: chartColors.grey, from: 0.18 })}
          {gradientDefs({ id: "ops-free", color: chartColors.teal })}
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="hour" {...axisProps} interval="preserveStartEnd" />
          <YAxis allowDecimals={false} {...yAxisProps} width={36} />
          <Tooltip content={<DarkTooltip />} cursor={cursorProps} />
          {view === "both" ? (
            <Area dataKey="Capacity (slots)" {...areaProps(chartColors.grey, "ops-capacity")} strokeDasharray="6 6" strokeWidth={2} />
          ) : null}
          {view === "both" || view === "booked" ? <Area dataKey="Booked" {...areaProps(chartColors.accent, "ops-booked")} /> : null}
          {view === "free" ? <Area dataKey="Free slots" {...areaProps(chartColors.teal, "ops-free")} /> : null}
        </AreaChart>
      </ResponsiveContainer>
    </Box>
  );
}

export function OpsByHourLegend({ view = "both" }) {
  const items =
    view === "free"
      ? [{ label: "Free slots (capacity minus booked)", color: chartColors.teal }]
      : view === "booked"
        ? [{ label: "Booked", color: chartColors.accent }]
        : [
            { label: "Booked", color: chartColors.accent },
            { label: "Capacity (slots)", color: chartColors.grey, dashed: true },
          ];
  return (
    <Stack direction="row" sx={{ gap: 2, flexWrap: "wrap" }}>
      {items.map((i) => (
        <Stack key={i.label} direction="row" sx={{ alignItems: "center", gap: 0.75 }}>
          <Box
            component="span"
            sx={{
              width: 18,
              height: 0,
              borderTop: `3px ${i.dashed ? "dashed" : "solid"} ${i.color}`,
              borderRadius: 2,
            }}
          />
          <Typography variant="caption" color="text.secondary">
            {i.label}
          </Typography>
        </Stack>
      ))}
    </Stack>
  );
}

export function OpsStatusDonut({ counts, height = 220 }) {
  const data = STATUS_META.map((m) => ({ ...m, value: Number(counts?.[m.key]) || 0 })).filter((d) => d.value > 0);
  if (!data.length) return <ChartEmpty message="No appointments on this day yet." height={height} />;
  const total = data.reduce((s, d) => s + d.value, 0);
  const summary = data.map((d) => `${d.label} ${d.value}`).join(", ");
  return (
    <Box>
      <Box role="img" aria-label={`Appointment status mix: ${summary}.`} sx={{ width: "100%", height, position: "relative" }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="label"
              innerRadius="62%"
              outerRadius="88%"
              paddingAngle={2}
              cornerRadius={6}
              stroke="none"
              isAnimationActive={false}
            >
              {data.map((d) => (
                <Cell key={d.key} fill={d.color} />
              ))}
            </Pie>
            <Tooltip content={<DarkTooltip />} />
          </PieChart>
        </ResponsiveContainer>
        <Box
          aria-hidden="true"
          sx={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            pointerEvents: "none",
          }}
        >
          <Typography sx={{ fontSize: "1.9rem", fontWeight: 400, lineHeight: 1, color: chartColors.ink }}>{total}</Typography>
          <Typography variant="caption" color="text.secondary">
            appointments
          </Typography>
        </Box>
      </Box>
      <Box
        component="ul"
        sx={{ listStyle: "none", p: 0, m: 0, mt: 1.5, display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 0.75 }}
      >
        {data.map((d) => (
          <Box component="li" key={d.key} sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
            <Box component="span" sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: d.color, flexShrink: 0 }} />
            <Typography variant="body2" color="text.secondary" noWrap sx={{ flex: 1, minWidth: 0 }}>
              {d.label}
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 500 }}>
              {d.value}
            </Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}
