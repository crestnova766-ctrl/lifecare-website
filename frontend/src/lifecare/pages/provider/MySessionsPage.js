// Provider "My sessions": rostered sessions and appointments for today or this week.
// Read-only. Patients appear as reference code + alias only (no contact details).
import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import ChevronLeftRoundedIcon from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import ViewTimelineRoundedIcon from "@mui/icons-material/ViewTimelineRounded";
import EventNoteRoundedIcon from "@mui/icons-material/EventNoteRounded";
import HowToRegRoundedIcon from "@mui/icons-material/HowToRegRounded";
import TaskAltRoundedIcon from "@mui/icons-material/TaskAltRounded";
import EventBusyRoundedIcon from "@mui/icons-material/EventBusyRounded";
import api from "../../api/client";
import EmailPatientButton from "../../components/appointments/EmailPatient";
import { EmptyState, ErrorAlert, KpiCard, LoadingBlock, PageHeader, StatusChip } from "../../components";
import {
  addDays,
  dayLabel,
  hhmm,
  longDayLabel,
  startOfWeek,
  useLiveData,
  ymd,
} from "../reception/components/f2utils";
import {
  ColorTile,
  HighlightPanel,
  KpiGrid,
  PillToggle,
  ScheduleList,
  SoftCard,
  WhitePill,
  lightPillSx,
  pillFieldSx,
  shortLabel,
  ui,
} from "../reception/components/frontdeskUi";

const INACTIVE = ["cancelled", "late_cancelled", "rescheduled"];

function BlockChip({ block }) {
  const clinicName = block.clinic?.name || block.clinic?.code || (typeof block.clinic === "string" ? block.clinic : "Clinic");
  const breaks = (block.breaks || []).map((b) => `${b.label || "Break"} ${b.start}-${b.end}`).join(", ");
  return (
    <Box sx={{ px: 2, py: 1.25, borderRadius: "16px", bgcolor: ui.canvas, minWidth: 0 }}>
      <Typography variant="body2" sx={{ fontWeight: 600, color: ui.ink }}>
        {clinicName} · {block.start}-{block.end}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {breaks || "No breaks"}
      </Typography>
    </Box>
  );
}

function AppointmentRow({ appt }) {
  const inactive = INACTIVE.includes(appt.status);
  return (
    <Box
      component="li"
      sx={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: { xs: 1.25, sm: 2 },
        py: 1.25,
        opacity: inactive ? 0.6 : 1,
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
      <Box sx={{ flex: "1 1 180px", minWidth: 0 }}>
        <Typography variant="body1" noWrap sx={{ fontWeight: 500, color: ui.ink }}>
          {appt.patient?.refCode || "Patient"}
          {appt.patient?.alias ? ` · ${appt.patient.alias}` : ""}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap component="div">
          {appt.service?.name || "Service"}
          {appt.service?.durationMin ? ` (${appt.service.durationMin} min)` : ""}
          {appt.clinic?.name ? ` · ${appt.clinic.name}` : ""}
        </Typography>
      </Box>
      <StatusChip status={appt.status} size="small" />
      <Typography variant="caption" color="text.secondary" sx={{ minWidth: 88 }}>
        {appt.arrivedAt ? `Arrived ${hhmm(appt.arrivedAt)}` : ""}
      </Typography>
      <EmailPatientButton appointment={appt} icon />
    </Box>
  );
}

function DayCard({ day, today }) {
  const blocks = day.blocks || [];
  const appts = [...(day.appointments || [])].sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
  return (
    <SoftCard
      title={longDayLabel(day.date)}
      action={
        <>
          {day.date === today && <Chip size="small" color="primary" label="Today" />}
          <WhitePill>{`${appts.filter((a) => !INACTIVE.includes(a.status)).length} booked`}</WhitePill>
        </>
      }
    >
      {blocks.length > 0 ? (
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mb: 1.5 }}>
          {blocks.map((b, i) => (
            <BlockChip key={`${b.start}-${i}`} block={b} />
          ))}
        </Box>
      ) : (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Not working this day.
        </Typography>
      )}
      {(day.exceptions || []).map((x) => (
        <Chip
          key={x._id || x.startAt}
          size="small"
          color="warning"
          variant="outlined"
          sx={{ mb: 1, mr: 1 }}
          label={`${x.type === "blocked" ? "Blocked" : "Leave"} ${hhmm(x.startAt)}-${hhmm(x.endAt)}${x.reason ? ` · ${x.reason}` : ""}`}
        />
      ))}
      {appts.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          No appointments.
        </Typography>
      ) : (
        <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }} aria-label={`Appointments on ${longDayLabel(day.date)}`}>
          {appts.map((a) => (
            <AppointmentRow key={a._id} appt={a} />
          ))}
        </Box>
      )}
    </SoftCard>
  );
}

