// Visual building blocks for the management pages (UI refresh 2026-11-20): soft section cards,
// the mint highlight panel with a dark pill call-to-action, and the "My schedule" style list.
import { Link as RouterLink } from "react-router-dom";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ListItemButton from "@mui/material/ListItemButton";
import { alpha } from "@mui/material/styles";
import { brand } from "../../../theme";
import { ChartCard, chartColors } from "../../../components/charts";

const SOFT_GRADIENT = brand.softGradient || "linear-gradient(160deg, #E6F6EE 0%, #CDEEDD 100%)";
const INK = brand.ink || "#292D32";

// Section card with a title row and free-height body (same chrome as ChartCard).
export function SectionCard({ title, subtitle, action, children, id, sx }) {
  return (
    <ChartCard id={id} title={title} subtitle={subtitle} action={action} height={null} sx={sx}>
      {children}
    </ChartCard>
  );
}

// Tinted gradient panel: title + optional badge, body text, dark pill call-to-action.
export function HighlightPanel({ title, badge, children, ctaLabel, ctaTo, onCta, ctaIcon, footer, sx }) {
  const ctaProps = ctaTo ? { component: RouterLink, to: ctaTo } : { onClick: onCta };
  return (
    <Card
      component="section"
      aria-label={typeof title === "string" ? title : undefined}
      sx={{
        p: { xs: 2.25, sm: 2.75 },
        background: SOFT_GRADIENT,
        boxShadow: "none",
        display: "flex",
        flexDirection: "column",
        gap: 1.5,
        ...sx,
      }}
    >
      <Stack direction="row" sx={{ alignItems: "flex-start", justifyContent: "space-between", gap: 1 }}>
        <Typography variant="h6" component="h2" sx={{ fontWeight: 500, fontSize: "1.2rem", color: INK }}>
          {title}
        </Typography>
        {badge ? (
          <Box
            sx={{
              bgcolor: "#FFFFFF",
              borderRadius: 999,
              px: 1.75,
              py: 0.5,
              fontSize: "0.85rem",
              fontWeight: 500,
              color: INK,
              boxShadow: "0 1px 2px rgba(41,45,50,0.06)",
              whiteSpace: "nowrap",
            }}
          >
            {badge}
          </Box>
        ) : null}
      </Stack>
      <Box sx={{ color: alpha(INK, 0.85), typography: "body2", lineHeight: 1.6 }}>{children}</Box>
      {footer}
      {ctaLabel ? (
        <Button
          variant="contained"
          size="large"
          fullWidth
          startIcon={ctaIcon}
          {...ctaProps}
          sx={{ mt: 0.5, bgcolor: INK, color: "#FFFFFF", "&:hover": { bgcolor: "#1B1E22" } }}
        >
          {ctaLabel}
        </Button>
      ) : null}
    </Card>
  );
}

// Rounded colour tile used as the list "thumbnail" (service colour gradient + short text or icon).
export function ColorTile({ color = chartColors.accent, label, icon, size = 52 }) {
  return (
    <Box
      aria-hidden="true"
      sx={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: "16px",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "#FFFFFF",
        fontWeight: 600,
        fontSize: "0.85rem",
        letterSpacing: "0.02em",
        background: `linear-gradient(145deg, ${alpha(color, 0.55)} 0%, ${color} 70%)`,
        boxShadow: `0 6px 14px ${alpha(color, 0.28)}`,
      }}
    >
      {icon || label}
    </Box>
  );
}

// "My schedule" style list: tile, title + subtitle, date/time stacked on the right.
// items: [{ key, to, color, tileLabel, title, subtitle, meta, metaSub, trailing }]
export function ScheduleList({ items = [], emptyText = "Nothing scheduled.", dense = false }) {
  if (!items.length) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 1.5 }}>
        {emptyText}
      </Typography>
    );
  }
  return (
    <Stack component="ul" sx={{ listStyle: "none", m: 0, p: 0, gap: dense ? 0.5 : 1 }}>
      {items.map((it) => {
        const row = (
          <>
            <ColorTile color={it.color} label={it.tileLabel} icon={it.icon} size={dense ? 44 : 52} />
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography variant="body1" sx={{ fontWeight: 500, color: INK, lineHeight: 1.35, wordBreak: "break-word" }}>
                {it.title}
              </Typography>
              {it.subtitle ? (
                <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.4, wordBreak: "break-word" }}>
                  {it.subtitle}
                </Typography>
              ) : null}
              {it.trailing ? <Box sx={{ mt: 0.5 }}>{it.trailing}</Box> : null}
            </Box>
            {it.meta || it.metaSub ? (
              <Box sx={{ textAlign: "right", flexShrink: 0, pl: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 500, color: INK }}>
                  {it.meta}
                </Typography>
                {it.metaSub ? (
                  <Typography variant="caption" color="text.secondary" component="p">
                    {it.metaSub}
                  </Typography>
                ) : null}
              </Box>
            ) : null}
          </>
        );
        return (
          <Box component="li" key={it.key}>
            {it.to ? (
              <ListItemButton
                component={RouterLink}
                to={it.to}
                sx={{ gap: 1.75, alignItems: "center", borderRadius: "16px", px: 1, py: dense ? 0.75 : 1 }}
              >
                {row}
              </ListItemButton>
            ) : (
              <Box sx={{ display: "flex", gap: 1.75, alignItems: "center", px: 1, py: dense ? 0.75 : 1 }}>{row}</Box>
            )}
          </Box>
        );
      })}
    </Stack>
  );
}

// Small round count badge used next to section headings.
export function CountBadge({ count, tone = "default" }) {
  const colors = {
    default: { bg: "#EEF0F2", fg: INK },
    warning: { bg: alpha("#D98200", 0.14), fg: "#8A5300" },
    error: { bg: alpha("#D32F2F", 0.12), fg: "#9A1C1C" },
    success: { bg: alpha(chartColors.accent, 0.14), fg: chartColors.accentDark },
  };
  const c = count > 0 ? colors[tone] || colors.default : colors.default;
  return (
    <Box
      component="span"
      sx={{
        minWidth: 26,
        height: 24,
        px: 1,
        borderRadius: 999,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: "0.78rem",
        fontWeight: 600,
        bgcolor: c.bg,
        color: c.fg,
      }}
    >
      {count}
    </Box>
  );
}
