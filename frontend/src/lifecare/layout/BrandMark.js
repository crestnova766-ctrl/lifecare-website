import React from "react";
import { Box, Typography } from "@mui/material";
import { brand } from "../theme";

// Official LifeCare logo (heart + calendar mark, "LifeCare" wordmark). Source: user-supplied PNG,
// converted to transparent web assets in public/brand/ (full logo, mark only) and public/favicon.ico.
const PUBLIC = process.env.PUBLIC_URL || "";
export const LOGO_SRC = `${PUBLIC}/brand/lifecare-logo-640.png`;
export const MARK_SRC = `${PUBLIC}/brand/lifecare-mark-96.png`;
const LOGO_RATIO = 1207 / 397; // width / height of the cropped full logo

// Round white tile with the heart-calendar mark (icon rail, compact headers).
export function LogoTile({ size = 48, sx }) {
  return (
    <Box
      sx={{
        width: size,
        height: size,
        borderRadius: "50%",
        display: "grid",
        placeItems: "center",
        flexShrink: 0,
        bgcolor: "#FFFFFF",
        boxShadow: brand.cardShadow,
        ...sx,
      }}
    >
      <Box component="img" src={MARK_SRC} alt="LifeCare" sx={{ width: size * 0.74, height: size * 0.74, objectFit: "contain", display: "block" }} />
    </Box>
  );
}

// Full logo (mark + wordmark) with an optional caption. `size` is the logo height in px.
// variant "light" puts the logo on a white pill so it stays readable on dark or green backgrounds.
export default function BrandMark({ variant = "dark", subtitle = "Clinic operations", size = 40, showText = true }) {
  if (!showText) return <LogoTile size={size} />;
  const light = variant === "light";
  const height = Math.round(size * 0.9);
  return (
    <Box sx={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-start", gap: 0.5, minWidth: 0 }}>
      <Box
        sx={light ? { bgcolor: "#FFFFFF", borderRadius: `${brand.pill}px`, px: 1.5, py: 0.75, display: "inline-flex" } : { display: "inline-flex" }}
      >
        <Box
          component="img"
          src={LOGO_SRC}
          alt="LifeCare"
          sx={{ height, width: Math.round(height * LOGO_RATIO), maxWidth: "100%", objectFit: "contain", display: "block" }}
        />
      </Box>
      {subtitle ? (
        <Typography
          variant="caption"
          component="span"
          sx={{ display: "block", pl: 0.25, color: light ? "rgba(255,255,255,0.86)" : "text.secondary", letterSpacing: "0.02em" }}
        >
          {subtitle}
        </Typography>
      ) : null}
    </Box>
  );
}

export { BrandMark };
