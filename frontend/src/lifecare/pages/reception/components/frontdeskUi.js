// Visual building blocks for the front-desk and provider pages (clean, soft dashboard style):
// rounded borderless cards, pill toggles, dark pill buttons, a tinted highlight panel and a
// "schedule" list with colour tiles. Styling only: no data logic lives here.
import { Link as RouterLink } from "react-router-dom";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Paper from "@mui/material/Paper";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import { brand } from "../../../theme";

// Design tokens: prefer the shared theme tokens, fall back to the reference palette.
export const ui = {
  ink: brand.ink || "#292D32",
  canvas: brand.canvas || "#F4F5F7",
  surface: brand.surface || "#FFFFFF",
  radius: brand.radius || 24,
  shadow: brand.cardShadow || "0 1px 2px rgba(41, 45, 50, 0.04), 0 10px 30px rgba(41, 45, 50, 0.06)",
  softGradient:
    brand.softGradient || "linear-gradient(150deg, #EAF7EF 0%, #D7F0E1 55%, #C6E9D3 100%)",
};

const toPx = (r) => (typeof r === "number" ? `${r}px` : r);

/** Dark pill button styling (primary call to action in the reference design). */
export const darkPillSx = {
  bgcolor: ui.ink,
  color: "#FFFFFF",
  borderRadius: 999,
  px: 3,
  py: 1.1,
  fontWeight: 500,
  textTransform: "none",
  boxShadow: "none",
  "&:hover": { bgcolor: alpha(ui.ink, 0.88), boxShadow: "none" },
  "&.Mui-disabled": { bgcolor: alpha(ui.ink, 0.25), color: "#FFFFFF" },
};

/** Light pill button (secondary actions). */
export const lightPillSx = {
  bgcolor: ui.surface,
  color: ui.ink,
  borderRadius: 999,
  px: 2.25,
  py: 0.9,
  fontWeight: 500,
  textTransform: "none",
  border: "1px solid",
  borderColor: alpha(ui.ink, 0.1),
  "&:hover": { bgcolor: alpha(ui.ink, 0.04), borderColor: alpha(ui.ink, 0.18) },
};

/** Rounded field styling for TextField / Select inside toolbars. */
export const pillFieldSx = {
  "& .MuiOutlinedInput-root": { borderRadius: 999, bgcolor: ui.surface },
};

/** Section title used inside soft cards (light weight, like the reference). */
export function CardTitle({ children, component = "h2", sx }) {
  return (
    <Typography
      variant="h6"
      component={component}
      sx={{ fontWeight: 500, fontSize: { xs: "1.05rem", sm: "1.2rem" }, letterSpacing: "-0.01em", color: ui.ink, ...sx }}
    >
      {children}
    </Typography>
  );
}

/** Borderless rounded card with an optional header (title, subtitle, action). */
export function SoftCard({ title, subtitle, action, children, sx, contentSx, id, tint, padding = true, ...rest }) {
  return (
    <Paper
      elevation={0}
      id={id}
      sx={{
        borderRadius: toPx(ui.radius),
        bgcolor: tint || ui.surface,
        boxShadow: ui.shadow,
        border: "none",
        overflow: "hidden",
        minWidth: 0,
        ...sx,
      }}
      {...rest}
    >
      {(title || action) && (
        <Box
          sx={{
            display: "flex",
            alignItems: { xs: "flex-start", sm: "center" },
            flexWrap: "wrap",
            gap: 1.5,
            px: { xs: 2, sm: 3 },
            pt: { xs: 2, sm: 2.75 },
            pb: subtitle ? 0.5 : 1,
          }}
        >
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            {title ? <CardTitle>{title}</CardTitle> : null}
            {subtitle ? (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                {subtitle}
              </Typography>
            ) : null}
          </Box>
          {action ? <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>{action}</Box> : null}
        </Box>
      )}
      <Box sx={padding ? { px: { xs: 2, sm: 3 }, pb: { xs: 2, sm: 2.75 }, pt: title || action ? 1 : { xs: 2, sm: 2.75 }, ...contentSx } : contentSx}>
        {children}
      </Box>
    </Paper>
  );
}

