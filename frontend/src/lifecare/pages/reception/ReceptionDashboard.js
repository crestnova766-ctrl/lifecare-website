// Reception "Today" view: KPIs for the day, the daily queue with inline outcome actions,
// follow-ups and the next appointments. Refreshes every 60 seconds.
import { useState } from "react";
import { Link as RouterLink, useNavigate } from "react-router-dom";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import RefreshIcon from "@mui/icons-material/Refresh";
import EventNoteRoundedIcon from "@mui/icons-material/EventNoteRounded";
import HowToRegRoundedIcon from "@mui/icons-material/HowToRegRounded";
import TaskAltRoundedIcon from "@mui/icons-material/TaskAltRounded";
import PersonOffRoundedIcon from "@mui/icons-material/PersonOffRounded";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import api from "../../api/client";
import { ClinicSelect, ErrorAlert, KpiCard, LoadingBlock, PageHeader } from "../../components";
import { fmtTime } from "../../utils/format";
import DailyQueue from "./components/DailyQueue";
import FollowUpsPanel from "./components/FollowUpsPanel";
import LoadChart from "./components/LoadChart";
import {
  HighlightPanel,
  KpiGrid,
  MiniStat,
  ScheduleList,
  SoftCard,
  WhitePill,
  darkPillSx,
  lightPillSx,
  pillFieldSx,
  shortLabel,
} from "./components/frontdeskUi";
import {
  hhmm,
  listOf,
  longDayLabel,
  minutesLabel,
  plural,
  useClinicChoice,
  useLiveData,
  valueOf,
  ymd,
} from "./components/f2utils";

const REFRESH_MS = 60 * 1000;
const QUEUE_LIMIT = 200;

function Kpis({ dash }) {
  const counts = dash?.counts || {};
  const expected = dash?.expectedDemand || {};
  const total = counts.total ?? 0;
  const attended = counts.attended ?? 0;
  const cards = [
    {
      label: "Booked today",
      value: total,
      hint: `${counts.booked || 0} not yet arrived`,
      icon: <EventNoteRoundedIcon fontSize="small" />,
    },
    {
      label: "Checked in",
      value: counts.checked_in ?? 0,
      hint: "Waiting to be seen",
      icon: <HowToRegRoundedIcon fontSize="small" />,
      tone: "primary",
    },
    {
      label: "Attended",
      value: attended,
      tone: "success",
      hint: total ? `${Math.round((attended / total) * 100)}% of today's bookings` : "No bookings yet",
      icon: <TaskAltRoundedIcon fontSize="small" />,
    },
    {
      label: "No-shows",
      value: counts.no_show ?? 0,
      tone: counts.no_show ? "error" : undefined,
      hint: expected.expectedNoShows != null ? `Expected about ${Math.round(expected.expectedNoShows)}` : undefined,
      icon: <PersonOffRoundedIcon fontSize="small" />,
    },
  ];
  return (
    <KpiGrid>
      {cards.map((c) => (
        <KpiCard key={c.label} label={c.label} value={c.value} hint={c.hint} tone={c.tone} icon={c.icon} />
      ))}
    </KpiGrid>
  );
}

