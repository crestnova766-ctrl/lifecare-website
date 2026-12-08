// Reminder queue table (simulated reminders only). Failed rows get a Retry button.
import { Link as RouterLink } from "react-router-dom";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import ReplayIcon from "@mui/icons-material/Replay";
import { dateTimeLabel } from "../../reception/components/f2utils";
import { reminderProblemLabel } from "../../../utils/format";

export const REMINDER_STATUS = {
  queued: { label: "Queued", color: "default" },
  sent_simulated: { label: "Sent (demo)", color: "success" },
  failed: { label: "Failed", color: "error" },
  cancelled: { label: "Cancelled", color: "default" },
};

export const CHANNEL_LABELS = {
  email_sim: "Email",
  sms_sim: "SMS",
};

export function ReminderStatusChip({ status }) {
  const s = REMINDER_STATUS[status] || { label: status || "Unknown", color: "default" };
  return <Chip size="small" color={s.color} variant={status === "cancelled" ? "outlined" : "filled"} label={s.label} />;
}

export default function ReminderTable({ rows, onRetry, retryingId }) {
  return (
    <TableContainer component={Paper} elevation={1} sx={{ borderRadius: "22px", overflowX: "auto" }}>
      <Table size="small" aria-label="Reminder queue">
        <TableHead>
          <TableRow sx={{ "& th": { whiteSpace: "nowrap" } }}>
            <TableCell>Due</TableCell>
            <TableCell>Channel</TableCell>
            <TableCell>Patient</TableCell>
            <TableCell>Appointment</TableCell>
            <TableCell>Status</TableCell>
            <TableCell>Sent at</TableCell>
            <TableCell>Problem</TableCell>
            <TableCell align="right">Action</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => {
            const apptId = r.appointment?._id || r.appointmentId;
            return (
              <TableRow key={r._id} hover>
                <TableCell sx={{ whiteSpace: "nowrap" }}>
                  {dateTimeLabel(r.scheduledFor)}
                  {r.offsetHours != null && (
                    <Typography variant="caption" color="text.secondary" component="div">
                      {r.offsetHours} h before
                    </Typography>
                  )}
                </TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>{CHANNEL_LABELS[r.channel] || r.channel}</TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>
                  {r.patient?.refCode || "-"}
                  {r.patient?.alias && (
                    <Typography variant="caption" color="text.secondary" component="div">
                      {r.patient.alias}
                    </Typography>
                  )}
                </TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>
                  {apptId ? (
                    <Link component={RouterLink} to={`/appointments/${apptId}`} underline="hover">
                      {r.appointment?.refCode || "Open"}
                    </Link>
                  ) : (
                    "-"
                  )}
                  {r.appointment?.startAt && (
                    <Typography variant="caption" color="text.secondary" component="div">
                      {dateTimeLabel(r.appointment.startAt)}
                    </Typography>
                  )}
                </TableCell>
                <TableCell>
                  <ReminderStatusChip status={r.status} />
                </TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>{r.sentAt ? dateTimeLabel(r.sentAt) : "-"}</TableCell>
                <TableCell sx={{ minWidth: 140 }}>{reminderProblemLabel(r.failureReason) || "-"}</TableCell>
                <TableCell align="right">
                  {r.status === "failed" && (
                    <Button
                      size="small"
                      startIcon={<ReplayIcon />}
                      onClick={() => onRetry(r)}
                      disabled={retryingId === r._id}
                      aria-label={`Retry reminder for ${r.patient?.refCode || "patient"}`}
                    >
                      Retry
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
