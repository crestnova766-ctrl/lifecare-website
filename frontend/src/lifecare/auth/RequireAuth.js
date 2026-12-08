import React from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Box, CircularProgress, Typography } from "@mui/material";
import { useAuth, homePathFor } from "./AuthContext";
import ForbiddenPage from "../layout/ForbiddenPage";

export { homePathFor };

export function FullPageLoader({ label = "Loading LifeCare..." }) {
  return (
    <Box
      role="status"
      aria-live="polite"
      sx={{ minHeight: "60vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2 }}
    >
      <CircularProgress color="primary" />
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
    </Box>
  );
}

// <RequireAuth roles={[...]}>children</RequireAuth> (or as a layout route rendering <Outlet/>)
export default function RequireAuth({ roles, children }) {
  const { user, loading, signedOut } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageLoader />;
  if (!user) {
    return <Navigate to="/login" replace state={signedOut ? { signedOut: true } : { from: location }} />;
  }
  if (roles && roles.length && !roles.includes(user.role)) return <ForbiddenPage />;
  return children !== undefined ? children : <Outlet />;
}

export { RequireAuth };
