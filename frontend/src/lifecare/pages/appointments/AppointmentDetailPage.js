import React, { useEffect, useMemo, useState } from "react";
import { Link as RouterLink, useLocation, useNavigate, useParams } from "react-router-dom";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import Snackbar from "@mui/material/Snackbar";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import Divider from "@mui/material/Divider";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import EventRepeatIcon from "@mui/icons-material/EventRepeat";
import api from "../../api/client";
import useAsync from "../../hooks/useAsync";
import { PageHeader, StatusChip, EmptyState, ErrorAlert, LoadingBlock } from "../../components";
import EmailPatientButton from "../../components/appointments/EmailPatient";
import { fmtDate, fmtDateTime, fmtTime, statusLabel } from "../../utils/format";
import { OutcomeActions, RescheduleDialog } from "../../components/appointments";
import { ACTIVE_FOR_CHANGE, leadTimeLabel, listOf } from "../../components/appointments/apptUtils";
import AppointmentTimeline from "./components/AppointmentTimeline";
import AppointmentReminders from "./components/AppointmentReminders";
import { ColorTile, CardTitle, shortLabel, softPaperSx, ui } from "../reception/components/frontdeskUi";

function Field({ label, children }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" component="div">
        {label}
      </Typography>
      <Typography variant="body2" component="div" sx={{ fontWeight: 500, overflowWrap: "anywhere" }}>
        {children ?? "-"}
      </Typography>
    </Box>
  );
}

