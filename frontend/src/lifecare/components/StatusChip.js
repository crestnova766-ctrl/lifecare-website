import React from "react";
import { Box, Chip } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { statusLabel } from "../utils/format";

// Tinted chips (light background, dark text) keep WCAG AA contrast for every status.
export const STATUS_TONES = {
  booked: { fg: "#1F4E80", bg: "#2F6FB0" },
  checked_in: { fg: "#08564A", bg: "#0E7C6B" },
  attended: { fg: "#1D6B40", bg: "#2E8B57" },
  cancelled: { fg: "#4A4F56", bg: "#7A808A" },
  late_cancelled: { fg: "#7A4A00", bg: "#D98200" },
  no_show: { fg: "#9A1C1C", bg: "#D32F2F" },
  rescheduled: { fg: "#4A3A86", bg: "#6A5ACD" },
  queued: { fg: "#1F4E80", bg: "#2F6FB0" },
  sent_simulated: { fg: "#1D6B40", bg: "#2E8B57" },
  failed: { fg: "#9A1C1C", bg: "#D32F2F" },
  success: { fg: "#1D6B40", bg: "#2E8B57" },
  denied: { fg: "#9A1C1C", bg: "#D32F2F" },
  active: { fg: "#1D6B40", bg: "#2E8B57" },
  inactive: { fg: "#4A4F56", bg: "#7A808A" },
  leave: { fg: "#7A4A00", bg: "#D98200" },
  blocked: { fg: "#4A4F56", bg: "#7A808A" },
};

const FALLBACK = { fg: "#4A4F56", bg: "#7A808A" };

// StatusChip({status, size, label?})  Soft pill with a coloured dot.
export default function StatusChip({ status, size = "small", label, sx, ...rest }) {
  const tone = STATUS_TONES[status] || FALLBACK;
  return (
    <Chip
      size={size}
      label={label || statusLabel(status)}
      icon={<Box component="span" aria-hidden sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: tone.bg, ml: "8px !important", mr: "-2px !important" }} />}
      sx={{
        color: tone.fg,
        bgcolor: alpha(tone.bg, 0.12),
        border: "none",
        fontWeight: 500,
        ...sx,
      }}
      {...rest}
    />
  );
}

export { StatusChip };
