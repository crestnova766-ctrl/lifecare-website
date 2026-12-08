import React, { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import CardHeader from "@mui/material/CardHeader";
import TextField from "@mui/material/TextField";
import Alert from "@mui/material/Alert";
import CircularProgress from "@mui/material/CircularProgress";
import api from "../../../api/client";
import { ErrorAlert } from "../../../components";
import PasswordRules, { passwordMeetsRules } from "./PasswordRules";
import { fieldError } from "../../admin/components/formUtils";
import { darkPillSx, softCardSx, tokens } from "../../../components/notifications/notificationUtils";

const headerSx = {
  px: { xs: 2, sm: 3 },
  pt: { xs: 2, sm: 3 },
  pb: 0,
  "& .MuiCardHeader-title": { fontWeight: 600, fontSize: "1.1rem", color: tokens.ink },
};
const contentSx = { px: { xs: 2, sm: 3 }, pb: { xs: 2, sm: 3 } };

// "Edit profile": name, phone and job title -> PATCH /auth/me, then refresh the signed-in user.
export function EditProfileForm({ user, onSaved }) {
  const [form, setForm] = useState({ name: "", phone: "", jobTitle: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [localErrors, setLocalErrors] = useState({});
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setForm({ name: user?.name || "", phone: user?.phone || "", jobTitle: user?.jobTitle || "" });
  }, [user?.name, user?.phone, user?.jobTitle]);

  const set = (key) => (e) => {
    setSaved(false);
    setForm((f) => ({ ...f, [key]: e.target.value }));
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const errs = {};
    if (form.name.trim().length < 2) errs.name = "Name is too short";
    if (form.phone && !/^[0-9+\-() ]*$/.test(form.phone)) errs.phone = "Use digits, spaces, +, - or ()";
    setLocalErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      await api.patch("/auth/me", { name: form.name.trim(), phone: form.phone.trim(), jobTitle: form.jobTitle.trim() });
      if (onSaved) await onSaved();
      setSaved(true);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const err = (k) => localErrors[k] || fieldError(error, k);

  return (
    <Card sx={{ ...softCardSx, height: "100%" }}>
      <CardHeader title="Edit profile" subheader="Your name and contact details shown to colleagues" sx={headerSx} />
      <CardContent sx={contentSx}>
        <Box component="form" noValidate onSubmit={onSubmit} sx={{ display: "grid", gap: 2 }}>
          {error && <ErrorAlert error={error} sx={{ mb: 0 }} />}
          {saved && <Alert severity="success" role="status">Profile saved.</Alert>}
          <TextField label="Full name" name="name" autoComplete="name" required fullWidth value={form.name}
            onChange={set("name")} error={Boolean(err("name"))} helperText={err("name") || " "} />
          <TextField label="Phone" name="phone" autoComplete="tel" fullWidth value={form.phone}
            onChange={set("phone")} error={Boolean(err("phone"))} helperText={err("phone") || "Work phone or extension"} />
          <TextField label="Job title" name="jobTitle" autoComplete="organization-title" fullWidth value={form.jobTitle}
            onChange={set("jobTitle")} error={Boolean(err("jobTitle"))} helperText={err("jobTitle") || " "} />
          <Box>
            <Button type="submit" variant="contained" disabled={saving} sx={darkPillSx}
              startIcon={saving ? <CircularProgress size={18} color="inherit" /> : null}>
              {saving ? "Saving..." : "Save profile"}
            </Button>
          </Box>
        </Box>
      </CardContent>
    </Card>
  );
}

// "Change password": current + new + confirm -> POST /auth/change-password.
export function ChangePasswordForm({ onChanged }) {
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  const set = (key) => (e) => {
    setDone(false);
    setForm((f) => ({ ...f, [key]: e.target.value }));
  };

  const rulesOk = passwordMeetsRules(form.newPassword);
  const matches = form.newPassword === form.confirm;

  const onSubmit = async (e) => {
    e.preventDefault();
    setTouched(true);
    setError(null);
    setDone(false);
    if (!form.currentPassword || !rulesOk || !matches) return;
    setSaving(true);
    try {
      await api.post("/auth/change-password", { currentPassword: form.currentPassword, newPassword: form.newPassword });
      setForm({ currentPassword: "", newPassword: "", confirm: "" });
      setTouched(false);
      setDone(true);
      if (onChanged) await onChanged();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const currentErr = fieldError(error, "currentPassword") || (touched && !form.currentPassword ? "Enter your current password" : "");
  const newErr = fieldError(error, "newPassword") || (touched && !rulesOk ? "Password does not meet the rules below" : "");
  const confirmErr = touched && !matches ? "Passwords do not match" : "";
  const showGeneral = error && !fieldError(error, "currentPassword") && !fieldError(error, "newPassword");

  return (
    <Card sx={{ ...softCardSx, height: "100%" }}>
      <CardHeader title="Change password" subheader="Use at least 8 characters with a letter and a number" sx={headerSx} />
      <CardContent sx={contentSx}>
        <Box component="form" noValidate onSubmit={onSubmit} sx={{ display: "grid", gap: 2 }}>
          {showGeneral && <ErrorAlert error={error} sx={{ mb: 0 }} />}
          {done && <Alert severity="success" role="status">Password changed.</Alert>}
          <TextField label="Current password" type="password" name="current-password" autoComplete="current-password"
            required fullWidth value={form.currentPassword} onChange={set("currentPassword")}
            error={Boolean(currentErr)} helperText={currentErr || " "} />
          <TextField label="New password" type="password" name="new-password" autoComplete="new-password"
            required fullWidth value={form.newPassword} onChange={set("newPassword")}
            error={Boolean(newErr)} helperText={newErr || " "} />
          <TextField label="Confirm new password" type="password" name="confirm-password" autoComplete="new-password"
            required fullWidth value={form.confirm} onChange={set("confirm")}
            error={Boolean(confirmErr)} helperText={confirmErr || " "} />
          <PasswordRules password={form.newPassword} confirm={form.confirm} />
          <Box>
            <Button type="submit" variant="contained" disabled={saving} sx={darkPillSx}
              startIcon={saving ? <CircularProgress size={18} color="inherit" /> : null}>
              {saving ? "Updating..." : "Change password"}
            </Button>
          </Box>
        </Box>
      </CardContent>
    </Card>
  );
}
