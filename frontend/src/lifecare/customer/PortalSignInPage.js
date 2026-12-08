import React, { useCallback, useState } from "react";
import { Navigate, useNavigate, Link as RouterLink } from "react-router-dom";
import { Alert, Box, Link, Paper, Stack, Typography } from "@mui/material";
import MarkEmailReadOutlinedIcon from "@mui/icons-material/MarkEmailReadOutlined";
import EventAvailableRoundedIcon from "@mui/icons-material/EventAvailableRounded";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import PortalLayout from "./PortalLayout";
import GoogleSignInButton from "./GoogleSignInButton";
import customerApi from "./customerApi";
import { useCustomer, STEP_PATHS } from "./CustomerContext";
import { FullPageLoader } from "../auth/RequireAuth";
import { brand } from "../theme";

const STEPS = [
  [LockOutlinedIcon, "Sign in with your Google account."],
  [MarkEmailReadOutlinedIcon, "Enter the 6-digit code we email you."],
  [EventAvailableRoundedIcon, "Choose your home clinic and you are ready."],
];

export default function PortalSignInPage() {
  const { loading, config, account, setAccount, setDevCode } = useCustomer();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const onCredential = useCallback(async (credential) => {
    setBusy(true); setError(null);
    try {
      const data = await customerApi.signInWithGoogle(credential);
      setAccount(data.account);
      setDevCode(data.devCode || null);
      if (data.codeNotice) setNotice(data.codeNotice);
      navigate(STEP_PATHS[data.account.nextStep], { replace: true });
    } catch (err) {
      setError(err.message || "Sign-in failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }, [navigate, setAccount, setDevCode]);

  if (loading) return <FullPageLoader />;
  if (config?.enabled && account) return <Navigate to={STEP_PATHS[account.nextStep]} replace />;

  return (
    <PortalLayout>
      <Paper sx={{ p: { xs: 3, sm: 4.5 }, borderRadius: `${brand.radius + 4}px`, boxShadow: brand.cardShadow }}>
        <Typography variant="h4" sx={{ fontWeight: 400, letterSpacing: "-0.02em", mb: 1 }}>Patient portal</Typography>
        {!config?.enabled ? (
          <Alert severity="info" sx={{ mt: 2 }}>
            The patient portal is not available yet. Please contact your clinic to book.
          </Alert>
        ) : (
          <>
            <Typography sx={{ color: brand.inkSoft, mb: 3 }}>
              See your LifeCare details and manage your appointments.
            </Typography>
            <Stack spacing={1.5} sx={{ mb: 3.5 }}>
              {STEPS.map(([Icon, text], i) => (
                <Stack key={text} direction="row" spacing={1.5} alignItems="center">
                  <Box sx={{ width: 36, height: 36, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: brand.accentSoft, color: brand.accentDark, flexShrink: 0 }}>
                    <Icon fontSize="small" />
                  </Box>
                  <Typography><b>{i + 1}.</b> {text}</Typography>
                </Stack>
              ))}
            </Stack>
            <GoogleSignInButton clientId={config.googleClientId} onCredential={onCredential} disabled={busy} />
            {error && <Alert severity="error" sx={{ mt: 2.5 }}>{error}</Alert>}
            {notice && <Alert severity="warning" sx={{ mt: 2.5 }}>{notice}</Alert>}
            <Typography variant="caption" component="p" sx={{ color: brand.inkSoft, mt: 3, lineHeight: 1.6 }}>
              We keep only your Google account ID, name and email address, plus the alias and home clinic you choose.
              We never ask for medical information.
            </Typography>
          </>
        )}
      </Paper>
      <Typography variant="body2" sx={{ textAlign: "center", mt: 2.5, color: brand.inkSoft }}>
        Clinic staff? <Link component={RouterLink} to="/login" sx={{ color: brand.accentDark }}>Sign in here</Link>
        {" · "}<Link component={RouterLink} to="/" sx={{ color: brand.inkSoft }}>Home page</Link>
      </Typography>
    </PortalLayout>
  );
}
