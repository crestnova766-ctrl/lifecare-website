import React, { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Typography from "@mui/material/Typography";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TableContainer from "@mui/material/TableContainer";
import api from "../../../api/client";
import { fmtDateTime, reminderProblemLabel } from "../../../utils/format";
import { CHANNEL_LABELS, apptErrorMessage, listOf } from "../../../components/appointments/apptUtils";

const STATUS = {
  queued: { label: "Queued", color: "default" },
  sent_simulated: { label: "Sent (demo)", color: "success" },
  failed: { label: "Failed", color: "error" },
  cancelled: { label: "Cancelled", color: "default" },
};

/** Simulated reminders for one appointment. Props: appointmentId, refreshKey (any; change to reload). */
export default function AppointmentReminders({ appointmentId, refreshKey }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!appointmentId) return undefined;
    let alive = true;
    setLoading(true);
    api
      .get("/reminders", { appointmentId, limit: 50 })
      .then((body) => {
        if (!alive) return;
        setRows(listOf(body).sort((a, b) => new Date(a.scheduledFor) - new Date(b.scheduledFor)));
        setError(null);
      })
      .catch((e) => alive && setError(e))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [appointmentId, refreshKey]);

  if (loading) {
    return (
      <Typography variant="body2" color="text.secondary">
        Loading reminders...
      </Typography>
    );
  }
  if (error) {
    return (
      <Typography variant="body2" color="text.secondary">
        {error.status === 403 ? "Reminders are not visible for your role." : apptErrorMessage(error, "Could not load reminders.")}
      </Typography>
    );
  }
  if (!rows.length) {
    return (
      <Typography variant="body2" color="text.secondary">
        No reminders scheduled (patient opted out, booked inside the reminder window, or appointment closed).
      </Typography>
    );
  }
  return (
    <Box>
      <TableContainer>
        <Table size="small" aria-label="Simulated reminders">
          <TableHead>
            <TableRow>
              <TableCell>When</TableCell>
              <TableCell>Channel</TableCell>
              <TableCell>Due</TableCell>
              <TableCell>Status</TableCell>
              <TableCell sx={{ display: { xs: "none", sm: "table-cell" } }}>Detail</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => {
              const st = STATUS[r.status] || { label: r.status, color: "default" };
              return (
                <TableRow key={r._id}>
                  <TableCell>{r.offsetHours} h before</TableCell>
                  <TableCell>{CHANNEL_LABELS[r.channel] || r.channel}</TableCell>
                  <TableCell>{fmtDateTime(r.scheduledFor)}</TableCell>
                  <TableCell>
                    <Chip size="small" label={st.label} color={st.color} variant={r.status === "cancelled" ? "outlined" : "filled"} />
                  </TableCell>
                  <TableCell sx={{ display: { xs: "none", sm: "table-cell" } }}>
                    {r.status === "sent_simulated" && r.sentAt
                      ? `Sent ${fmtDateTime(r.sentAt)}`
                      : reminderProblemLabel(r.failureReason) || (r.attempts ? `${r.attempts} attempt(s)` : "-")}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
        Demo mode: no real email or SMS is sent.
      </Typography>
    </Box>
  );
}
