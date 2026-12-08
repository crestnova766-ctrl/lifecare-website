import React from "react";
import { Link as RouterLink } from "react-router-dom";
import { Box, Button, Paper, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import { useAuth, homePathFor } from "../auth/AuthContext";
import { roleLabel } from "../utils/format";
import { brand } from "../theme";

// 403 view for a signed-in user opening a page their role cannot use.
export default function ForbiddenPage() {
  const { user } = useAuth();
  return (
    <Box sx={{ display: "flex", justifyContent: "center", py: { xs: 4, md: 8 } }}>
      <Paper
        sx={{ p: { xs: 3, md: 5 }, maxWidth: 520, textAlign: "center", borderRadius: `${brand.radius}px`, boxShadow: brand.cardShadow }}
      >
        <Box
          sx={{
            width: 72,
            height: 72,
            borderRadius: "50%",
            mx: "auto",
            mb: 2,
            display: "grid",
            placeItems: "center",
            bgcolor: (t) => alpha(t.palette.error.main, 0.1),
            color: "error.main",
          }}
        >
          <LockOutlinedIcon fontSize="large" />
        </Box>
        <Typography variant="overline" color="error.main" sx={{ display: "block" }}>
          403 - Access denied
        </Typography>
        <Typography variant="h5" component="h1" gutterBottom>
          This page is not available for your role
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          You are signed in as {user ? `${user.name} (${roleLabel(user.role)})` : "a LifeCare user"}. Ask an
          administrator if you need access.
        </Typography>
        <Button variant="contained" size="large" component={RouterLink} to={user ? homePathFor(user.role) : "/login"}>
          Go to my home page
        </Button>
      </Paper>
    </Box>
  );
}

export { ForbiddenPage };