/** Pill-shaped segmented toggle ("Day | Week"). */
export function PillToggle({ value, onChange, options, ariaLabel, size = "small" }) {
  return (
    <ToggleButtonGroup
      size={size}
      exclusive
      value={value}
      onChange={(e, v) => v && onChange(v)}
      aria-label={ariaLabel}
      sx={{
        bgcolor: ui.canvas,
        borderRadius: 999,
        p: 0.5,
        gap: 0.5,
        "& .MuiToggleButtonGroup-grouped": {
          border: 0,
          borderRadius: "999px !important",
          px: 1.75,
          py: 0.5,
          textTransform: "none",
          fontWeight: 500,
          color: alpha(ui.ink, 0.7),
          "&.Mui-selected": {
            bgcolor: ui.surface,
            color: ui.ink,
            boxShadow: "0 1px 3px rgba(41, 45, 50, 0.12)",
            "&:hover": { bgcolor: ui.surface },
          },
        },
      }}
    >
      {options.map((o) => (
        <ToggleButton key={o.value} value={o.value} aria-label={o.ariaLabel || undefined}>
          {o.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

/** Soft tinted call-to-action panel (the reference's lavender card, here in mint). */
export function HighlightPanel({ title, chip, children, actionLabel, onAction, actionTo, actionIcon, footer, sx }) {
  const linkProps = actionTo ? { component: RouterLink, to: actionTo } : { onClick: onAction };
  return (
    <Paper
      elevation={0}
      sx={{
        borderRadius: toPx(ui.radius),
        backgroundImage: ui.softGradient,
        p: { xs: 2.25, sm: 3 },
        display: "flex",
        flexDirection: "column",
        gap: 2,
        boxShadow: "none",
        ...sx,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.5 }}>
        <Typography
          variant="h6"
          component="h2"
          sx={{ flexGrow: 1, fontWeight: 500, fontSize: { xs: "1.1rem", sm: "1.3rem" }, color: ui.ink, letterSpacing: "-0.01em" }}
        >
          {title}
        </Typography>
        {chip}
      </Box>
      <Box sx={{ color: alpha(ui.ink, 0.85) }}>{children}</Box>
      {footer}
      {actionLabel ? (
        <Button fullWidth startIcon={actionIcon} sx={{ ...darkPillSx, py: 1.4 }} {...linkProps}>
          {actionLabel}
        </Button>
      ) : null}
    </Paper>
  );
}

/** White pill chip used in the highlight panel header. */
export function WhitePill({ children, ...rest }) {
  return (
    <Box
      component="span"
      sx={{
        bgcolor: ui.surface,
        color: ui.ink,
        borderRadius: 999,
        px: 1.75,
        py: 0.6,
        fontSize: "0.85rem",
        fontWeight: 500,
        whiteSpace: "nowrap",
        boxShadow: "0 1px 2px rgba(41, 45, 50, 0.06)",
      }}
      {...rest}
    >
      {children}
    </Box>
  );
}

/** Rounded colour tile (service colour) with a short label or icon inside. */
export function ColorTile({ color, label, icon, size = 52 }) {
  const c = color && /^#|^rgb/i.test(color) ? color : "#2E7D32";
  return (
    <Box
      aria-hidden="true"
      sx={{
        width: size,
        height: size,
        flex: `0 0 ${size}px`,
        borderRadius: `${Math.round(size * 0.32)}px`,
        backgroundImage: `linear-gradient(140deg, ${alpha(c, 0.95)} 0%, ${alpha(c, 0.62)} 60%, ${alpha(c, 0.4)} 100%)`,
        color: "#FFFFFF",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontWeight: 600,
        fontSize: size >= 48 ? "0.95rem" : "0.8rem",
        letterSpacing: "0.02em",
        boxShadow: `0 6px 14px ${alpha(c, 0.25)}`,
      }}
    >
      {icon || label}
    </Box>
  );
}

/** Two-letter label for a service name ("GP consultation" -> "GC"). */
export function shortLabel(name = "") {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  return ((parts[0][0] || "") + (parts[1] ? parts[1][0] : parts[0][1] || "")).toUpperCase();
}

/**
 * "My schedule" style list. items: [{ key, to?, onClick?, color, label?, icon?, title, subtitle,
 * when, whenSub, extra?, muted? }]
 */
export function ScheduleList({ items, emptyText = "Nothing to show.", dense = false }) {
  if (!items || items.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
        {emptyText}
      </Typography>
    );
  }
  return (
    <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "flex", flexDirection: "column", gap: dense ? 0.5 : 1 }}>
      {items.map((it) => {
        const clickable = it.to || it.onClick;
        const linkProps = it.to ? { component: RouterLink, to: it.to } : it.onClick ? { onClick: it.onClick } : {};
        const body = (
          <Box sx={{ display: "flex", alignItems: "center", gap: 2, width: "100%", minWidth: 0, opacity: it.muted ? 0.6 : 1 }}>
            <ColorTile color={it.color} label={it.label} icon={it.icon} size={dense ? 44 : 52} />
            <Box sx={{ flex: 1, minWidth: 0, textAlign: "left" }}>
              <Typography variant="body1" noWrap sx={{ fontWeight: 500, color: ui.ink, lineHeight: 1.35 }}>
                {it.title}
              </Typography>
              {it.subtitle ? (
                <Typography variant="body2" color="text.secondary" noWrap sx={{ lineHeight: 1.4 }}>
                  {it.subtitle}
                </Typography>
              ) : null}
              {it.extra ? <Box sx={{ mt: 0.5 }}>{it.extra}</Box> : null}
            </Box>
            <Box sx={{ textAlign: "right", flex: "0 0 auto" }}>
              {it.when ? (
                <Typography variant="body2" sx={{ fontWeight: 500, color: ui.ink, whiteSpace: "nowrap" }}>
                  {it.when}
                </Typography>
              ) : null}
              {it.whenSub ? (
                <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: "nowrap", display: "block" }}>
                  {it.whenSub}
                </Typography>
              ) : null}
            </Box>
          </Box>
        );
        return (
          <Box component="li" key={it.key}>
            {clickable ? (
              <ButtonBase
                {...linkProps}
                aria-label={it.ariaLabel}
                sx={{
                  width: "100%",
                  borderRadius: "16px",
                  p: 1,
                  mx: -1,
                  justifyContent: "flex-start",
                  "&:hover": { bgcolor: alpha(ui.ink, 0.035) },
                  "&.Mui-focusVisible": { outline: "2px solid", outlineColor: "primary.main" },
                }}
              >
                {body}
              </ButtonBase>
            ) : (
              <Box sx={{ p: 1, mx: -1 }}>{body}</Box>
            )}
          </Box>
        );
      })}
    </Box>
  );
}

/** Responsive KPI grid: 2 columns on phones, 4 on desktop. */
export function KpiGrid({ children, sx }) {
  return (
    <Box
      sx={{
        display: "grid",
        gap: { xs: 1.5, md: 2 },
        gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" },
        mb: 3,
        ...sx,
      }}
    >
      {children}
    </Box>
  );
}

/** Toolbar row of filters (clinic, date, refresh) on a soft background. */
export function FilterBar({ children, sx }) {
  return (
    <Box
      sx={{
        display: "flex",
        flexWrap: "wrap",
        gap: 1.5,
        alignItems: "center",
        mb: 3,
        ...sx,
      }}
    >
      {children}
    </Box>
  );
}

/** Small label/value statistic used inside card headers. */
export function MiniStat({ label, value, hint }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", lineHeight: 1.3 }}>
        {label}
      </Typography>
      <Typography sx={{ fontWeight: 500, fontSize: "1.15rem", color: ui.ink, lineHeight: 1.35 }}>{value}</Typography>
      {hint ? (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", lineHeight: 1.3 }}>
          {hint}
        </Typography>
      ) : null}
    </Box>
  );
}

/** sx for a plain MUI Paper in the soft card style (use with elevation={0}). */
export const softPaperSx = {
  borderRadius: `${typeof ui.radius === "number" ? ui.radius : 24}px`,
  boxShadow: ui.shadow,
  border: "none",
  bgcolor: ui.surface,
};

/** sx for a Paper nested inside a soft card: tinted, flat, smaller radius. */
export const insetPaperSx = {
  borderRadius: "16px",
  boxShadow: "none",
  border: "none",
  bgcolor: ui.canvas,
};
