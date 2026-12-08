import React, { useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Alert from "@mui/material/Alert";
import AlertTitle from "@mui/material/AlertTitle";
import Link from "@mui/material/Link";
import CircularProgress from "@mui/material/CircularProgress";
import api from "../../api/client";
import { ErrorAlert } from "../../components";
import AuthCardLayout from "../profile/components/AuthCardLayout";
import { fieldError } from "../admin/components/formUtils";

// Turn the absolute dev reset URL into an in-app path so it works whatever host the API thinks the client is on.
function resetPathFrom(url) {
  if (!url) return null;
  const idx = url.indexOf("/reset-password/");
  return idx >= 0 ? url.slice(idx) : null;
}

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [localError, setLocalError] = useState("");
  const [result, setResult] = useState(null);

  const onSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setResult(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setLocalError("Enter a valid email address");
      return;
    }
    setLocalError("");
    setSubmitting(true);
    try {
      const body = await api.post("/auth/forgot-password", { email: email.trim() });
      setResult(body?.data || {});
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const devPath = resetPathFrom(result?.devResetUrl);
  const emailError = localError || fieldError(error, "email");

  return (
    <AuthCardLayout
      title="Forgot your password?"
      subtitle="Enter your staff email address. If it belongs to an active account, a reset link is issued."
    >
      {result ? (
        <Box sx={{ display: "grid", gap: 2 }}>
          <Alert severity="success" role="status">
            {result.message || "If that email belongs to an active account, a reset link has been issued."}
          </Alert>
          {devPath && (
            <Alert severity="info">
              <AlertTitle>Simulated email</AlertTitle>
              No real email is sent in this environment.{" "}
              <Link component={RouterLink} to={devPath} sx={{ fontWeight: 600 }}>
                Simulated email - open reset link
              </Link>
            </Alert>
          )}
          <Button component={RouterLink} to="/login" variant="outlined">
            Back to sign in
          </Button>
        </Box>
      ) : (
        <Box component="form" noValidate onSubmit={onSubmit} sx={{ display: "grid", gap: 2 }}>
          {error && !fieldError(error, "email") && <ErrorAlert error={error} sx={{ mb: 0 }} />}
          <TextField
            label="Email address"
            type="email"
            name="email"
            autoComplete="email"
            autoFocus
            required
            fullWidth
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={Boolean(emailError)}
            helperText={emailError || " "}
          />
          <Button
            type="submit"
            variant="contained"
            size="large"
            disabled={submitting}
            startIcon={submitting ? <CircularProgress size={18} color="inherit" /> : null}
          >
            {submitting ? "Sending..." : "Send reset link"}
          </Button>
          <Box sx={{ textAlign: "center" }}>
            <Link component={RouterLink} to="/login" variant="body2">
              Back to sign in
            </Link>
          </Box>
        </Box>
      )}
    </AuthCardLayout>
  );
}
