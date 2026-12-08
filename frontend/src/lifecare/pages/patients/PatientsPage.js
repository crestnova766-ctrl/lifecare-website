import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import InputAdornment from "@mui/material/InputAdornment";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Alert from "@mui/material/Alert";
import Chip from "@mui/material/Chip";
import Snackbar from "@mui/material/Snackbar";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TablePagination from "@mui/material/TablePagination";
import SearchIcon from "@mui/icons-material/Search";
import AddIcon from "@mui/icons-material/Add";
import EditIcon from "@mui/icons-material/Edit";
import EventAvailableIcon from "@mui/icons-material/EventAvailable";
import api from "../../api/client";
import useAsync from "../../hooks/useAsync";
import { useAuth } from "../../auth/AuthContext";
import { PageHeader, EmptyState, ErrorAlert, LoadingBlock } from "../../components";
import { CHANNEL_LABELS } from "../../components/appointments/apptUtils";
import { FICTIONAL_NOTICE, PatientFormDialog } from "./components/PatientForm";
import { darkPillSx, pillFieldSx, softPaperSx } from "../reception/components/frontdeskUi";

const hideXs = { display: { xs: "none", md: "table-cell" } };

export default function PatientsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const ownClinicId = user?.clinicIds?.length === 1 ? String(user.clinicIds[0]) : "";
  // ?q= comes from the top-bar "Search patients for ..." option.
  const [searchParams] = useSearchParams();
  const urlQ = searchParams.get("q") || "";
  const [search, setSearch] = useState(urlQ);
  const [q, setQ] = useState(urlQ.trim());
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const [dialog, setDialog] = useState(null); // { patient } | null
  const [toast, setToast] = useState("");

  // A new top-bar search while already on this page replaces the box contents.
  useEffect(() => {
    setSearch(urlQ);
  }, [urlQ]);

  // Debounce the search box.
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search.trim());
      setPage(0);
    }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const { data, error, loading, reload } = useAsync(
    () => api.get("/patients", { q, page: page + 1, limit: rowsPerPage }),
    [q, page, rowsPerPage]
  );
  const rows = data?.data || [];
  const total = data?.total || 0;

  return (
    <Box>
      <PageHeader
        title="Patients"
        subtitle="Fictional patient references used for booking and reminders"
        actions={
          <Button startIcon={<AddIcon />} sx={darkPillSx} onClick={() => setDialog({ patient: null })}>
            New patient
          </Button>
        }
      />
      <Alert severity="info" sx={{ mb: 3, borderRadius: "16px" }}>
        {FICTIONAL_NOTICE}
      </Alert>
      <Paper elevation={0} sx={softPaperSx}>
        <Box sx={{ px: { xs: 2, sm: 3 }, pt: { xs: 2, sm: 2.75 }, pb: 2 }}>
          <TextField
            label="Search"
            placeholder="Reference code (PT-0001) or alias"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            fullWidth
            size="small"
            sx={{ maxWidth: 480, ...pillFieldSx }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
        </Box>
        {error && (
          <Box sx={{ px: 2, pb: 2 }}>
            <ErrorAlert error={error} onRetry={reload} />
          </Box>
        )}
        {loading && !data ? (
          <LoadingBlock />
        ) : rows.length === 0 && !error ? (
          <EmptyState
            title={q ? "No matching patients" : "No patients yet"}
            message={q ? `Nothing matches "${q}". Check the reference code or alias.` : "Register the first fictional patient to start booking."}
            action={
              <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setDialog({ patient: null })}>
                New patient
              </Button>
            }
          />
        ) : (
          <>
            <TableContainer sx={{ opacity: loading ? 0.6 : 1, transition: "opacity .2s" }}>
              <Table size="small" aria-label="Patients">
                <TableHead>
                  <TableRow>
                    <TableCell>Ref code</TableCell>
                    <TableCell>Alias</TableCell>
                    <TableCell sx={hideXs}>Simulated contact</TableCell>
                    <TableCell sx={hideXs}>Preferred channel</TableCell>
                    <TableCell sx={hideXs}>Reminders</TableCell>
                    <TableCell sx={{ display: { xs: "none", sm: "table-cell" } }}>Home clinic</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((p) => (
                    <TableRow key={p._id} hover sx={{ cursor: "pointer" }} onClick={() => navigate(`/patients/${p._id}`)}>
                      <TableCell sx={{ fontWeight: 500, whiteSpace: "nowrap" }}>{p.refCode}</TableCell>
                      <TableCell>{p.alias}</TableCell>
                      <TableCell sx={hideXs}>
                        {[p.simEmail, p.simPhone].filter(Boolean).join(" / ") || "-"}
                      </TableCell>
                      <TableCell sx={hideXs}>{CHANNEL_LABELS[p.preferredChannel] || p.preferredChannel || "-"}</TableCell>
                      <TableCell sx={hideXs}>
                        <Chip
                          size="small"
                          variant="outlined"
                          color={p.reminderOptIn === false ? "default" : "success"}
                          label={p.reminderOptIn === false ? "Opted out" : "Opted in"}
                        />
                      </TableCell>
                      <TableCell sx={{ display: { xs: "none", sm: "table-cell" } }}>{p.homeClinic?.name || "-"}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }} onClick={(e) => e.stopPropagation()}>
                        <Tooltip title="Book appointment">
                          <IconButton
                            size="small"
                            aria-label={`Book appointment for ${p.refCode}`}
                            onClick={() =>
                              navigate(
                                `/reception/book?patientId=${p._id}${p.homeClinicId ? `&clinicId=${p.homeClinicId}` : ""}`
                              )
                            }
                          >
                            <EventAvailableIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Edit">
                          <IconButton size="small" aria-label={`Edit ${p.refCode}`} onClick={() => setDialog({ patient: p })}>
                            <EditIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePagination
              component="div"
              count={total}
              page={Math.min(page, Math.max(0, Math.ceil(total / rowsPerPage) - 1))}
              onPageChange={(_, p) => setPage(p)}
              rowsPerPage={rowsPerPage}
              onRowsPerPageChange={(e) => {
                setRowsPerPage(parseInt(e.target.value, 10));
                setPage(0);
              }}
              rowsPerPageOptions={[10, 20, 50]}
            />
          </>
        )}
      </Paper>

      <PatientFormDialog
        open={Boolean(dialog)}
        patient={dialog?.patient || null}
        defaultClinicId={ownClinicId}
        onClose={() => setDialog(null)}
        onSaved={(saved) => {
          const wasEdit = Boolean(dialog?.patient);
          setDialog(null);
          setToast(wasEdit ? `${saved?.refCode || "Patient"} updated` : `${saved?.refCode || "Patient"} registered`);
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
