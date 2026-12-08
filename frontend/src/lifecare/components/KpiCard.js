import React from "react";
import { Box, Card, CardActionArea, CardContent, Skeleton, Tooltip, Typography } from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";
import TrendingUpRoundedIcon from "@mui/icons-material/TrendingUpRounded";
import TrendingDownRoundedIcon from "@mui/icons-material/TrendingDownRounded";
import TrendingFlatRoundedIcon from "@mui/icons-material/TrendingFlatRounded";
import { EMPTY } from "../utils/format";
import { brand } from "../theme";

const TONES = ["primary", "secondary", "success", "warning", "error", "info"];

// KpiCard({label, value, hint, tone, onClick, icon, tooltip, loading, sx, delta})
// tone: default | primary | success | warning | error | info  (colours the icon chip and the value accent)
// delta: { value: "+3%", label: "vs last week", direction: "up" | "down" | "flat", good: true | false }
//   good=true -> green, good=false -> red, omitted -> green for up, red for down, grey for flat.
export default function KpiCard({ label, value, hint, tone = "default", onClick, icon, tooltip, loading = false, sx, delta }) {
  const theme = useTheme();
  const toned = TONES.includes(tone);
  const iconColor = toned ? theme.palette[tone].main : brand.ink;
  const display = value === undefined || value === null || value === "" ? EMPTY : value;

  let deltaNode = null;
  if (delta && (delta.value !== undefined || delta.label)) {
    const dir = delta.direction || "flat";
    const good = delta.good !== undefined ? delta.good : dir === "up" ? true : dir === "down" ? false : null;
    const color = good === null ? theme.palette.text.secondary : good ? theme.palette.success.main : theme.palette.error.main;
    const DirIcon = dir === "up" ? TrendingUpRoundedIcon : dir === "down" ? TrendingDownRoundedIcon : TrendingFlatRoundedIcon;
    deltaNode = (
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mt: 1, color, minWidth: 0 }}>
        <DirIcon sx={{ fontSize: 18 }} aria-hidden />
        <Typography component="p" sx={{ fontSize: "0.86rem", fontWeight: 400, color: "inherit" }} noWrap>
          {[delta.value, delta.label].filter(Boolean).join(" ")}
        </Typography>
      </Box>
    );
  }

  const body = (
    <CardContent sx={{ p: { xs: 2.25, md: 2.75 }, "&:last-child": { pb: { xs: 2.25, md: 2.75 } }, height: "100%", display: "flex", flexDirection: "column" }}>
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 1.5 }}>
        <Typography component="p" sx={{ fontSize: { xs: "0.9rem", md: "0.98rem" }, fontWeight: 400, color: "text.primary", lineHeight: 1.35, pt: 0.5 }}>
          {label}
        </Typography>
        {icon ? (
          <Box
            aria-hidden
            sx={{
              width: 44,
              height: 44,
              flexShrink: 0,
              borderRadius: "50%",
              display: "grid",
              placeItems: "center",
              bgcolor: toned ? alpha(theme.palette[tone].main, 0.1) : brand.surfaceMuted,
              boxShadow: toned ? "none" : `0 2px 10px ${alpha(brand.ink, 0.07)}`,
              color: iconColor,
              mt: -0.5,
              mr: -0.5,
              "& svg": { fontSize: 22 },
            }}
          >
            {icon}
          </Box>
        ) : null}
      </Box>
      <Box sx={{ flex: 1, minHeight: { xs: 12, md: 20 } }} />
      {loading ? (
        <Skeleton variant="text" width="55%" sx={{ fontSize: "2.6rem" }} />
      ) : (
        <Typography
          component="p"
          sx={{
            fontSize: { xs: "2rem", md: "2.6rem" },
            fontWeight: 400,
            letterSpacing: "-0.02em",
            lineHeight: 1.1,
            color: tone === "error" || tone === "warning" ? theme.palette[tone].dark : brand.ink,
            wordBreak: "break-word",
          }}
        >
          {display}
        </Typography>
      )}
      {deltaNode}
      {hint ? (
        <Typography component="p" sx={{ mt: deltaNode ? 0.5 : 1, fontSize: "0.84rem", color: "text.secondary" }}>
          {hint}
        </Typography>
      ) : null}
    </CardContent>
  );

  const card = (
    <Card sx={{ height: "100%", ...sx }}>
      {onClick ? (
        <CardActionArea
          onClick={onClick}
          sx={{ height: "100%", borderRadius: `${brand.radius}px` }}
          aria-label={`${label}: ${display}. Show details`}
        >
          {body}
        </CardActionArea>
      ) : (
        body
      )}
    </Card>
  );

  return tooltip ? (
    <Tooltip title={tooltip} placement="top">
      <Box sx={{ height: "100%" }}>{card}</Box>
    </Tooltip>
  ) : (
    card
  );
}

export { KpiCard };
