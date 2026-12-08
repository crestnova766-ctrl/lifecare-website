import React from "react";
import { Box, Typography } from "@mui/material";

// PageHeader({title, subtitle, actions, breadcrumbs})
export default function PageHeader({ title, subtitle, actions, breadcrumbs, sx }) {
  return (
    <Box
      component="header"
      sx={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: { xs: "flex-start", sm: "center" },
        justifyContent: "space-between",
        gap: 2,
        mb: { xs: 2.5, md: 3 },
        ...sx,
      }}
    >
      <Box sx={{ minWidth: 0, flex: "1 1 260px" }}>
        {breadcrumbs ? <Box sx={{ mb: 0.5 }}>{breadcrumbs}</Box> : null}
        <Typography
          variant="h4"
          component="h1"
          sx={{ wordBreak: "break-word", fontWeight: 400, fontSize: { xs: "1.45rem", md: "1.8rem" }, letterSpacing: "-0.02em" }}
        >
          {title}
        </Typography>
        {subtitle ? (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {subtitle}
          </Typography>
        ) : null}
      </Box>
      {actions ? (
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }}>{actions}</Box>
      ) : null}
    </Box>
  );
}

export { PageHeader };
