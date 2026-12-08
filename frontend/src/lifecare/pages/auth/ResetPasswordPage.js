import React, { useState } from "react";
import { Link as RouterLink, useParams } from "react-router-dom";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Alert from "@mui/material/Alert";
import Link from "@mui/material/Link";
import CircularProgress from "@mui/material/CircularProgress";
import api from "../../api/client";
import { ErrorAlert } from "../../components";
import AuthCardLayout from "../profile/components/AuthCardLayout";
import PasswordRules, { passwordMeetsRules } from "../profile/components/PasswordRules";
import { fieldError } from "../admin/components/formUtils";

export default function ResetPasswordPage() {
  const { token } = useParams();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  const rulesOk = passwordMeetsRules(password);
  const matches = password === confirm;

  const onSubmit = async (e) => {
    e.preventDefault();
    setTouched(true);
    setError(null);
    if (!rulesOk || !matches) return;
    setSubmitting(true);
    try {
      await api.post(`/auth/reset-password/${encodeURIComponent(token || "")}`, { password });
      setDone(true);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <AuthCardLayout title="Password updated" subtitle="Your new password is active.">
        <Box sx={{ display: "grid", gap: 2 }}>
          <Alert severity="success" role="status">
            Your password has been reset. Sign in with your new password.
          </Alert>
          <Button component={RouterLink} to="/login" variant="contained" size="large">
            Go to sign in
          </Button>
        </Box>
      </AuthCardLayout>
    );
  }

  const pwError = fieldError(error, "password") || (touched && !rulesOk ? "Password does not meet the rules below" : "");
  const confirmError = touched && confirm && !matches ? "Passwords do not match" : touched && !confirm ? "Confirm your new password" : "";
  const linkInvalid = error && !fieldError(error, "password");

  return (
    <AuthCardLayout title="Choose a new password" subtitle="Reset links are valid for 30 minutes and can be used once.">
      <Box component="form" noValidate onSubmit={onSubmit} sx={{ display: "grid", gap: 2 }}>
        {linkInvalid && (
          <Box sx={{ display: "grid", gap: 1 }}>
            <ErrorAlert error={error} sx={{ mb: 0 }} />
            <Link component={RouterLink} to="/forgot-password" variant="body2">
              Request a new reset link
            </Link>
          </Box>
        )}
        <TextField
          label="New password"
          type="password"
          name="new-password"
          autoComplete="new-password"
          autoFocus
          required
          fullWidth
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={Boolean(pwError)}
          helperText={pwError || " "}
        />
        <TextField
          label="Confirm new password"
          type="password"
          name="confirm-password"
          autoComplete="new-password"
          required
          fullWidth
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={Boolean(confirmError)}
          helperText={confirmError || " "}
        />
        <PasswordRules password={password} confirm={confirm} />
        <Button
          type="submit"
          variant="contained"
          size="large"
          disabled={submitting}
          startIcon={submitting ? <CircularProgress size={18} color="inherit" /> : null}
        >
          {submitting ? "Saving..." : "Set new password"}
        </Button>
        <Box sx={{ textAlign: "center" }}>
          <Link component={RouterLink} to="/login" variant="body2">
            Back to sign in
          </Link>
        </Box>
      </Box>
    </AuthCardLayout>
  );
}
