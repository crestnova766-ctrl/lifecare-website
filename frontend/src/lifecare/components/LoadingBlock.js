import React from "react";
import { Box, CircularProgress, Typography } from "@mui/material";

// LoadingBlock({label, minHeight})
export default function LoadingBlock({ label = "Loading...", minHeight = 200, sx }) {
  return (
    <Box
      role="status"
      aria-live="polite"
      sx={{ minHeight, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1.5, ...sx }}
    >
      <CircularProgress size={32} />
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
    </Box>
  );
}

export { LoadingBlock };