function LoadCard({ dash }) {
  const counts = dash?.counts || {};
  const cap = dash?.capacity || {};
  const cancellations = (counts.cancelled || 0) + (counts.late_cancelled || 0);
  return (
    <SoftCard title="Today's load" subtitle="Booked appointments and free slots, hour by hour">
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))" },
          gap: 2,
          mb: 2,
        }}
      >
        <MiniStat
          label="Free slots"
          value={cap.unusedSlots ?? 0}
          hint={cap.unusedMinutes != null ? `${minutesLabel(cap.unusedMinutes)} free` : undefined}
        />
        <MiniStat label="Cancellations" value={cancellations} hint={`${counts.late_cancelled || 0} late`} />
        <MiniStat label="Rescheduled" value={counts.rescheduled ?? 0} hint="Moved to another time" />
      </Box>
      <LoadChart byHour={dash?.byHour} />
      <Stack direction="row" spacing={2} sx={{ mt: 1, flexWrap: "wrap" }} aria-hidden="true">
        <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
          <Box sx={{ width: 14, height: 4, borderRadius: 2, bgcolor: "primary.main" }} />
          <Typography variant="caption" color="text.secondary">
            Booked
          </Typography>
        </Stack>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
          <Box sx={{ width: 14, height: 0, borderTop: "2px dashed rgba(41, 45, 50, 0.35)" }} />
          <Typography variant="caption" color="text.secondary">
            Available slots
          </Typography>
        </Stack>
      </Stack>
    </SoftCard>
  );
}

function NeedsAttention({ followUps, onReview }) {
  const needs = (followUps?.needsReassignment || []).length;
  const noShows = (followUps?.noShowSuggestions || []).length;
  const failed = (followUps?.failedReminders || []).length;
  const total = followUps?.total ?? needs + noShows + failed;
  return (
    <HighlightPanel
      title="Needs attention"
      chip={<WhitePill>{total ? plural(total, "follow-up") : "All clear"}</WhitePill>}
      actionLabel={total ? "Review follow-ups" : "Open schedule"}
      onAction={total ? onReview : undefined}
      actionTo={total ? undefined : "/reception/schedule"}
      actionIcon={<ArrowForwardRoundedIcon />}
    >
      {total ? (
        <Box component="ul" sx={{ m: 0, pl: 2.25, "& li": { mb: 0.5 } }}>
          <li>{plural(needs, "appointment")} to rebook (provider unavailable)</li>
          <li>{plural(noShows, "possible no-show")} (not arrived after the start time)</li>
          <li>{plural(failed, "failed reminder")}</li>
        </Box>
      ) : (
        <Typography variant="body1">Nothing to follow up. Every appointment fits the clinicians' hours and all reminders went out.</Typography>
      )}
    </HighlightPanel>
  );
}

// dashboard.upcoming only covers the next 2 hours (API window), so point to the next later booking.
function Upcoming({ rows, queueRows }) {
  const next = (rows || []).slice(0, 6);
  const now = new Date();
  const later = (queueRows || [])
    .filter((a) => (a.status === "booked" || a.status === "checked_in") && new Date(a.startAt) > now)
    .sort((a, b) => new Date(a.startAt) - new Date(b.startAt))[0];
  const items = next.map((a) => ({
    key: a._id,
    to: `/appointments/${a._id}`,
    color: a.service?.color,
    label: shortLabel(a.service?.name),
    title: `${a.patient?.alias || "Patient"}${a.patient?.refCode ? ` · ${a.patient.refCode}` : ""}`,
    subtitle: `${a.service?.name || ""} with ${a.provider?.displayName || ""}`,
    when: hhmm(a.startAt),
    whenSub: `until ${hhmm(a.endAt)}`,
    ariaLabel: `${hhmm(a.startAt)} ${a.patient?.alias || ""} ${a.service?.name || ""}. Open appointment`,
  }));
  return (
    <SoftCard title="Up next" subtitle="Starting in the next 2 hours">
      <ScheduleList
        items={items}
        emptyText={`Nothing starting in the next 2 hours.${later ? ` Next: ${fmtTime(later.startAt)}.` : ""}`}
      />
    </SoftCard>
  );
}

