import React from "react";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import BrandMark from "../../../layout/BrandMark";
import { brand } from "../../../theme";

// Split layout used by the public account pages (forgot / reset password), matching the sign-in page.
export default function AuthCardLayout({ title, subtitle, children }) {
  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "minmax(380px, 5fr) 7fr" },
        gap: { md: 3 },
        p: { xs: 0, md: 3 },
        bgcolor: "background.default",
      }}
    >
      <Box
        component="aside"
        sx={{
          display: { xs: "none", md: "flex" },
          flexDirection: "column",
          justifyContent: "space-between",
          p: 5,
          borderRadius: "28px",
          color: brand.ink,
          backgroundImage: brand.softGradient,
        }}
      >
        <BrandMark variant="dark" subtitle="Appointment and capacity management" size={52} />
        <Typography component="p" sx={{ color: brand.ink, maxWidth: 460, fontSize: "2.1rem", fontWeight: 400, lineHeight: 1.25, letterSpacing: "-0.02em" }}>
          Secure staff access for every clinic.
        </Typography>
        <Typography variant="caption" sx={{ color: brand.inkSoft }}>
          Staff-facing demo. Fictional patients only - no clinical data.
        </Typography>
      </Box>

      <Box component="main" sx={{ display: "flex", alignItems: "center", justifyContent: "center", p: { xs: 2, sm: 4 } }}>
        <Box sx={{ width: "100%", maxWidth: 460 }}>
          <Box sx={{ display: { xs: "flex", md: "none" }, justifyContent: "center", mb: 3 }}>
            <BrandMark variant="dark" subtitle="Appointment and capacity management" />
          </Box>
          <Paper sx={{ p: { xs: 3, sm: 4 }, borderRadius: `${brand.radius + 4}px`, boxShadow: brand.cardShadow }}>
            <Typography component="h1" sx={{ fontSize: "1.6rem", fontWeight: 400, letterSpacing: "-0.02em" }}>{title}</Typography>
            {subtitle && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 3 }}>{subtitle}</Typography>
            )}
            {children}
          </Paper>
        </Box>
      </Box>
    </Box>
  );
}
