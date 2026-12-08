// Daily queue for the reception "Today" view: one row per appointment, ordered by time,
// with inline outcome actions (check-in, attend, no-show, ...).
import { useMemo, useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import { EmptyState, StatusChip } from "../../../components";
import OutcomeActions from "../../../components/appointments/OutcomeActions";
import { hhmm } from "./f2utils";
import { ColorTile, PillToggle, SoftCard, shortLabel, ui } from "./frontdeskUi";

const FILTERS = {
  all: () => true,
  waiting: (a) => a.status === "booked" || a.status === "checked_in",
  done: (a) => !(a.status === "booked" || a.status === "checked_in"),
};

function QueueRow({ appt, onChanged }) {
  const inactive = ["cancelled", "late_cancelled", "rescheduled"].includes(appt.status);
  return (
    <Box
      component="li"
      sx={{
        display: "flex",
        flexWrap: "wrap",
        gap: { xs: 1.25, sm: 2 },
        alignItems: "center",
        py: 1.5,
        px: { xs: 1, sm: 1.5 },
        mx: { xs: -1, sm: -1.5 },
        borderRadius: "16px",
        opacity: inactive ? 0.6 : 1,
        transition: "background-color 120ms ease",
        "&:hover": { bgcolor: alpha(ui.ink, 0.03) },
        "& + &": { borderTop: "1px solid", borderColor: alpha(ui.ink, 0.06) },
      }}
    >
      <Box sx={{ minWidth: 64 }}>
        <Typography sx={{ fontWeight: 600, fontSize: "1.05rem", lineHeight: 1.2, color: ui.ink }}>
          {hhmm(appt.startAt)}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          until {hhmm(appt.endAt)}
        </Typography>
      </Box>
      <ColorTile color={appt.service?.color} label={shortLabel(appt.service?.name)} size={40} />
      <Box sx={{ flex: "1 1 200px", minWidth: 0 }}>
        <Typography variant="body1" noWrap sx={{ fontWeight: 500, color: ui.ink }}>
          <Link component={RouterLink} to={`/appointments/${appt._id}`} underline="hover" color="inherit">
            {appt.patient?.alias || appt.patient?.refCode || appt.refCode || "Appointment"}
          </Link>
          {appt.patient?.alias && appt.patient?.refCode ? (
            <Typography component="span" variant="body2" color="text.secondary">
              {` · ${appt.patient.refCode}`}
            </Typography>
          ) : null}
        </Typography>
        <Typography variant="body2" color="text.secondary" noWrap>
          {appt.service?.name || "Service"} with {appt.provider?.displayName || "provider"}
          {appt.arrivedAt ? ` · arrived ${hhmm(appt.arrivedAt)}` : ""}
        </Typography>
      </Box>
      <StatusChip status={appt.status} />
      {appt.needsReassignment && <Chip size="small" color="warning" label="Needs reassignment" />}
      <Box sx={{ flex: "0 1 auto", ml: { sm: "auto" } }}>
        <OutcomeActions appointment={appt} onChanged={onChanged} size="small" />
      </Box>
    </Box>
  );
}

export default function DailyQueue({ rows, onChanged, total }) {
  const [filter, setFilter] = useState("all");
  const sorted = useMemo(
    () => [...(rows || [])].sort((a, b) => new Date(a.startAt) - new Date(b.startAt)),
    [rows]
  );
  const visible = sorted.filter(FILTERS[filter] || FILTERS.all);
  const waiting = sorted.filter(FILTERS.waiting).length;

  return (
    <SoftCard
      title="Daily queue"
      subtitle="Ordered by start time. Record arrivals and outcomes here."
      action={
        <PillToggle
          value={filter}
          onChange={setFilter}
          ariaLabel="Filter the daily queue"
          options={[
            { value: "all", label: `All (${sorted.length})` },
            { value: "waiting", label: `Waiting (${waiting})` },
            { value: "done", label: "Done" },
          ]}
        />
      }
    >
      {sorted.length === 0 ? (
        <EmptyState title="No appointments booked for this day" message="Use Book appointment to add one." />
      ) : visible.length === 0 ? (
        <EmptyState title="Nothing in this filter" message="Switch to All to see every appointment for the day." />
      ) : (
        <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }} aria-label="Appointments for the day">
          {visible.map((a) => (
            <QueueRow key={a._id} appt={a} onChanged={onChanged} />
          ))}
        </Box>
      )}
      {total > sorted.length && (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
          Showing the first {sorted.length} of {total} appointments. Use the schedule for the full day.
        </Typography>
      )}
    </SoftCard>
  );
}