function Section({ title, children, action }) {
  return (
    <Paper elevation={0} sx={{ ...softPaperSx, p: { xs: 2, sm: 3 }, minWidth: 0 }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
        <CardTitle>{title}</CardTitle>
        {action}
      </Stack>
      {children}
    </Paper>
  );
}

export default function AppointmentDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [flash, setFlash] = useState("");
  const { data, error, loading, reload } = useAsync(() => api.get(`/appointments/${id}`), [id]);
  const [reasons, setReasons] = useState([]);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .get("/cancellation-reasons")
      .then((body) => alive && setReasons(listOf(body)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // One-shot success message passed via navigation state (e.g. after a reschedule); cleared so refresh/back do not repeat it.
  const flashFromNav = location.state?.flash;
  useEffect(() => {
    if (!flashFromNav) return;
    setFlash(flashFromNav);
    navigate(location.pathname, { replace: true, state: null });
  }, [flashFromNav, location.pathname, navigate]);

  // Ignore the previous appointment while a new id (e.g. after reschedule) is loading.
  const appt = data?.data && data.data._id === id ? data.data : null;
  const events = useMemo(() => appt?.events || [], [appt]);

  const onChanged = (updated) => {
    if (updated?._id && updated._id !== id) {
      const msg = `Rescheduled to ${fmtDate(updated.startAt)} ${fmtTime(updated.startAt)}${updated.refCode ? ` (${updated.refCode})` : ""}`;
      navigate(`/appointments/${updated._id}`, { state: { flash: msg } });
    } else {
      reload();
      setRefreshKey((k) => k + 1);
    }
  };

  const flashBar = (
    <Snackbar
      open={Boolean(flash)}
      autoHideDuration={6000}
      onClose={(_, why) => why !== "clickaway" && setFlash("")}
      anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
    >
      {flash ? (
        <Alert severity="success" variant="filled" onClose={() => setFlash("")} sx={{ width: "100%" }}>
          {flash}
        </Alert>
      ) : (
        <span />
      )}
    </Snackbar>
  );

  if (loading && !appt) {
    return (
      <Box>
        <PageHeader title="Appointment" />
        <LoadingBlock />
        {flashBar}
      </Box>
    );
  }

  if (error && !appt) {
    const back = (
      <Button startIcon={<ArrowBackIcon />} onClick={() => navigate(-1)}>
        Go back
      </Button>
    );
    return (
      <Box>
        <PageHeader title="Appointment" />
        {error.status === 403 ? (
          <EmptyState
            title="This appointment belongs to another clinic"
            message="You can only open appointments for the clinics you are assigned to. Ask an administrator if you need access."
            action={back}
          />
        ) : error.status === 404 ? (
          <EmptyState title="Appointment not found" message="It may have been removed or the link is wrong." action={back} />
        ) : (
          <ErrorAlert error={error} onRetry={reload} />
        )}
      </Box>
    );
  }

  if (!appt) return null;

  const durationMin =
    appt.service?.durationMin || Math.round((new Date(appt.endAt) - new Date(appt.startAt)) / 60000) || null;
  const reasonLabel = (code) => reasons.find((r) => r.code === code)?.label || code;
  const delayMin = appt.seenAt ? Math.round((new Date(appt.seenAt) - new Date(appt.startAt)) / 60000) : null;
  const canChange = ACTIVE_FOR_CHANGE.includes(appt.status);
  const isCancelled = appt.status === "cancelled" || appt.status === "late_cancelled";

  return (
    <Box>
      <PageHeader
        title={`Appointment ${appt.refCode || ""}`.trim()}
        subtitle={`${fmtDate(appt.startAt)} ${fmtTime(appt.startAt)} - ${appt.clinic?.name || ""}`}
        actions={
          <Stack direction="row" spacing={1.5} alignItems="center">
            <StatusChip status={appt.status} />
            <EmailPatientButton appointment={appt} />
            <Button startIcon={<ArrowBackIcon />} onClick={() => navigate(-1)}>
              Back
            </Button>
          </Stack>
        }
      />

      <Stack spacing={3}>
        {appt.needsReassignment && canChange && (
          <Alert
            severity="warning"
            action={
              appt.status === "booked" ? (
                <Button color="inherit" size="small" startIcon={<EventRepeatIcon />} onClick={() => setRescheduleOpen(true)}>
                  Reschedule
                </Button>
              ) : null
            }
          >
            <strong>Needs reassignment.</strong> {appt.reassignmentReason || "The provider's roster changed and this slot no longer fits."}
          </Alert>
        )}

        {/* Always mounted so the outcome snackbar survives the status change (e.g. to cancelled). */}
        <Paper elevation={0} sx={{ ...softPaperSx, backgroundImage: ui.softGradient, boxShadow: "none", p: { xs: 2.25, sm: 3 } }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap", mb: 2.5 }}>
            <ColorTile color={appt.service?.color} label={shortLabel(appt.service?.name)} size={56} />
            <Box sx={{ flex: "1 1 220px", minWidth: 0 }}>
              <Typography sx={{ fontWeight: 500, fontSize: { xs: "1.15rem", sm: "1.35rem" }, color: ui.ink, lineHeight: 1.3 }}>
                {appt.patient?.alias || appt.patient?.refCode || "Patient"}
                {appt.patient?.alias && appt.patient?.refCode ? (
                  <Typography component="span" sx={{ color: "text.secondary", fontSize: "0.95rem" }}>{` · ${appt.patient.refCode}`}</Typography>
                ) : null}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {appt.service?.name || "Service"} with {appt.provider?.displayName || "provider"}
              </Typography>
            </Box>
            <Box sx={{ textAlign: { xs: "left", sm: "right" } }}>
              <Typography sx={{ fontWeight: 600, fontSize: "1.35rem", color: ui.ink, lineHeight: 1.2 }}>
                {fmtTime(appt.startAt)}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {fmtDate(appt.startAt)}
              </Typography>
            </Box>
          </Box>
          <Typography variant="subtitle2" component="h2" sx={{ fontWeight: 600, mb: 1.25, color: ui.ink }}>
            Front desk actions
          </Typography>
          {!canChange && (
            <Typography variant="body2" color="text.secondary">
              This appointment is closed ({statusLabel(appt.status).toLowerCase()}). No further actions.
            </Typography>
          )}
          <OutcomeActions appointment={appt} onChanged={onChanged} size="medium" />
        </Paper>

        <Section title="Details">
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(3, minmax(0, 1fr))" },
              gap: 2,
            }}
          >
            <Field label="Date">{fmtDate(appt.startAt)}</Field>
            <Field label="Time">
              {fmtTime(appt.startAt)} - {fmtTime(appt.endAt)}
            </Field>
            <Field label="Duration">{durationMin ? `${durationMin} min` : "-"}</Field>
            <Field label="Clinic">{appt.clinic?.name}</Field>
            <Field label="Provider">{appt.provider?.displayName}</Field>
            <Field label="Service">
              <Stack direction="row" spacing={1} alignItems="center" component="span">
                {appt.service?.color && (
                  <Box component="span" sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: appt.service.color, flexShrink: 0 }} aria-hidden />
                )}
                <span>{appt.service?.name || "-"}</span>
              </Stack>
            </Field>
            <Field label="Patient">
              {appt.patient?._id ? (
                <Link component={RouterLink} to={`/patients/${appt.patient._id}`}>
                  {appt.patient.refCode}
                  {appt.patient.alias ? ` - ${appt.patient.alias}` : ""}
                </Link>
              ) : (
                appt.patient?.refCode
              )}
            </Field>
            <Field label="Booked at">
              {appt.bookedAt ? `${fmtDateTime(appt.bookedAt)} (${leadTimeLabel(appt.bookedAt, appt.startAt) === "Same day" ? "same day" : `${leadTimeLabel(appt.bookedAt, appt.startAt)} ahead`})` : "-"}
            </Field>
            <Field label="Reminder">
              {appt.reminderCoverage ? "Sent" : "Not sent yet"}
            </Field>
            <Field label="Arrived">{appt.arrivedAt ? fmtDateTime(appt.arrivedAt) : "-"}</Field>
            <Field label="Seen">
              {appt.seenAt
                ? `${fmtDateTime(appt.seenAt)}${delayMin != null ? ` (${delayMin > 0 ? `${delayMin} min after start` : "on time"})` : ""}`
                : "-"}
            </Field>
            {isCancelled && (
              <Field label={appt.status === "late_cancelled" ? "Late cancellation" : "Cancelled"}>
                {appt.cancelledAt ? fmtDateTime(appt.cancelledAt) : ""}
                {appt.cancelReasonCode ? ` - ${reasonLabel(appt.cancelReasonCode)}` : ""}
                {appt.cancelNote ? ` (${appt.cancelNote})` : ""}
              </Field>
            )}
            {appt.attendedOverrideReason && <Field label="Why marked attended early">{appt.attendedOverrideReason}</Field>}
            {appt.rescheduledFromId && (
              <Field label="Rescheduled from">
                <Link component={RouterLink} to={`/appointments/${appt.rescheduledFromId}`}>
                  Previous appointment
                </Link>
              </Field>
            )}
            {appt.rescheduledToId && (
              <Field label="Rescheduled to">
                <Link component={RouterLink} to={`/appointments/${appt.rescheduledToId}`}>
                  New appointment
                </Link>
              </Field>
            )}
          </Box>
          {appt.notes && (
            <>
              <Divider sx={{ my: 2 }} />
              <Field label="Notes">{appt.notes}</Field>
            </>
          )}
        </Section>

        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "repeat(2, minmax(0, 1fr))" }, gap: 3, alignItems: "start" }}>
          <Section title="Status history">
            <AppointmentTimeline events={events} reasonLabel={reasonLabel} />
          </Section>
          <Section title="Reminders">
            <AppointmentReminders appointmentId={appt._id} refreshKey={`${refreshKey}-${appt.status}`} />
          </Section>
        </Box>
      </Stack>

      <RescheduleDialog
        open={rescheduleOpen}
        appointment={appt}
        onClose={() => setRescheduleOpen(false)}
        onRescheduled={(updated) => {
          setRescheduleOpen(false);
          onChanged(updated);
        }}
      />
      {flashBar}
    </Box>
  );
}
