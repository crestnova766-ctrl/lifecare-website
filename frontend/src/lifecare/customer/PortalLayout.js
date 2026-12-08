// Patient portal frame: soft LifeCare background, logo header, centred content.
import React from "react";
import { Box, Button, Container, Typography } from "@mui/material";
import LogoutRoundedIcon from "@mui/icons-material/LogoutRounded";
import { Navigate, useNavigate } from "react-router-dom";
import BrandMark from "../layout/BrandMark";
import { brand } from "../theme";
import { useCustomer, STEP_PATHS } from "./CustomerContext";
import { FullPageLoader } from "../auth/RequireAuth";

export default function PortalLayout({ children, maxWidth = "sm" }) {
  const { account, signOut } = useCustomer();
  const navigate = useNavigate();
  return (
    <Box sx={{ minHeight: "100vh", backgroundImage: brand.softGradient, display: "flex", flexDirection: "column" }}>
      <Box sx={{ px: { xs: 2, sm: 4 }, py: 2.5, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <BrandMark variant="dark" subtitle="Patient portal" size={44} />
        {account && (
          <Button
            variant="outlined"
            color="inherit"
            startIcon={<LogoutRoundedIcon />}
            onClick={async () => { await signOut(); navigate("/portal", { replace: true }); }}
            sx={{ borderRadius: brand.pill, bgcolor: brand.surface, borderColor: brand.line }}
          >
            Sign out
          </Button>
        )}
      </Box>
      <Container maxWidth={maxWidth} sx={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", py: 3 }}>
        {children}
      </Container>
      <Typography variant="caption" sx={{ color: brand.inkSoft, textAlign: "center", pb: 2.5 }}>
        LifeCare demo - no medical information is collected or stored.
      </Typography>
    </Box>
  );
}

// Sends the customer to the page for their current setup step.
export function StepGuard({ allow, children }) {
  const { loading, account, config } = useCustomer();
  if (loading) return <FullPageLoader />;
  if (!config?.enabled) return <Navigate to="/portal" replace />;
  if (!account) return <Navigate to="/portal" replace />;
  if (!allow.includes(account.nextStep)) return <Navigate to={STEP_PATHS[account.nextStep]} replace />;
  return children;
}