export default function ReceptionDashboard() {
  const navigate = useNavigate();
  const { clinicId, setClinicId } = useClinicChoice();
  const [date, setDate] = useState(ymd());
  const key = `${clinicId}|${date}`;

  const dash = useLiveData(
    () => (clinicId ? api.get("/dashboard/operational", { clinicId, date }) : Promise.resolve(null)),
    key,
    { intervalMs: REFRESH_MS }
  );
  const queue = useLiveData(
    () => (clinicId ? api.get("/appointments", { clinicId, date, limit: QUEUE_LIMIT }) : Promise.resolve(null)),
    key,
    { intervalMs: REFRESH_MS }
  );

  const refreshAll = () => {
    dash.reload();
    queue.reload();
  };

  const dashData = dash.data?.data || null;
  const rows = listOf(queue.data);
  const isToday = date === ymd();
  const updated = queue.updatedAt || dash.updatedAt;

  const scrollToFollowUps = () => {
    const el = document.getElementById("reception-follow-ups");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <Box>
      <PageHeader
        title={isToday ? "Today" : "Day view"}
        subtitle={`${longDayLabel(date)}${dashData?.clinic?.name ? ` · ${dashData.clinic.name}` : ""}`}
        actions={
          <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
            <Button startIcon={<CalendarMonthIcon />} component={RouterLink} to="/reception/schedule" sx={lightPillSx}>
              Schedule
            </Button>
            <Button
              startIcon={<AddIcon />}
              sx={darkPillSx}
              onClick={() => navigate(clinicId ? `/reception/book?clinicId=${clinicId}&date=${date}` : "/reception/book")}
            >
              Book appointment
            </Button>
          </Stack>
        }
      />

      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5, alignItems: "center", mb: 3 }}>
        <Box sx={{ minWidth: 200, flex: { xs: "1 1 100%", sm: "0 1 260px" }, ...pillFieldSx }}>
          <ClinicSelect value={clinicId} onChange={(v) => setClinicId(valueOf(v))} label="Clinic" fullWidth />
        </Box>
        <TextField
          label="Date"
          type="date"
          size="small"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ flex: { xs: "1 1 140px", sm: "0 0 auto" }, ...pillFieldSx }}
        />
        {!isToday && (
          <Button size="small" onClick={() => setDate(ymd())} sx={lightPillSx}>
            Back to today
          </Button>
        )}
        <Box sx={{ flexGrow: 1 }} />
        <Typography variant="caption" color="text.secondary">
          {updated ? `Updated ${hhmm(updated)} · refreshes every 60 s` : "Refreshes every 60 s"}
        </Typography>
        <Button
          size="small"
          startIcon={<RefreshIcon />}
          onClick={refreshAll}
          disabled={queue.loading || dash.loading}
          sx={lightPillSx}
        >
          Refresh
        </Button>
      </Box>

      {!clinicId && (
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          Choose a clinic to see its day.
        </Typography>
      )}

      {dash.error && <ErrorAlert error={dash.error} />}
      {dash.loading && !dash.data ? <LoadingBlock /> : dashData && <Kpis dash={dashData} />}

      <Box
        sx={{
          display: "grid",
          gap: { xs: 2, md: 3 },
          gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 2fr) minmax(300px, 1fr)" },
          alignItems: "start",
        }}
      >
        <Stack spacing={{ xs: 2, md: 3 }} sx={{ minWidth: 0 }}>
          {dashData && <LoadCard dash={dashData} />}
          {queue.error && <ErrorAlert error={queue.error} />}
          {queue.loading && !queue.data ? (
            <LoadingBlock />
          ) : (
            clinicId &&
            queue.data && <DailyQueue rows={rows} total={queue.data?.total ?? rows.length} onChanged={refreshAll} />
          )}
        </Stack>
        <Stack spacing={{ xs: 2, md: 3 }} sx={{ minWidth: 0 }}>
          {dashData && <NeedsAttention followUps={dashData.followUps} onReview={scrollToFollowUps} />}
          {dashData && isToday && <Upcoming rows={dashData.upcoming} queueRows={rows} />}
          <Box id="reception-follow-ups" sx={{ scrollMarginTop: 88 }}>
            {dashData && <FollowUpsPanel followUps={dashData.followUps} />}
          </Box>
        </Stack>
      </Box>
    </Box>
  );
}
