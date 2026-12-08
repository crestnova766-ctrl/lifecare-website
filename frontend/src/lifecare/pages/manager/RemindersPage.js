// Reminder queue: simulated reminders only (nothing is sent to real people).
// Reception can retry failed reminders; managers and admins can process due reminders now.
import { useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardActionArea from "@mui/material/CardActionArea";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import MenuItem from "@mui/material/MenuItem";
import Snackbar from "@mui/material/Snackbar";
import Stack from "@mui/material/Stack";
import TablePagination from "@mui/material/TablePagination";
import TextField from "@mui/material/TextField";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import api from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import { ClinicSelect, EmptyState, ErrorAlert, LoadingBlock, PageHeader } from "../../components";
import ReminderTable, { REMINDER_STATUS } from "./components/ReminderTable";
import { addDays, listOf, plural, useLiveData, valueOf, ymd } from "../reception/components/f2utils";

const STATUS_KEYS = ["queued", "sent_simulated", "failed", "cancelled"];

export default function RemindersPage() {
  const { hasRole } = useAuth();
  const theme = useTheme();
  const canRun = hasRole ? hasRole("Admin", "ClinicManager") : false;

  const [clinicId, setClinicId] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState(addDays(ymd(), -7));
  const [to, setTo] = useState(addDays(ymd(), 14));
  const [page, setPage] = useState(0);
  const [limit, setLimit] = useState(25);
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [retryingId, setRetryingId] = useState(null);
  const [toast, setToast] = useState("");

  const params = { clinicId, status, from, to, page: page + 1, limit };
  const list = useLiveData(() => api.get("/reminders", params), JSON.stringify(params));

  const rows = listOf(list.data);
  const total = list.data?.total ?? rows.length;
  const summary = list.data?.summary || {};

  const changeFilter = (setter) => (value) => {
    setter(value);
    setPage(0);
  };

  const runNow = async () => {
    setRunning(true);
    setActionError(null);
    setRunResult(null);
    try {
      const res = await api.post("/reminders/run", {});
      setRunResult(res?.data || {});
      list.reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setRunning(false);
    }
  };

  const retry = async (row) => {
    setRetryingId(row._id);
    setActionError(null);
    try {
      await api.post(`/reminders/${row._id}/retry`, {});
      setToast("Reminder will be tried again within a minute.");
      list.reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <Box>
      <PageHeader
        title="Reminders"
        subtitle="Upcoming and past appointment reminders by clinic and date"
        actions={
          canRun && (
            <Button variant="contained" startIcon={<PlayArrowIcon />} onClick={runNow} disabled={running}>
              {running ? "Processing..." : "Process due reminders now"}
            </Button>
          )
        }
      />

      <Alert severity="success" icon={<InfoOutlinedIcon />} variant="outlined" sx={{ mb: 2 }}>
        Demo mode: reminders are recorded here, but no real email or SMS is sent.
      </Alert>

      {runResult && (
        <Alert severity="success" onClose={() => setRunResult(null)} sx={{ mb: 2 }}>
          Processed {plural(runResult.processed || 0, "due reminder")}: {runResult.sent || 0} sent (demo),{" "}
          {runResult.failed || 0} failed.
        </Alert>
      )}
      {actionError && <ErrorAlert error={actionError} />}

      <Box
        role="group"
        aria-label="Reminder totals"
        sx={{
          display: "grid",
          gap: { xs: 1.5, md: 2.5 },
          gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" },
          mb: 2.5,
        }}
      >
        {STATUS_KEYS.map((k) => {
          const meta = REMINDER_STATUS[k];
          const color = k === "queued" ? theme.palette.info.main : theme.palette[meta.color]?.main || theme.palette.text.disabled;
          const active = status === k;
          return (
            <Card key={k} sx={{ outline: active ? `2px solid ${color}` : "none", outlineOffset: -2 }}>
              <CardActionArea
                onClick={() => changeFilter(setStatus)(active ? "" : k)}
                aria-pressed={active}
                aria-label={`${meta.label}: ${summary[k] ?? 0}. ${active ? "Clear filter" : "Filter by this status"}`}
                sx={{ p: { xs: 2, sm: 2.5 }, height: "100%" }}
              >
                <Stack direction="row" sx={{ alignItems: "center", gap: 1, mb: 1 }}>
                  <Box component="span" sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: color }} />
                  <Typography variant="body2" color="text.secondary">
                    {meta.label}
                  </Typography>
                </Stack>
                <Typography sx={{ fontSize: { xs: "1.8rem", sm: "2.2rem" }, fontWeight: 400, lineHeight: 1.1, letterSpacing: "-0.02em" }}>
                  {summary[k] ?? 0}
                </Typography>
              </CardActionArea>
            </Card>
          );
        })}
      </Box>

      <Paper
        elevation={1}
        component="section"
        aria-label="Reminder filters"
        sx={{ display: "flex", flexWrap: "wrap", gap: 1.5, alignItems: "center", mb: 2.5, p: { xs: 2, sm: 2.5 }, borderRadius: "22px" }}
      >
        <Box sx={{ minWidth: 200, flex: { xs: "1 1 100%", sm: "0 1 240px" } }}>
          <ClinicSelect value={clinicId} onChange={(v) => changeFilter(setClinicId)(valueOf(v))} allowAll label="Clinic" size="small" fullWidth />
        </Box>
        <TextField
          select
          size="small"
          label="Status"
          value={status}
          onChange={(e) => changeFilter(setStatus)(e.target.value)}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          sx={{ minWidth: 170, flex: { xs: "1 1 160px", sm: "0 0 auto" } }}
        >
          <MenuItem value="">All statuses</MenuItem>
          {STATUS_KEYS.map((k) => (
            <MenuItem key={k} value={k}>
              {REMINDER_STATUS[k].label}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          label="From"
          type="date"
          size="small"
          value={from}
          onChange={(e) => changeFilter(setFrom)(e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ flex: { xs: "1 1 140px", sm: "0 0 auto" } }}
        />
        <TextField
          label="To"
          type="date"
          size="small"
          value={to}
          onChange={(e) => changeFilter(setTo)(e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ flex: { xs: "1 1 140px", sm: "0 0 auto" } }}
        />
      </Paper>

      {list.error && <ErrorAlert error={list.error} onRetry={list.reload} />}
      {list.loading && !list.data ? (
        <LoadingBlock />
      ) : (
        !list.error &&
        (rows.length === 0 ? (
          <EmptyState title="No reminders found" message="No reminders match these filters. Try a wider date range." />
        ) : (
          <>
            <ReminderTable rows={rows} onRetry={retry} retryingId={retryingId} />
            <TablePagination
              component="div"
              count={total}
              page={page}
              onPageChange={(e, p) => setPage(p)}
              rowsPerPage={limit}
              onRowsPerPageChange={(e) => {
                setLimit(parseInt(e.target.value, 10));
                setPage(0);
              }}
              rowsPerPageOptions={[10, 25, 50, 100]}
            />
          </>
        ))
      )}

      <Snackbar open={!!toast} autoHideDuration={4000} onClose={() => setToast("")} message={toast} />
    </Box>
  );
}