export default function MySessionsPage() {
  const today = ymd();
  const [date, setDate] = useState(today);
  const [range, setRange] = useState("day");
  const from = range === "week" ? startOfWeek(date) : date;
  const to = range === "week" ? addDays(from, 6) : date;

  const sessions = useLiveData(
    () => (range === "week" ? api.get("/provider/sessions", { from, to }) : api.get("/provider/sessions", { date })),
    `${range}|${from}|${to}`
  );

  const payload = sessions.data?.data || null;
  const days = payload?.days || [];
  const allAppts = days.flatMap((d) => d.appointments || []);
  const summary = {
    sessions: days.reduce((n, d) => n + (d.blocks || []).length, 0),
    booked: allAppts.filter((a) => !INACTIVE.includes(a.status)).length,
    checkedIn: allAppts.filter((a) => a.status === "checked_in").length,
    attended: allAppts.filter((a) => a.status === "attended").length,
  };
  const visibleDays =
    range === "week" ? days.filter((d) => (d.blocks || []).length || (d.appointments || []).length) : days;

  const shift = (n) => setDate((d) => addDays(d, range === "week" ? 7 * n : n));

  // "My schedule": the next active appointments from now within the loaded period.
  const now = new Date();
  const upcoming = allAppts
    .filter((a) => (a.status === "booked" || a.status === "checked_in") && new Date(a.endAt) > now)
    .sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
  const nextAppt = upcoming[0];
  const scheduleItems = upcoming.slice(0, 6).map((a) => ({
    key: a._id,
    color: a.service?.color,
    label: shortLabel(a.service?.name),
    title: `${a.patient?.alias || "Patient"}${a.patient?.refCode ? ` · ${a.patient.refCode}` : ""}`,
    subtitle: `${a.service?.name || "Service"}${a.clinic?.name ? ` · ${a.clinic.name}` : ""}`,
    when: ymd(a.startAt) === today ? "Today" : dayLabel(ymd(a.startAt), { day: "numeric", month: "short" }),
    whenSub: hhmm(a.startAt),
    extra: a.status === "checked_in" ? <StatusChip status="checked_in" size="small" /> : null,
  }));

  return (
    <Box>
      <PageHeader
        title="My sessions"
        subtitle={
          range === "week"
            ? `Week of ${dayLabel(from)} to ${dayLabel(to)}`
            : `${longDayLabel(date)}${payload?.provider?.displayName ? ` · ${payload.provider.displayName}` : ""}`
        }
      />

      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5, alignItems: "center", mb: 3 }}>
        <PillToggle
          value={range}
          onChange={setRange}
          ariaLabel="Show one day or the whole week"
          options={[
            { value: "day", label: "Day" },
            { value: "week", label: "This week" },
          ]}
        />
        <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
          <Tooltip title={range === "week" ? "Previous week" : "Previous day"}>
            <IconButton
              onClick={() => shift(-1)}
              aria-label={range === "week" ? "Previous week" : "Previous day"}
              sx={{ bgcolor: ui.surface, border: "1px solid", borderColor: alpha(ui.ink, 0.1) }}
            >
              <ChevronLeftRoundedIcon />
            </IconButton>
          </Tooltip>
          <Button size="small" onClick={() => setDate(today)} sx={lightPillSx}>
            Today
          </Button>
          <Tooltip title={range === "week" ? "Next week" : "Next day"}>
            <IconButton
              onClick={() => shift(1)}
              aria-label={range === "week" ? "Next week" : "Next day"}
              sx={{ bgcolor: ui.surface, border: "1px solid", borderColor: alpha(ui.ink, 0.1) }}
            >
              <ChevronRightRoundedIcon />
            </IconButton>
          </Tooltip>
        </Stack>
        <TextField
          label="Date"
          type="date"
          size="small"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={pillFieldSx}
        />
      </Box>

      <KpiGrid>
        <KpiCard label="Sessions" value={summary.sessions} hint="Working periods" icon={<ViewTimelineRoundedIcon fontSize="small" />} />
        <KpiCard label="Booked" value={summary.booked} hint="Not counting cancelled" icon={<EventNoteRoundedIcon fontSize="small" />} />
        <KpiCard
          label="Checked in"
          value={summary.checkedIn}
          tone="primary"
          hint="Arrived, waiting"
          icon={<HowToRegRoundedIcon fontSize="small" />}
        />
        <KpiCard
          label="Attended"
          value={summary.attended}
          tone="success"
          hint={summary.booked ? `${Math.round((summary.attended / summary.booked) * 100)}% of booked` : "Nothing booked"}
          icon={<TaskAltRoundedIcon fontSize="small" />}
        />
      </KpiGrid>

      {sessions.error && <ErrorAlert error={sessions.error} onRetry={sessions.reload} />}
      {sessions.loading && !sessions.data ? (
        <LoadingBlock />
      ) : (
        !sessions.error && (
          <Box
            sx={{
              display: "grid",
              gap: { xs: 2, md: 3 },
              gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 2fr) minmax(300px, 1fr)" },
              alignItems: "start",
            }}
          >
            <Stack spacing={{ xs: 2, md: 3 }} sx={{ minWidth: 0 }}>
              {visibleDays.length === 0 ? (
                <EmptyState
                  title={range === "week" ? "No sessions this week" : "No sessions on this day"}
                  message="You are not working and have no appointments in this period."
                />
              ) : (
                visibleDays.map((d) => <DayCard key={d.date} day={d} today={today} />)
              )}
            </Stack>
            <Stack spacing={{ xs: 2, md: 3 }} sx={{ minWidth: 0 }}>
              <HighlightPanel
                title={nextAppt ? "Next patient" : "No more patients"}
                chip={nextAppt ? <WhitePill>{hhmm(nextAppt.startAt)}</WhitePill> : null}
                actionLabel="My availability"
                actionTo="/provider/availability"
                actionIcon={<EventBusyRoundedIcon />}
              >
                {nextAppt ? (
                  <Typography variant="body1">
                    {nextAppt.patient?.alias || "Patient"}
                    {nextAppt.patient?.refCode ? ` (${nextAppt.patient.refCode})` : ""} for {nextAppt.service?.name || "an appointment"}
                    {nextAppt.clinic?.name ? ` at ${nextAppt.clinic.name}` : ""},{" "}
                    {ymd(nextAppt.startAt) === today ? "today" : longDayLabel(ymd(nextAppt.startAt))} at {hhmm(nextAppt.startAt)}.
                  </Typography>
                ) : (
                  <Typography variant="body1">
                    Nothing else booked in this period. Add leave or blocked time from My availability.
                  </Typography>
                )}
              </HighlightPanel>
              <SoftCard title="My schedule" subtitle={range === "week" ? "Coming up this week" : "Coming up on this day"}>
                <ScheduleList items={scheduleItems} emptyText="No upcoming appointments in this period." />
              </SoftCard>
            </Stack>
          </Box>
        )
      )}
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 2 }}>
        For privacy, patients are shown by patient number and name only. Reception handles bookings and arrivals.
      </Typography>
    </Box>
  );
}
