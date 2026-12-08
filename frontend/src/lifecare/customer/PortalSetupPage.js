import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Paper, Stack, Switch, TextField, Typography,
} from "@mui/material";
import PortalLayout, { StepGuard } from "./PortalLayout";
import customerApi from "./customerApi";
import { useCustomer } from "./CustomerContext";
import { brand } from "../theme";

// "Ana Lima" -> "Ana L." : a short alias, not a full legal name.
function suggestAlias(name = "") {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

function SetupForm() {
  const { account, setAccount } = useCustomer();
  const navigate = useNavigate();
  const editing = account.nextStep === "done";
  const [clinics, setClinics] = useState([]);
  const [alias, setAlias] = useState(account.patient?.alias || suggestAlias(account.name));
  const [homeClinicId, setHomeClinicId] = useState(account.patient?.homeClinic?._id || "");
  const [reminderOptIn, setReminderOptIn] = useState(account.patient ? account.patient.reminderOptIn : true);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [fields, setFields] = useState({});

  useEffect(() => {
    customerApi.clinics().then(setClinics).catch((err) => setError(err.message));
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null); setFields({});
    try {
      const acc = await customerApi.saveProfile({ alias, homeClinicId, reminderOptIn, consent: editing ? undefined : consent });
      setAccount(acc);
      navigate("/portal/home", { replace: true });
    } catch (err) {
      setError(err.message);
      setFields(err.fields || {});
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper component="form" onSubmit={submit} sx={{ p: { xs: 3, sm: 4.5 }, borderRadius: `${brand.radius + 4}px`, boxShadow: brand.cardShadow }}>
      <Typography variant="h4" sx={{ fontWeight: 400, letterSpacing: "-0.02em", mb: 1 }}>
        {editing ? "Your details" : "Finish setting up"}
      </Typography>
      <Typography sx={{ color: brand.inkSoft, mb: 3 }}>
        {editing ? "Update how the clinic sees you." : "Your email is confirmed. Choose how the clinic will see you."}
      </Typography>
      <Stack spacing={2.5}>
        <TextField
          label="Display name"
          helperText={fields.alias || "A short name such as \"Ana L.\" is enough."}
          error={!!fields.alias}
          value={alias}
          onChange={(e) => setAlias(e.target.value)}
          inputProps={{ maxLength: 40 }}
          required
          fullWidth
        />
        <TextField
          select
          label="Home clinic"
          value={homeClinicId}
          onChange={(e) => setHomeClinicId(e.target.value)}
          error={!!fields.homeClinicId}
          helperText={fields.homeClinicId || " "}
          required
          fullWidth
        >
          {clinics.map((c) => (
            <MenuItem key={c._id} value={c._id}>{c.name}{c.address ? ` - ${c.address}` : ""}</MenuItem>
          ))}
        </TextField>
        <FormControlLabel
          control={<Switch checked={reminderOptIn} onChange={(e) => setReminderOptIn(e.target.checked)} />}
          label="Send me appointment reminders"
        />
        {!editing && (
          <Box sx={{ p: 2, borderRadius: "14px", bgcolor: brand.surfaceMuted, border: `1px solid ${brand.line}` }}>
            <Typography variant="body2" sx={{ color: brand.inkSoft, mb: 1, lineHeight: 1.6 }}>
              <b>Privacy notice.</b> LifeCare stores your Google account ID, name, email address, display name, home clinic and
              reminder choice to manage your appointments. No medical information is collected. You can ask the clinic to
              delete your account at any time.
            </Typography>
            <FormControlLabel
              control={<Checkbox checked={consent} onChange={(e) => setConsent(e.target.checked)} />}
              label="I have read and accept the privacy notice"
            />
            {fields.consent && <Typography variant="caption" color="error">{fields.consent}</Typography>}
          </Box>
        )}
      </Stack>
      {error && <Alert severity="error" sx={{ mt: 2.5 }}>{error}</Alert>}
      <Stack direction="row" spacing={1.5} justifyContent="flex-end" sx={{ mt: 3 }}>
        {editing && <Button onClick={() => navigate("/portal/home")}>Cancel</Button>}
        <Button type="submit" variant="contained" disabled={busy || !alias.trim() || !homeClinicId || (!editing && !consent)}
          sx={{ borderRadius: brand.pill, px: 4 }}>
          {editing ? "Save" : "Finish"}
        </Button>
      </Stack>
    </Paper>
  );
}

export default function PortalSetupPage() {
  return (
    <StepGuard allow={["complete_profile", "done"]}>
      <PortalLayout><SetupForm /></PortalLayout>
    </StepGuard>
  );
}
