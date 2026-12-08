import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Paper, Stack, TextField, Typography,
} from "@mui/material";
import PortalLayout, { StepGuard } from "./PortalLayout";
import customerApi from "./customerApi";
import { useCustomer } from "./CustomerContext";
import { fmtDay, fmtTime, toYMD } from "./format";
import { brand } from "../theme";

function nextWeekday(d = new Date()) {
  const x = new Date(d);
  x.setDate(x.getDate() + 1);
  while (x.getDay() === 0 || x.getDay() === 6) x.setDate(x.getDate() + 1);
  return x;
}

function BookForm() {
  const { account } = useCustomer();
  const navigate = useNavigate();
  const [clinics, setClinics] = useState([]);
  const [clinicId, setClinicId] = useState(account.patient?.homeClinic?._id || "");
  const [services, setServices] = useState([]);
  const [serviceId, setServiceId] = useState("");
  const [providers, setProviders] = useState([]);
  const [providerId, setProviderId] = useState("");
  const [date, setDate] = useState(toYMD(nextWeekday()));
  const [slots, setSlots] = useState([]);
  const [slotMsg, setSlotMsg] = useState(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => { customerApi.clinics().then(setClinics).catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    setServices([]); setServiceId("");
    if (clinicId) customerApi.services(clinicId).then(setServices).catch((e) => setError(e.message));
  }, [clinicId]);
  useEffect(() => {
    setProviders([]); setProviderId("");
    if (clinicId && serviceId) customerApi.providers(clinicId, serviceId).then(setProviders).catch((e) => setError(e.message));
  }, [clinicId, serviceId]);

  const loadSlots = useCallback(async () => {
    if (!clinicId || !serviceId || !date) { setSlots([]); return; }
    setLoadingSlots(true); setSlotMsg(null);
    try {
      const res = await customerApi.slots({ clinicId, serviceId, date, providerId: providerId || undefined });
      setSlots(res.data);
      setSlotMsg(res.meta?.message || null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoadingSlots(false);
    }
  }, [clinicId, serviceId, date, providerId]);
  useEffect(() => { loadSlots(); }, [loadSlots]);

  const byProvider = useMemo(() => {
    const m = new Map();
    slots.forEach((s) => {
      if (!m.has(s.providerId)) m.set(s.providerId, { name: s.providerName, slots: [] });
      m.get(s.providerId).slots.push(s);
    });
    return [...m.values()];
  }, [slots]);

  const service = services.find((s) => s._id === serviceId);
  const clinic = clinics.find((c) => c._id === clinicId);

  const confirm = async () => {
    setBusy(true); setError(null);
    try {
      const appt = await customerApi.book({ clinicId, serviceId, providerId: picked.providerId, startAt: picked.startAt });
      navigate("/portal/appointments", { replace: true, state: { booked: appt } });
    } catch (e) {
      setPicked(null);
      setError(e.status === 409 ? "Sorry, someone has just booked that time. Please pick another one." : e.message);
      loadSlots();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper sx={{ p: { xs: 3, sm: 4.5 }, borderRadius: `${brand.radius + 4}px`, boxShadow: brand.cardShadow }}>
      <Typography variant="h4" sx={{ fontWeight: 400, letterSpacing: "-0.02em", mb: 1 }}>Book an appointment</Typography>
      <Typography sx={{ color: brand.inkSoft, mb: 3 }}>Pick a clinic, a service and a day, then choose a free time.</Typography>
      <Stack spacing={2.25}>
        <TextField select label="Clinic" value={clinicId} onChange={(e) => setClinicId(e.target.value)} fullWidth>
          {clinics.map((c) => <MenuItem key={c._id} value={c._id}>{c.name}</MenuItem>)}
        </TextField>
        <Box>
          <Typography variant="body2" sx={{ color: brand.inkSoft, mb: 1 }}>Service</Typography>
          <Stack direction="row" flexWrap="wrap" gap={1}>
            {services.map((s) => (
              <Chip key={s._id} label={`${s.name} - ${s.durationMin} min`} clickable onClick={() => setServiceId(s._id)}
                color={s._id === serviceId ? "primary" : "default"} variant={s._id === serviceId ? "filled" : "outlined"} />
            ))}
            {clinicId && !services.length && <Typography variant="body2" color="text.secondary">No services found.</Typography>}
          </Stack>
        </Box>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <TextField type="date" label="Day" value={date} onChange={(e) => setDate(e.target.value)}
            inputProps={{ min: toYMD(new Date()) }} InputLabelProps={{ shrink: true }} fullWidth />
          <TextField select label="Clinician" value={providerId} onChange={(e) => setProviderId(e.target.value)} fullWidth disabled={!serviceId}>
            <MenuItem value="">Any clinician</MenuItem>
            {providers.map((p) => <MenuItem key={p._id} value={p._id}>{p.displayName}</MenuItem>)}
          </TextField>
        </Stack>
        {serviceId && (
          <Box>
            <Typography variant="body2" sx={{ color: brand.inkSoft, mb: 1 }}>Free times on {fmtDay(`${date}T12:00:00`)}</Typography>
            {loadingSlots ? <CircularProgress size={24} /> : byProvider.length ? (
              <Stack spacing={1.5}>
                {byProvider.map((g) => (
                  <Box key={g.name}>
                    <Typography sx={{ fontWeight: 500, mb: 0.75 }}>{g.name} <Typography component="span" variant="caption" color="text.secondary">({g.slots.length} free)</Typography></Typography>
                    <Stack direction="row" flexWrap="wrap" gap={1}>
                      {g.slots.slice(0, 24).map((s) => (
                        <Chip key={s.startAt} label={fmtTime(s.startAt)} clickable onClick={() => setPicked(s)} variant="outlined"
                          sx={{ minWidth: 72, borderRadius: "12px" }} />
                      ))}
                    </Stack>
                  </Box>
                ))}
              </Stack>
            ) : <Alert severity="info">{slotMsg || "No free times on this day. Try another day."}</Alert>}
          </Box>
        )}
      </Stack>
      {error && <Alert severity="error" sx={{ mt: 2.5 }}>{error}</Alert>}
      <Stack direction="row" justifyContent="flex-start" sx={{ mt: 3 }}>
        <Button onClick={() => navigate("/portal/home")}>Back</Button>
      </Stack>

      <Dialog open={!!picked} onClose={() => !busy && setPicked(null)} fullWidth maxWidth="xs">
        <DialogTitle>Confirm your booking</DialogTitle>
        {picked && (
          <DialogContent>
            <Typography><b>{service?.name}</b> with {picked.providerName}</Typography>
            <Typography>{fmtDay(picked.startAt)}, {fmtTime(picked.startAt)} - {fmtTime(picked.endAt)}</Typography>
            <Typography color="text.secondary">{clinic?.name}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>The time is held for you only when you confirm.</Typography>
          </DialogContent>
        )}
        <DialogActions>
          <Button onClick={() => setPicked(null)} disabled={busy}>Back</Button>
          <Button variant="contained" onClick={confirm} disabled={busy} sx={{ borderRadius: brand.pill }}>Confirm booking</Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}

export default function PortalBookPage() {
  return (
    <StepGuard allow={["done"]}>
      <PortalLayout maxWidth="md"><BookForm /></PortalLayout>
    </StepGuard>
  );
}
