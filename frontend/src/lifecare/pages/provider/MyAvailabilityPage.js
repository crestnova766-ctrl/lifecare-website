// Provider "My availability": weekly roster (read-only) plus own leave / blocked time.
// Adding leave flags clashing appointments for reception to rebook (never deletes them).
import { useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import api from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import { ConfirmDialog, EmptyState, ErrorAlert, LoadingBlock, PageHeader } from "../../components";
import LeaveDialog from "./components/LeaveDialog";
import { addDays, dateTimeLabel, idOf, listOf, plural, useLiveData, ymd } from "../reception/components/f2utils";
import { CardTitle, darkPillSx, softPaperSx } from "../reception/components/frontdeskUi";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const mondayFirst = (w) => (w + 6) % 7;

function fmtDay(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function RosterTable({ rows }) {
  const sorted = [...rows].sort(
    (a, b) => mondayFirst(a.weekday) - mondayFirst(b.weekday) || String(a.start).localeCompare(String(b.start))
  );
  return (
    <TableContainer component={Paper} elevation={0} sx={softPaperSx}>
      <Table size="small" aria-label="My weekly working hours">
        <TableHead>
          <TableRow>
            <TableCell>Day</TableCell>
            <TableCell>Clinic</TableCell>
            <TableCell>Hours</TableCell>
            <TableCell>Breaks</TableCell>
            <TableCell>From</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {sorted.map((r) => (
            <TableRow key={r._id}>
              <TableCell>{WEEKDAYS[r.weekday] || r.weekday}</TableCell>
              <TableCell>{r.clinic?.name || r.clinic?.code || "Clinic"}</TableCell>
              <TableCell sx={{ whiteSpace: "nowrap" }}>
                {r.start}-{r.end}
              </TableCell>
              <TableCell>
                {(r.breaks || []).length
                  ? r.breaks.map((b) => `${b.label || "Break"} ${b.start}-${b.end}`).join(", ")
                  : "None"}
              </TableCell>
              <TableCell sx={{ whiteSpace: "nowrap" }}>
                {fmtDay(r.effectiveFromDate || r.effectiveFrom)}
                {r.effectiveTo || r.effectiveToDate ? ` to ${fmtDay(r.effectiveToDate || r.effectiveTo)}` : " onwards"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function ExceptionsTable({ rows, onDelete }) {
  const now = new Date();
  return (
    <TableContainer component={Paper} elevation={0} sx={softPaperSx}>
      <Table size="small" aria-label="My leave and blocked time">
        <TableHead>
          <TableRow>
            <TableCell>Type</TableCell>
            <TableCell>From</TableCell>
            <TableCell>To</TableCell>
            <TableCell>Clinic</TableCell>
            <TableCell>Reason</TableCell>
            <TableCell align="right">
              <Box component="span" sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
                Actions
              </Box>
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((x) => {
            const past = new Date(x.endAt) < now;
            return (
              <TableRow key={x._id} sx={{ opacity: past ? 0.6 : 1 }}>
                <TableCell>
                  <Chip
                    size="small"
                    color={x.type === "leave" ? "primary" : "warning"}
                    variant="outlined"
                    label={x.type === "leave" ? "Leave" : "Blocked"}
                  />
                </TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>{dateTimeLabel(x.startAt)}</TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>{dateTimeLabel(x.endAt)}</TableCell>
                <TableCell>{x.clinic?.name || "All clinics"}</TableCell>
                <TableCell>{x.reason || ""}</TableCell>
                <TableCell align="right">
                  <Tooltip title="Remove">
                    <IconButton size="small" aria-label={`Remove ${x.type} from ${dateTimeLabel(x.startAt)}`} onClick={() => onDelete(x)}>
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export default function MyAvailabilityPage() {
  const { user } = useAuth();
  const providerId = idOf(user?.providerId || user?.provider);
  const from = addDays(ymd(), -30);
  const to = addDays(ymd(), 365);

  const rosters = useLiveData(
    () => (providerId ? api.get("/rosters", { providerId }) : Promise.resolve(null)),
    `r|${providerId}`
  );
  const exceptions = useLiveData(
    () => (providerId ? api.get("/rosters/exceptions", { providerId, from, to }) : Promise.resolve(null)),
    `x|${providerId}|${from}`
  );

  const [dialogOpen, setDialogOpen] = useState(false);
  const [notice, setNotice] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);

  const rosterRows = listOf(rosters.data);
  const exceptionRows = [...listOf(exceptions.data)].sort((a, b) => new Date(a.startAt) - new Date(b.startAt));

  // Clinics for the dialog: from my roster rows plus my assigned clinics.
  const clinicMap = new Map();
  (user?.clinics || []).forEach((c) => clinicMap.set(idOf(c), { _id: idOf(c), name: c.name, code: c.code }));
  rosterRows.forEach((r) => {
    const id = idOf(r.clinic) || idOf(r.clinicId);
    if (id && !clinicMap.has(id)) clinicMap.set(id, { _id: id, name: r.clinic?.name, code: r.clinic?.code });
  });
  const clinics = [...clinicMap.values()].filter((c) => c._id);

  const onSaved = (res) => {
    setDialogOpen(false);
    const flagged = res?.conflicts?.flagged || 0;
    setNotice(
      flagged > 0
        ? {
            severity: "warning",
            text: `Saved. ${plural(flagged, "future appointment")} ${flagged === 1 ? "now clashes" : "now clash"} with this time. Reception will find ${flagged === 1 ? "it a new time" : "them new times"}.`,
          }
        : { severity: "success", text: "Saved. No booked appointments clash with this time." }
    );
    exceptions.reload();
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.del(`/rosters/exceptions/${toDelete._id}`);
      setToDelete(null);
      setNotice({ severity: "success", text: "Leave / blocked time removed." });
      exceptions.reload();
    } catch (err) {
      setDeleteError(err);
      setToDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  if (!providerId) {
    return (
      <Box>
        <PageHeader title="My availability" />
        <EmptyState
          title="No provider profile linked"
          message="Your account is not linked to a provider. Ask an administrator to link it."
        />
      </Box>
    );
  }

  return (
    <Box>
      <PageHeader
        title="My availability"
        subtitle="Your weekly working hours and time off. Your clinic manager sets the working hours."
        actions={
          <Button startIcon={<AddIcon />} sx={darkPillSx} onClick={() => setDialogOpen(true)}>
            Add leave / block time
          </Button>
        }
      />

      {notice && (
        <Alert severity={notice.severity} onClose={() => setNotice(null)} sx={{ mb: 2 }}>
          {notice.text}
        </Alert>
      )}
      {deleteError && <ErrorAlert error={deleteError} />}

      <CardTitle sx={{ mb: 1.5 }}>Weekly working hours</CardTitle>
      {rosters.error && <ErrorAlert error={rosters.error} onRetry={rosters.reload} />}
      {rosters.loading && !rosters.data ? (
        <LoadingBlock />
      ) : (
        !rosters.error &&
        (rosterRows.length === 0 ? (
          <EmptyState title="No working hours yet" message="Your clinic manager has not set up your weekly hours." />
        ) : (
          <RosterTable rows={rosterRows} />
        ))
      )}

      <CardTitle sx={{ mt: 4, mb: 1.5 }}>Leave and blocked time</CardTitle>
      {exceptions.error && <ErrorAlert error={exceptions.error} onRetry={exceptions.reload} />}
      {exceptions.loading && !exceptions.data ? (
        <LoadingBlock />
      ) : (
        !exceptions.error &&
        (exceptionRows.length === 0 ? (
          <EmptyState
            title="No leave or blocked time"
            message="Add leave or block time when you are not available."
            action={
              <Button startIcon={<AddIcon />} onClick={() => setDialogOpen(true)}>
                Add leave / block time
              </Button>
            }
          />
        ) : (
          <ExceptionsTable rows={exceptionRows} onDelete={setToDelete} />
        ))
      )}
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
        Showing the last 30 days and the next 12 months.
      </Typography>

      <LeaveDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSaved={onSaved}
        providerId={providerId}
        clinics={clinics}
      />
      <ConfirmDialog
        open={!!toDelete}
        title="Remove this leave / blocked time?"
        message="Patients can book this time again if it is within your working hours."
        confirmText="Remove"
        busy={deleting}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
    </Box>
  );
}
