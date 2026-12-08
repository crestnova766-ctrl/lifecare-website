import React, { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Paper, Stack, Typography,
} from "@mui/material";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import PortalLayout, { StepGuard } from "./PortalLayout";
import customerApi from "./customerApi";
import { fmtDay, fmtTime, STATUS_LABEL } from "./format";
import { brand } from "../theme";

export function AppointmentCard({ a, onCancel }) {
  const active = ["booked", "checked_in"].includes(a.status);
  return (
    <Paper variant="outlined" sx={{ p: 2.25, borderRadius: "16px", borderColor: brand.line }}>
      <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={1.5}>
        <Box>
          <Typography sx={{ fontWeight: 600 }}>{fmtDay(a.startAt)}, {fmtTime(a.startAt)}</Typography>
          <Typography>{a.service?.name} with {a.provider?.displayName}</Typography>
          <Typography variant="body2" color="text.secondary">{a.clinic?.name} - {a.refCode}</Typography>
        </Box>
        <Stack direction="row" spacing={1} alignItems="center">
          <Chip size="small" label={STATUS_LABEL[a.status] || a.status}
            sx={{ bgcolor: active ? brand.accentSoft : brand.surfaceMuted, color: active ? brand.accentDark : brand.inkSoft }} />
          {a.canCancel && onCancel && (
            <Button size="small" color="error" variant="outlined" onClick={() => onCancel(a)} sx={{ borderRadius: brand.pill }}>Cancel</Button>
          )}
        </Stack>
      </Stack>
    </Paper>
  );
}

function Appointments() {
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [toCancel, setToCancel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(location.state?.booked ? `Booked: ${fmtDay(location.state.booked.startAt)} at ${fmtTime(location.state.booked.startAt)}.` : null);

  const load = useCallback(() => customerApi.appointments().then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const cancel = async () => {
    setBusy(true); setError(null);
    try {
      const a = await customerApi.cancel(toCancel._id);
      setNotice(a.status === "late_cancelled"
        ? "Cancelled. This was inside the clinic's late-cancellation window, so it is recorded as a late cancellation."
        : "Cancelled. The time is free for someone else.");
      setToCancel(null);
      load();
    } catch (e) {
      setError(e.message);
      setToCancel(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper sx={{ p: { xs: 3, sm: 4.5 }, borderRadius: `${brand.radius + 4}px`, boxShadow: brand.cardShadow }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2.5 }}>
        <Typography variant="h4" sx={{ fontWeight: 400, letterSpacing: "-0.02em" }}>My appointments</Typography>
        <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => navigate("/portal/book")} sx={{ borderRadius: brand.pill }}>Book</Button>
      </Stack>
      {notice && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {!data ? <CircularProgress size={28} /> : (
        <Stack spacing={3}>
          <Box>
            <Typography variant="overline" sx={{ color: brand.inkSoft }}>Upcoming</Typography>
            <Stack spacing={1.25} sx={{ mt: 1 }}>
              {data.upcoming.length ? data.upcoming.map((a) => <AppointmentCard key={a._id} a={a} onCancel={setToCancel} />)
                : <Typography color="text.secondary">No upcoming appointments.</Typography>}
            </Stack>
          </Box>
          {data.past.length > 0 && (
            <Box>
              <Typography variant="overline" sx={{ color: brand.inkSoft }}>Past and cancelled</Typography>
              <Stack spacing={1.25} sx={{ mt: 1 }}>
                {data.past.map((a) => <AppointmentCard key={a._id} a={a} />)}
              </Stack>
            </Box>
          )}
        </Stack>
      )}
      <Stack direction="row" sx={{ mt: 3 }}><Button onClick={() => navigate("/portal/home")}>Back</Button></Stack>

      <Dialog open={!!toCancel} onClose={() => !busy && setToCancel(null)} fullWidth maxWidth="xs">
        <DialogTitle>Cancel this appointment?</DialogTitle>
        {toCancel && (
          <DialogContent>
            <Typography>{toCancel.service?.name} with {toCancel.provider?.displayName}</Typography>
            <Typography>{fmtDay(toCancel.startAt)}, {fmtTime(toCancel.startAt)}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
              Cancelling close to the time may be recorded as a late cancellation under the clinic's policy.
            </Typography>
          </DialogContent>
        )}
        <DialogActions>
          <Button onClick={() => setToCancel(null)} disabled={busy}>Keep it</Button>
          <Button color="error" variant="contained" onClick={cancel} disabled={busy} sx={{ borderRadius: brand.pill }}>Cancel appointment</Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}

export default function PortalAppointmentsPage() {
  return (
    <StepGuard allow={["done"]}>
      <PortalLayout maxWidth="md"><Appointments /></PortalLayout>
    </StepGuard>
  );
}
