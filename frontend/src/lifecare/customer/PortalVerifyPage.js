import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Box, Button, Paper, Stack, TextField, Typography } from "@mui/material";
import PortalLayout, { StepGuard } from "./PortalLayout";
import customerApi from "./customerApi";
import { useCustomer, STEP_PATHS } from "./CustomerContext";
import { brand } from "../theme";

const COOLDOWN = 60;

function VerifyForm() {
  const { account, setAccount, devCode, setDevCode } = useCustomer();
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null);
  const [wait, setWait] = useState(COOLDOWN);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const acc = await customerApi.verifyCode(code.trim());
      setAccount(acc);
      setDevCode(null);
      navigate(STEP_PATHS[acc.nextStep], { replace: true });
    } catch (err) {
      setError(err.fields?.code || err.message);
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null); setInfo(null);
    try {
      const data = await customerApi.resendCode();
      setDevCode(data.devCode || null);
      setInfo(`A new code is on its way to ${data.sentTo}.`);
      setWait(COOLDOWN);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Paper component="form" onSubmit={submit} sx={{ p: { xs: 3, sm: 4.5 }, borderRadius: `${brand.radius + 4}px`, boxShadow: brand.cardShadow }}>
      <Typography variant="h4" sx={{ fontWeight: 400, letterSpacing: "-0.02em", mb: 1 }}>Check your email</Typography>
      <Typography sx={{ color: brand.inkSoft, mb: 3 }}>
        We sent a 6-digit code to <b>{account.maskedEmail}</b>. It expires in 10 minutes.
      </Typography>
      {devCode && (
        <Alert severity="info" sx={{ mb: 2.5 }}>
          Development mode: emails are not sent. Your code is <b>{devCode}</b>.
        </Alert>
      )}
      <TextField
        label="Verification code"
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
        inputProps={{ inputMode: "numeric", autoComplete: "one-time-code", maxLength: 6, style: { letterSpacing: "0.5em", fontSize: "1.4rem", textAlign: "center" } }}
        fullWidth
        autoFocus
      />
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      {info && <Alert severity="success" sx={{ mt: 2 }}>{info}</Alert>}
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mt: 3 }} justifyContent="space-between" alignItems="center">
        <Button onClick={resend} disabled={wait > 0} sx={{ color: brand.accentDark }}>
          {wait > 0 ? `Resend code in ${wait}s` : "Resend code"}
        </Button>
        <Box>
          <Button type="submit" variant="contained" disabled={busy || code.length !== 6} sx={{ borderRadius: brand.pill, px: 4 }}>
            Verify
          </Button>
        </Box>
      </Stack>
    </Paper>
  );
}

export default function PortalVerifyPage() {
  return (
    <StepGuard allow={["verify_email"]}>
      <PortalLayout><VerifyForm /></PortalLayout>
    </StepGuard>
  );
}
