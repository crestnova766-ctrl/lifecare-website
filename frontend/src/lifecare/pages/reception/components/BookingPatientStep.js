import React, { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import InputAdornment from "@mui/material/InputAdornment";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import Paper from "@mui/material/Paper";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import SearchIcon from "@mui/icons-material/Search";
import PersonAddAlt1Icon from "@mui/icons-material/PersonAddAlt1";
import api from "../../../api/client";
import { CHANNEL_LABELS, apptErrorMessage, listOf } from "../../../components/appointments/apptUtils";
import PatientForm, { FICTIONAL_NOTICE } from "../../patients/components/PatientForm";
import { insetPaperSx } from "./frontdeskUi";

/**
 * Step 1 of booking: find a fictional patient by refCode / alias, or register a new one inline.
 * Props: patient (selected|null), onSelect(patient|null), defaultClinicId
 */
export default function BookingPatientStep({ patient, onSelect, defaultClinicId }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [registering, setRegistering] = useState(false);

  useEffect(() => {
    if (patient || registering) return undefined;
    let alive = true;
    const handle = setTimeout(() => {
      setLoading(true);
      setError(null);
      api
        .get("/patients", { q: q.trim(), limit: 10 })
        .then((body) => {
          if (!alive) return;
          setResults(listOf(body));
          setTotal(body?.total ?? listOf(body).length);
        })
        .catch((e) => alive && setError(e))
        .finally(() => alive && setLoading(false));
    }, 300);
    return () => {
      alive = false;
      clearTimeout(handle);
    };
  }, [q, patient, registering]);

  if (patient) {
    return (
      <Paper elevation={0} sx={{ ...insetPaperSx, p: 2 }}>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }} justifyContent="space-between">
          <Box>
            <Typography variant="overline" color="text.secondary">
              Selected patient
            </Typography>
            <Typography variant="h6">
              {patient.refCode} - {patient.alias}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mt: 1, flexWrap: "wrap", rowGap: 1 }}>
              <Chip size="small" label={CHANNEL_LABELS[patient.preferredChannel] || "Email (simulated)"} />
              <Chip
                size="small"
                color={patient.reminderOptIn === false ? "default" : "success"}
                variant="outlined"
                label={patient.reminderOptIn === false ? "Reminders off" : "Reminders on"}
              />
              {patient.homeClinic?.name && <Chip size="small" variant="outlined" label={`Home: ${patient.homeClinic.name}`} />}
            </Stack>
          </Box>
          <Button variant="outlined" onClick={() => onSelect(null)}>
            Change patient
          </Button>
        </Stack>
      </Paper>
    );
  }

  if (registering) {
    return (
      <Paper elevation={0} sx={{ ...insetPaperSx, p: 2 }}>
        <Typography variant="subtitle1" sx={{ mb: 2 }}>
          Register new fictional patient
        </Typography>
        <PatientForm
          patient={null}
          defaultClinicId={defaultClinicId}
          submitLabel="Register and continue"
          onCancel={() => setRegistering(false)}
          onSaved={(p) => {
            setRegistering(false);
            onSelect(p);
          }}
        />
      </Paper>
    );
  }

  return (
    <Stack spacing={2}>
      <Alert severity="info">{FICTIONAL_NOTICE}</Alert>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "flex-start" }}>
        <TextField
          label="Search patients"
          placeholder="Reference code (PT-0001) or alias"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          fullWidth
          autoFocus
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
              endAdornment: loading ? (
                <InputAdornment position="end">
                  <CircularProgress size={18} />
                </InputAdornment>
              ) : null,
            },
          }}
        />
        <Button
          variant="outlined"
          startIcon={<PersonAddAlt1Icon />}
          onClick={() => setRegistering(true)}
          sx={{ whiteSpace: "nowrap", minHeight: 56, flexShrink: 0 }}
        >
          Register new fictional patient
        </Button>
      </Stack>
      {error && <Alert severity="error">{apptErrorMessage(error, "Could not search patients.")}</Alert>}
      {!loading && !error && results.length === 0 && (
        <Alert severity="info" variant="outlined">
          {q.trim()
            ? `No patients match "${q.trim()}". Check the reference code, or register a new fictional patient.`
            : "No patients yet. Register a new fictional patient."}
        </Alert>
      )}
      {results.length > 0 && (
        <Paper elevation={0} sx={insetPaperSx}>
          <List dense disablePadding aria-label="Patient search results">
            {results.map((p) => (
              <ListItemButton key={p._id} onClick={() => onSelect(p)} divider>
                <ListItemText
                  primary={`${p.refCode} - ${p.alias}`}
                  secondary={[
                    CHANNEL_LABELS[p.preferredChannel],
                    p.homeClinic?.name ? `Home: ${p.homeClinic.name}` : null,
                    p.reminderOptIn === false ? "Reminders off" : null,
                  ]
                    .filter(Boolean)
                    .join(" | ")}
                />
              </ListItemButton>
            ))}
          </List>
          {total > results.length && (
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", p: 1.5 }}>
              Showing {results.length} of {total}. Refine the search to narrow it down.
            </Typography>
          )}
        </Paper>
      )}
    </Stack>
  );
}
