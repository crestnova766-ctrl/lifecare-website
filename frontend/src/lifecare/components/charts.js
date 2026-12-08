// Shared chart styling for LifeCare dashboards (owner: design-management fork).
// Reference look: soft rounded cards, monotone gradient areas, light axes, dark rounded tooltip.
//
// API
//   chartColors                     palette (accent, accentDark, accentSoft, ink, muted, grid, teal, amber, red, grey, series[])
//   ChartCard({title, subtitle, action, children, height, ariaLabel, footer, id, sx})
//   PillSelect({value, onChange(value), options:[{value,label}], label, sx})   "Week v" style pill select
//   gradientDefs({id, color, from, to}) -> <defs/>   CALL AS A FUNCTION inside a Recharts chart: {gradientDefs({ id: "g1" })}
//   GradientDefs                    alias of gradientDefs (same: call as a function, Recharts drops custom JSX children)
//   DarkTooltip                     <Tooltip content={<DarkTooltip valueFormatter={fn} labelFormatter={fn} />} cursor={cursorProps} />
//   axisProps, yAxisProps, gridProps, legendProps, cursorProps
//   areaProps(color, gradientId), lineProps(color), barProps(color, {stacked})
//   ChartEmpty({message, height})
import React from "react";
import { Box, Card, MenuItem, Select, Stack, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { brand } from "../theme";

const b = brand || {};

export const chartColors = Object.freeze({
  accent: b.chartStroke || b.accent || b.green700 || "#2E7D32",
  accentDark: b.accentDark || b.green800 || "#1B5E20",
  accentSoft: b.accentSoft || b.green100 || "#DCEFE0",
  accentLight: b.accentLight || "#3FAE7A",
  fill: b.chartFill || "rgba(23,128,79,0.18)",
  ink: b.ink || "#292D32",
  muted: "#8A9099",
  grid: "#E9ECEF",
  teal: "#14B8A6",
  sky: "#5B9BD5",
  amber: "#F2A93B",
  red: "#E5484D",
  grey: "#B8BEC6",
  series: [b.chartStroke || b.accent || "#2E7D32", "#14B8A6", "#F2A93B", "#E5484D", "#5B9BD5", "#9AA3AD"],
});

const RADIUS = typeof b.radius === "number" ? b.radius : 22;
const SHADOW = b.cardShadow || "0 1px 2px rgba(41,45,50,0.04), 0 8px 24px rgba(41,45,50,0.06)";

// Rounded chart card: title left, optional pill action right, fixed-height plot area.
export function ChartCard({ title, subtitle, action, children, height = 280, ariaLabel, footer, id, sx, component = "section" }) {
  const titleId = id ? `${id}-title` : undefined;
  return (
    <Card
      component={component}
      aria-labelledby={titleId}
      sx={{ p: { xs: 2, sm: 2.75 }, height: "100%", display: "flex", flexDirection: "column", borderRadius: `${RADIUS}px`, border: "none", boxShadow: SHADOW, ...sx }}
    >
      {(title || action) && (
        <Stack direction="row" sx={{ alignItems: "flex-start", justifyContent: "space-between", gap: 1.5, mb: 2, flexWrap: "wrap" }}>
          <Box sx={{ minWidth: 0 }}>
            {title ? (
              <Typography id={titleId} variant="h6" component="h2" sx={{ fontWeight: 500, fontSize: { xs: "1.05rem", sm: "1.2rem" }, color: chartColors.ink }}>
                {title}
              </Typography>
            ) : null}
            {subtitle ? (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                {subtitle}
              </Typography>
            ) : null}
          </Box>
          {action ? <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>{action}</Box> : null}
        </Stack>
      )}
      {height ? (
        <Box role={ariaLabel ? "img" : undefined} aria-label={ariaLabel} sx={{ width: "100%", height, flex: "0 0 auto" }}>
          {children}
        </Box>
      ) : (
        <Box sx={{ flex: 1, minWidth: 0 }}>{children}</Box>
      )}
      {footer ? <Box sx={{ mt: 1.5 }}>{footer}</Box> : null}
    </Card>
  );
}

// Pill-shaped select, like the reference "Week v" control.
export function PillSelect({ value, onChange, options = [], label, sx, size = "small" }) {
  return (
    <Select
      size={size}
      value={value}
      onChange={(e) => onChange && onChange(e.target.value)}
      inputProps={{ "aria-label": label || "Select" }}
      variant="outlined"
      sx={{
        borderRadius: 999,
        bgcolor: "#FFFFFF",
        fontSize: "0.88rem",
        fontWeight: 500,
        boxShadow: "0 1px 2px rgba(41,45,50,0.06), 0 4px 12px rgba(41,45,50,0.05)",
        "& .MuiOutlinedInput-notchedOutline": { border: "none" },
        "& .MuiSelect-select": { py: 0.9, pl: 2, pr: "36px !important" },
        ...sx,
      }}
    >
      {options.map((o) => (
        <MenuItem key={String(o.value)} value={o.value}>
          {o.label}
        </MenuItem>
      ))}
    </Select>
  );
}

// Vertical gradient that fades the area fill to transparent. Returns a plain <defs> element.
export function gradientDefs({ id, color = chartColors.accent, from = 0.28, to = 0 } = {}) {
  return (
    <defs key={`defs-${id}`}>
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={color} stopOpacity={from} />
        <stop offset="95%" stopColor={color} stopOpacity={to} />
      </linearGradient>
    </defs>
  );
}
export const GradientDefs = gradientDefs;

// Dark rounded tooltip (Recharts injects active, payload, label).
export function DarkTooltip({ active, payload, label, valueFormatter, labelFormatter, hideLabel = false }) {
  if (!active || !payload || !payload.length) return null;
  const title = labelFormatter ? labelFormatter(label, payload) : label;
  return (
    <Box
      sx={{
        bgcolor: chartColors.ink,
        color: "#FFFFFF",
        borderRadius: "12px",
        px: 1.5,
        py: 1,
        boxShadow: "0 8px 24px rgba(41,45,50,0.24)",
        minWidth: 120,
        pointerEvents: "none",
      }}
    >
      {!hideLabel && title !== undefined && title !== null && title !== "" ? (
        <Typography variant="caption" component="p" sx={{ color: "rgba(255,255,255,0.72)", mb: 0.25 }}>
          {title}
        </Typography>
      ) : null}
      {payload
        .filter((p) => p && p.value !== undefined)
        .map((p) => {
          const v = valueFormatter ? valueFormatter(p.value, p.name, p) : p.value;
          return (
            <Box key={`${p.dataKey}-${p.name}`} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <Box component="span" sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: p.color || p.stroke || p.fill, flexShrink: 0 }} />
              <Typography variant="body2" component="span" sx={{ fontWeight: 500, color: "#FFFFFF" }}>
                {payload.length > 1 ? `${p.name}: ${v ?? "n/a"}` : v ?? "n/a"}
              </Typography>
            </Box>
          );
        })}
    </Box>
  );
}

