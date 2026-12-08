import React, { useEffect, useState } from "react";
import TextField from "@mui/material/TextField";
import Alert from "@mui/material/Alert";
import api from "../../../api/client";
import FormDialog from "./FormDialog";
import PasswordRules, { passwordMeetsRules } from "../../profile/components/PasswordRules";
import { fieldError, idOf } from "./formUtils";

// Admin sets a temporary password; the API flags the account so the user must change it.
export default function AdminResetPasswordDialog({ open, user, onClose, onSaved }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) { setPassword(""); setConfirm(""); setTouched(false); setError(null); }
  }, [open]);

  const rulesOk = passwordMeetsRules(password);
  const matches = password === confirm;

  const onSubmit = async () => {
    setTouched(true);
    setError(null);
    if (!rulesOk || !matches) return;
    setSaving(true);
    try {
      await api.post(`/users/${idOf(user)}/reset-password`, { password });
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const pwErr = fieldError(error, "password") || (touched && !rulesOk ? "Password does not meet the rules below" : "");
  const confirmErr = touched && !matches ? "Passwords do not match" : "";

  return (
    <FormDialog open={open} title={`Reset password${user ? ` for ${user.name}` : ""}`} onClose={onClose}
      onSubmit={onSubmit} saving={saving} error={error && !fieldError(error, "password") ? error : null} submitText="Reset password">
      <Alert severity="info" variant="outlined">
        The user will be asked to choose a new password after signing in with this temporary one. They also get an email
        saying their password was reset; the password itself is never emailed, so share it with them securely.
      </Alert>
      <TextField label="Temporary password" type="password" required autoFocus autoComplete="new-password"
        value={password} onChange={(e) => setPassword(e.target.value)}
        error={Boolean(pwErr)} helperText={pwErr || " "} />
      <TextField label="Confirm temporary password" type="password" required autoComplete="new-password"
        value={confirm} onChange={(e) => setConfirm(e.target.value)}
        error={Boolean(confirmErr)} helperText={confirmErr || " "} />
      <PasswordRules password={password} confirm={confirm} />
    </FormDialog>
  );
}
