import React from "react";
import { Box, Paper, Typography } from "@mui/material";
import InboxOutlinedIcon from "@mui/icons-material/InboxOutlined";
import { brand } from "../theme";

// EmptyState({title, message, action, icon, compact})
export default function EmptyState({ title = "Nothing to show yet", message, action, icon, compact = false, sx }) {
  const Icon = icon || InboxOutlinedIcon;
  return (
    <Paper
      sx={{
        p: compact ? 2.5 : { xs: 3, md: 5 },
        textAlign: "center",
        borderRadius: compact ? "18px" : `${brand.radius}px`,
        bgcolor: brand.surfaceMuted,
        border: `1px dashed ${brand.line}`,
        boxShadow: "none",
        ...sx,
      }}
    >
      <Box
        sx={{
          width: compact ? 44 : 64,
          height: compact ? 44 : 64,
          mx: "auto",
          mb: 1.5,
          borderRadius: "50%",
          display: "grid",
          placeItems: "center",
          bgcolor: brand.accentSoft,
          color: brand.accentDark,
        }}
      >
        {React.isValidElement(Icon) ? Icon : <Icon fontSize={compact ? "small" : "medium"} />}
      </Box>
      <Typography variant={compact ? "subtitle2" : "h6"} component="p" sx={{ fontWeight: 500 }}>
        {title}
      </Typography>
      {message ? (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: 480, mx: "auto" }}>
          {message}
        </Typography>
      ) : null}
      {action ? <Box sx={{ mt: 2, display: "flex", justifyContent: "center", gap: 1, flexWrap: "wrap" }}>{action}</Box> : null}
    </Paper>
  );
}

export { EmptyState };
