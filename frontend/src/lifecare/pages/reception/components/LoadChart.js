// "Today's load": booked appointments vs capacity slots per hour, drawn as a smooth gradient
// area (booked) over a dashed capacity line. Data: dashboard.byHour [{hour, booked, capacitySlots}].
import { useId } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { areaProps, axisProps, chartColors, cursorProps, gradientDefs, gridProps, yAxisProps } from "../../../components/charts";
import { ui } from "./frontdeskUi";

const pad = (n) => String(n).padStart(2, "0");

function DarkTooltip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0].payload || {};
  return (
    <Box
      sx={{
        bgcolor: ui.ink,
        color: "#FFFFFF",
        borderRadius: "12px",
        px: 1.75,
        py: 1.1,
        boxShadow: "0 8px 20px rgba(41, 45, 50, 0.25)",
        minWidth: 120,
      }}
    >
      <Typography variant="caption" sx={{ opacity: 0.75, display: "block" }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 500 }}>
        {row.booked} booked
      </Typography>
      <Typography variant="caption" sx={{ opacity: 0.75 }}>
        {row.capacitySlots} slots available
      </Typography>
    </Box>
  );
}

export default function LoadChart({ byHour, height = 240 }) {
  const gid = `load-${useId().replace(/:/g, "")}`;
  const stroke = chartColors.accent;
  const data = (byHour || []).map((h) => ({
    label: `${pad(h.hour)}:00`,
    booked: Number(h.booked) || 0,
    capacitySlots: Number(h.capacitySlots) || 0,
  }));

  if (data.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 4, textAlign: "center" }}>
        No rostered hours for this day.
      </Typography>
    );
  }

  return (
    <Box
      sx={{ width: "100%", height }}
      role="img"
      aria-label={`Booked appointments and capacity per hour: ${data
        .map((d) => `${d.label} ${d.booked} of ${d.capacitySlots}`)
        .join(", ")}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 10, right: 8, left: -18, bottom: 0 }}>
          {gradientDefs({ id: gid, color: stroke })}
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={16} />
          <YAxis allowDecimals={false} {...yAxisProps} />
          <Tooltip content={<DarkTooltip />} cursor={cursorProps} />
          <Line
            type="monotone"
            dataKey="capacitySlots"
            name="Capacity"
            stroke={chartColors.grey}
            strokeDasharray="5 5"
            strokeWidth={1.5}
            dot={false}
            activeDot={false}
            isAnimationActive={false}
          />
          <Area dataKey="booked" name="Booked" {...areaProps(stroke, gid)} />
        </ComposedChart>
      </ResponsiveContainer>
    </Box>
  );
}
