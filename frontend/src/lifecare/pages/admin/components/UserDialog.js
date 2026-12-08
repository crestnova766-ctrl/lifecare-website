import React, { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Alert from "@mui/material/Alert";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import api from "../../../api/client";
import FormDialog from "./FormDialog";
import EntityMultiSelect from "./EntityMultiSelect";
import PasswordRules, { passwordMeetsRules } from "../../profile/components/PasswordRules";
import { ROLE_OPTIONS, fieldError, idOf, idsOf } from "./formUtils";

const EMPTY = { name: "", email: "", role: "Receptionist", clinicIds: [], providerId: "", phone: "", jobTitle: "", password: "", sendWelcomeEmail: true };

// Create or edit a staff account. `user` null = create.
export default function UserDialog({ open, user, isSelf = false, clinics = [], providers = [], onClose, onSaved }) {
  const isEdit = Boolean(user);
  const [form, setForm] = useState(EMPTY);
  const [localErrors, setLocalErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setLocalErrors({});
    setForm(user ? {
      name: user.name || "",
      email: user.email || "",
      role: user.role || "Receptionist",
      // Admin DTOs list every clinic in `clinics` but keep clinicIds empty: edit the stored ids only.
      clinicIds: idsOf(user.clinicIds),
      providerId: user.providerId ? idOf(user.providerId) : user.provider ? idOf(user.provider) : "",
      phone: user.phone || "",
      jobTitle: user.jobTitle || "",
      password: "",
      sendWelcomeEmail: false,
    } : EMPTY);
  }, [open, user]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const onProviderChange = (e) => {
    const providerId = e.target.value;
    const p = providers.find((x) => idOf(x) === providerId);
    setForm((f) => ({
      ...f,
      providerId,
      // A provider account usually works at the provider's clinics: prefill when nothing is chosen yet.
      clinicIds: f.clinicIds.length || !p ? f.clinicIds : idsOf(p.clinicIds || p.clinics),
    }));
  };

  const validate = () => {
    const errs = {};
    if (form.name.trim().length < 2) errs.name = "Enter the full name (at least 2 characters)";
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) errs.email = "Enter a valid email address";
    if (!form.role) errs.role = "Choose a role";
    if ((form.role === "ClinicManager" || form.role === "Receptionist") && form.clinicIds.length === 0) {
      errs.clinicIds = "Assign at least one clinic";
    }
    if (form.role === "Provider" && !form.providerId) errs.providerId = "A provider account must be linked to a provider";
    if (form.phone && !/^[0-9+\-() ]*$/.test(form.phone)) errs.phone = "Use digits, spaces, +, - or ()";
    // With a welcome email the password is optional (the user sets their own from the link); if typed it must meet the rules.
    const passwordNeeded = !form.sendWelcomeEmail || form.password.length > 0;
    if (!isEdit && passwordNeeded && !passwordMeetsRules(form.password)) errs.password = "Password does not meet the rules below";
    setLocalErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const onSubmit = async () => {
    setError(null);
    if (!validate()) return;
    const body = {
      name: form.name.trim(),
      clinicIds: form.clinicIds,
      phone: form.phone.trim(),
      jobTitle: form.jobTitle.trim(),
    };
    if (!isEdit) body.email = form.email.trim().toLowerCase();
    if (!isSelf) body.role = form.role;
    if (form.role === "Provider") body.providerId = form.providerId;
    else if (isEdit && (user.providerId || user.provider)) body.providerId = null;
    if (!isEdit) {
      body.sendWelcomeEmail = Boolean(form.sendWelcomeEmail);
      if (form.password) body.password = form.password;
    }
    setSaving(true);
    try {
      const res = isEdit ? await api.patch(`/users/${idOf(user)}`, body) : await api.post("/users", body);
      onSaved(res?.data, isEdit, res?.meta);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const err = (k) => localErrors[k] || fieldError(error, k);
  const activeProviders = providers.filter((p) => p.isActive !== false || idOf(p) === form.providerId);

  return (
    <FormDialog
      open={open}
      title={isEdit ? `Edit ${user?.name || "user"}` : "New user"}
      onClose={onClose}
      onSubmit={onSubmit}
      saving={saving}
      error={error}
      submitText={isEdit ? "Save changes" : "Create user"}
    >
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
        <TextField label="Full name" required value={form.name} onChange={set("name")} autoFocus
          error={Boolean(err("name"))} helperText={err("name") || " "} />
        <TextField label="Email" type="email" required value={form.email} onChange={set("email")} autoComplete="off"
          disabled={isEdit} error={Boolean(err("email"))}
          helperText={err("email") || (isEdit ? "The sign-in email cannot be changed" : " ")} />
        <TextField select label="Role" required value={form.role} onChange={set("role")} disabled={isSelf}
          error={Boolean(err("role"))} helperText={err("role") || (isSelf ? "You cannot change your own role" : " ")}>
          {ROLE_OPTIONS.map((r) => <MenuItem key={r.value} value={r.value}>{r.label}</MenuItem>)}
        </TextField>
        <TextField label="Job title" value={form.jobTitle} onChange={set("jobTitle")}
          error={Boolean(err("jobTitle"))} helperText={err("jobTitle") || " "} />
        <TextField label="Phone" value={form.phone} onChange={set("phone")}
          error={Boolean(err("phone"))} helperText={err("phone") || " "} />
        {form.role === "Provider" ? (
          <TextField select label="Linked provider" required value={form.providerId} onChange={onProviderChange}
            slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
            error={Boolean(err("providerId"))}
            helperText={err("providerId") || (activeProviders.length ? "The provider (clinician) this account belongs to" : "No providers yet: add one under Clinics and services")}>
            <MenuItem value=""><em>Choose a provider</em></MenuItem>
            {activeProviders.map((p) => {
              const linkedElsewhere = p.userId && idOf(p.userId) !== idOf(user);
              return (
                <MenuItem key={idOf(p)} value={idOf(p)}>
                  {p.displayName}{p.code ? ` (${p.code})` : ""}{linkedElsewhere ? " - already linked" : ""}
                </MenuItem>
              );
            })}
          </TextField>
        ) : <Box sx={{ display: { xs: "none", sm: "block" } }} />}
      </Box>

      <EntityMultiSelect
        label={form.role === "Admin" ? "Clinics (optional for Admin)" : "Clinics"}
        required={form.role === "ClinicManager" || form.role === "Receptionist"}
        options={clinics}
        value={form.clinicIds}
        onChange={(ids) => setForm((f) => ({ ...f, clinicIds: ids }))}
        error={err("clinicIds")}
        helperText={form.role === "Admin" ? "Admins can access every clinic" : "The user only sees data for these clinics"}
      />

      {!isEdit && (
        <Box sx={{ display: "grid", gap: 1 }}>
          <Box sx={{ p: 1.5, borderRadius: "14px", bgcolor: "action.hover" }}>
            <FormControlLabel
              control={
                <Switch
                  checked={form.sendWelcomeEmail}
                  onChange={(e) => setForm((f) => ({ ...f, sendWelcomeEmail: e.target.checked }))}
                />
              }
              label="Send welcome email with a set-password link"
            />
            <Typography variant="caption" color="text.secondary" component="p" sx={{ ml: { xs: 0, sm: 6 } }}>
              {form.sendWelcomeEmail
                ? "The email has a link (valid 72 hours) to choose a password. Passwords are never emailed."
                : "No email is sent. Give the user the initial password yourself, securely."}
            </Typography>
          </Box>
          <TextField label={form.sendWelcomeEmail ? "Initial password (optional)" : "Initial password"} type="password"
            required={!form.sendWelcomeEmail} value={form.password} onChange={set("password")}
            autoComplete="new-password" error={Boolean(err("password"))}
            helperText={err("password") || (form.sendWelcomeEmail
              ? "Leave blank: the user sets their own password from the email"
              : "Share it with the user securely; they can change it from their profile")} />
          {(!form.sendWelcomeEmail || form.password) && <PasswordRules password={form.password} />}
        </Box>
      )}
      {isEdit && (
        <Alert severity="info" variant="outlined">
          To change this user&apos;s password use &quot;Reset password&quot;. Activation is managed from the users table.
        </Alert>
      )}
    </FormDialog>
  );
}
