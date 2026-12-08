import React, { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Snackbar from "@mui/material/Snackbar";
import EditIcon from "@mui/icons-material/Edit";
import EventAvailableIcon from "@mui/icons-material/EventAvailable";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import api from "../../api/client";
import useAsync from "../../hooks/useAsync";
import { PageHeader, EmptyState, ErrorAlert, LoadingBlock, AppointmentTable } from "../../components";
import { fmtDateTime } from "../../utils/format";
import { CHANNEL_LABELS } from "../../components/appointments/apptUtils";
import { FICTIONAL_NOTICE, PatientFormDialog } from "./components/PatientForm";
import { CardTitle, ColorTile, MiniStat, darkPillSx, lightPillSx, softPaperSx, ui } from "../reception/components/frontdeskUi";

function Field({ label, children }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" component="div">
        {label}
      </Typography>
      <Typography variant="body2" component="div" sx={{ fontWeight: 500, overflowWrap: "anywhere" }}>
        {children || "-"}
      </Typography>
    </Box>
  );
}

const COUNTED = ["attended", "no_show", "cancelled", "late_cancelled"];

export default function PatientDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useAsync(() => api.get(`/patients/${id}`), [id]);
  const [editOpen, setEditOpen] = useState(false);
  const [toast, setToast] = useState("");

  const patient = data?.data || null;

  if (loading && !patient) {
    return (
      <Box>
        <PageHeader title="Patient" />
        <LoadingBlock />
      </Box>
    );
  }
  if (error && !patient) {
    const back = (
      <Button startIcon={<ArrowBackIcon />} onClick={() => navigate("/patients")}>
        All patients
      </Button>
    );
    return (
      <Box>
        <PageHeader title="Patient" />
        {error.status === 404 ? (
          <EmptyState title="Patient not found" message="The reference may have been removed or the link is wrong." action={back} />
        ) : error.status === 403 ? (
          <EmptyState title="Not available" message="Your role cannot view patient records." action={back} />
        ) : (
          <ErrorAlert error={error} onRetry={reload} />
        )}
      </Box>
    );
  }
  if (!patient) return null;

  const appointments = patient.appointments || [];
  const counts = COUNTED.reduce((acc, s) => ({ ...acc, [s]: appointments.filter((a) => a.status === s).length }), {});
  const bookHref = `/reception/book?patientId=${patient._id}${patient.homeClinicId ? `&clinicId=${patient.homeClinicId}` : ""}`;

  return (
    <Box>
      <PageHeader
        title={`${patient.refCode} - ${patient.alias}`}
        subtitle={FICTIONAL_NOTICE}
        actions={
          <>
            <Button startIcon={<ArrowBackIcon />} onClick={() => navigate("/patients")}>
              All patients
            </Button>
            <Button startIcon={<EditIcon />} onClick={() => setEditOpen(true)} sx={lightPillSx}>
              Edit
            </Button>
            <Button startIcon={<EventAvailableIcon />} onClick={() => navigate(bookHref)} sx={darkPillSx}>
              Book appointment
            </Button>
          </>
        }
      />

      <Stack spacing={3}>
        <Paper elevation={0} sx={{ ...softPaperSx, p: { xs: 2, sm: 3 } }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap", mb: 2.5 }}>
            <ColorTile color={ui.ink} label={(patient.alias || patient.refCode || "?").slice(0, 2).toUpperCase()} size={56} />
            <Box sx={{ flex: "1 1 200px", minWidth: 0 }}>
              <CardTitle>Profile</CardTitle>
              <Typography variant="body2" color="text.secondary">
                {patient.homeClinic?.name ? `Home clinic: ${patient.homeClinic.name}` : "No home clinic set"}
              </Typography>
            </Box>
            <Stack direction="row" spacing={3}>
              <MiniStat label="Attended" value={counts.attended} />
              <MiniStat label="No-shows" value={counts.no_show} />
              <MiniStat label="Cancelled" value={counts.cancelled + counts.late_cancelled} />
            </Stack>
          </Box>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(4, minmax(0, 1fr))" }, gap: 2 }}>
            <Field label="Reference code">{patient.refCode}</Field>
            <Field label="Alias">{patient.alias}</Field>
            <Field label="Simulated email">{patient.simEmail}</Field>
            <Field label="Simulated phone">{patient.simPhone}</Field>
            <Field label="Preferred channel">{CHANNEL_LABELS[patient.preferredChannel] || patient.preferredChannel}</Field>
            <Field label="Reminders">
              <Chip
                size="small"
                variant="outlined"
                color={patient.reminderOptIn === false ? "default" : "success"}
                label={patient.reminderOptIn === false ? "Opted out" : "Opted in (simulated)"}
              />
            </Field>
            <Field label="Home clinic">{patient.homeClinic?.name}</Field>
            <Field label="Registered">{patient.createdAt ? fmtDateTime(patient.createdAt) : null}</Field>
          </Box>
        </Paper>

        <Paper elevation={0} sx={{ ...softPaperSx, p: { xs: 2, sm: 3 } }}>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1}
            justifyContent="space-between"
            alignItems={{ sm: "center" }}
            sx={{ mb: 2 }}
          >
            <CardTitle>Appointment history</CardTitle>
            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
              <Chip size="small" label={`Attended ${counts.attended}`} />
              <Chip size="small" label={`No-show ${counts.no_show}`} />
              <Chip size="small" label={`Cancelled ${counts.cancelled + counts.late_cancelled}`} />
            </Stack>
          </Stack>
          {appointments.length ? (
            <>
              <AppointmentTable
                rows={appointments}
                hideColumns={["patient"]}
                onRowClick={(row) => navigate(`/appointments/${row._id}`)}
                dense
              />
              <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
                Showing the latest {appointments.length} appointments.
              </Typography>
            </>
          ) : (
            <EmptyState
              compact
              title="No appointments yet"
              message="Book the first appointment for this patient."
              action={
                <Button variant="outlined" startIcon={<EventAvailableIcon />} onClick={() => navigate(bookHref)}>
                  Book appointment
                </Button>
              }
            />
          )}
        </Paper>
      </Stack>

      <PatientFormDialog
        open={editOpen}
        patient={patient}
        onClose={() => setEditOpen(false)}
        onSaved={(saved) => {
          setEditOpen(false);
          setToast(`${saved?.refCode || "Patient"} updated`);
          reload();
        }}
      />
      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={4000}
        onClose={() => setToast("")}
        message={toast}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      />
    </Box>
  );
}