export const axisProps = Object.freeze({
  axisLine: false,
  tickLine: false,
  tick: { fontSize: 12, fill: chartColors.muted },
  tickMargin: 10,
});
export const yAxisProps = Object.freeze({ ...axisProps, width: 44 });
export const gridProps = Object.freeze({ strokeDasharray: "4 6", vertical: false, stroke: chartColors.grid });
export const legendProps = Object.freeze({ iconType: "circle", iconSize: 8, wrapperStyle: { fontSize: 12, paddingTop: 4 } });
export const cursorProps = Object.freeze({ stroke: chartColors.muted, strokeDasharray: "4 4", strokeWidth: 1 });

export function areaProps(color = chartColors.accent, gradientId) {
  return {
    type: "monotone",
    stroke: color,
    strokeWidth: 2.5,
    fill: gradientId ? `url(#${gradientId})` : "transparent",
    dot: false,
    activeDot: { r: 6, stroke: "#FFFFFF", strokeWidth: 3, fill: color },
    connectNulls: true,
    isAnimationActive: false,
  };
}

export function lineProps(color = chartColors.accent) {
  return {
    type: "monotone",
    stroke: color,
    strokeWidth: 2.5,
    dot: false,
    activeDot: { r: 6, stroke: "#FFFFFF", strokeWidth: 3, fill: color },
    connectNulls: true,
    isAnimationActive: false,
  };
}

export function barProps(color = chartColors.accent, { stacked = false } = {}) {
  return { fill: color, radius: stacked ? [0, 0, 0, 0] : [8, 8, 0, 0], maxBarSize: 34, isAnimationActive: false };
}

export function ChartEmpty({ message = "No data for this selection.", height = 220 }) {
  const theme = useTheme();
  return (
    <Box
      sx={{
        height,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: "16px",
        bgcolor: theme.palette.action.hover,
        px: 2,
        textAlign: "center",
      }}
    >
      <Typography variant="body2" color="text.secondary">
        {message}
      </Typography>
    </Box>
  );
}

const charts = { chartColors, ChartCard, PillSelect, gradientDefs, DarkTooltip, axisProps, yAxisProps, gridProps, legendProps, cursorProps, areaProps, lineProps, barProps, ChartEmpty };
export default charts;
