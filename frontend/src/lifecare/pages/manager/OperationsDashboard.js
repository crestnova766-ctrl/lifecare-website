// Manager landing page: one clinic, one day. Demand vs capacity, cancellations and follow-ups.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import RefreshIcon from "@mui/icons-material/Refresh";
import InsightsIcon from "@mui/icons-material/Insights";
import ScienceIcon from "@mui/icons-material/Science";
import EventNoteIcon from "@mui/icons-material/EventNote";
import GroupsIcon from "@mui/icons-material/Groups";
import EventAvailableIcon from "@mui/icons-material/EventAvailable";
import EventBusyIcon from "@mui/icons-material/EventBusy";
import AssignmentLateIcon from "@mui/icons-material/AssignmentLate";
import NotificationsOffOutlinedIcon from "@mui/icons-material/NotificationsOffOutlined";
import api from "../../api/client";
import { ClinicSelect, EmptyState, ErrorAlert, KpiCard, LoadingBlock, PageHeader } from "../../components";
import { ChartCard, PillSelect, chartColors } from "../../components/charts";
import { cancelReasonLabel, fmtDateTime, fmtMinutes, fmtPct, fmtTime, reminderProblemLabel, statusLabel } from "../../utils/format";
import OpsAppointmentList from "./components/OpsAppointmentList";
import { BY_HOUR_VIEWS, OpsByHourChart, OpsByHourLegend, OpsStatusDonut } from "./components/OpsCharts";
import { useManagedClinicId, ymdLocal } from "./components/OpsShared";
import { CountBadge, HighlightPanel, ScheduleList, SectionCard } from "./components/MgmtUi";

const REFRESH_MS = 60000;

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const oneDecimal = (v) => {
  const n = num(v);
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
};

function FollowUpHeading({ label, count, tone, action }) {
  return (
    <Stack direction="row" alignItems="center" gap={1} sx={{ mt: 1.5, mb: 0.5 }}>
      <Typography variant="subtitle2" component="h3" sx={{ fontWeight: 500 }}>
        {label}
      </Typography>
      <CountBadge count={count} tone={tone} />
      {action ? <Box sx={{ ml: "auto" }}>{action}</Box> : null}
    </Stack>
  );
}

function FailedReminderList({ items, clinicId }) {
  const [expanded, setExpanded] = useState(false);
  const all = Array.isArray(items) ? items : [];
  const rows = expanded ? all : all.slice(0, 4);
  if (!all.length) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
        No failed reminders.
      </Typography>
    );
  }
  const to = `/manager/reminders?status=failed${clinicId ? `&clinicId=${clinicId}` : ""}`;
  const listItems = rows.map((r, i) => {
    const appt = r.appointment || (typeof r.appointmentId === "object" ? r.appointmentId : null);
    const patient = r.patient || (typeof r.patientId === "object" ? r.patientId : null) || appt?.patient;
    const who = [patient?.refCode, patient?.alias].filter(Boolean).join(" · ") || appt?.refCode || "Reminder";
    const channel = r.channel === "sms_sim" ? "SMS" : r.channel === "email_sim" ? "Email" : r.channel;
    return {
      key: r._id || i,
      to,
      color: chartColors.amber,
      icon: <NotificationsOffOutlinedIcon fontSize="small" />,
      title: who,
      subtitle: [channel, appt?.startAt ? `appointment ${fmtDateTime(appt.startAt)}` : "", reminderProblemLabel(r.failureReason)].filter(Boolean).join(" · "),
      meta: r.scheduledFor ? fmtTime(r.scheduledFor) : "",
      metaSub: r.scheduledFor ? "due" : "",
    };
  });
  return (
    <>
      <ScheduleList items={listItems} dense />
      {all.length > 4 ? (
        <Button size="small" variant="text" onClick={() => setExpanded((v) => !v)} sx={{ mt: 0.5 }}>
          {expanded ? "Show fewer" : `Show all ${all.length}`}
        </Button>
      ) : null}
    </>
  );
}

function upcomingItems(list) {
  return (Array.isArray(list) ? list : []).slice(0, 6).map((a) => ({
    key: a._id,
    to: `/appointments/${a._id}`,
    color: a?.service?.color || chartColors.accent,
    tileLabel: (a?.service?.code || a?.service?.name || "AP").replace(/^SV-/, "").slice(0, 3).toUpperCase(),
    title: a?.service?.name || "Appointment",
    subtitle: [[a?.patient?.refCode, a?.patient?.alias].filter(Boolean).join(" · "), a?.provider?.displayName]
      .filter(Boolean)
      .join(" · "),
    meta: a?.startAt ? fmtTime(a.startAt) : "",
    metaSub: a?.status ? statusLabel(a.status) : "",
  }));
}

export default function OperationsDashboard() {
  const [clinicId, setClinicId] = useManagedClinicId();
  const [date, setDate] = useState(() => ymdLocal(new Date()));
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [hourView, setHourView] = useState("both");
  const reqId = useRef(0);

  const load = useCallback(
    async (silent = false) => {
      if (!clinicId) return;
      const id = ++reqId.current;
      if (!silent) setLoading(true);
      try {
        const res = await api.get("/dashboard/operational", { clinicId, date });
        if (id !== reqId.current) return;
        setData(res?.data || null);
        setError(null);
        setUpdatedAt(new Date());
      } catch (e) {
        if (id !== reqId.current) return;
        setError(e);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [clinicId, date]
  );

  useEffect(() => {
    setData(null);
    load(false);
  }, [load]);

  useEffect(() => {
    const t = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      load(true);
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const isToday = data?.isToday ?? date === ymdLocal(new Date());
  const counts = data?.counts || {};
  const demand = data?.expectedDemand || {};
  const capacity = data?.capacity || {};
  const followUps = data?.followUps || {};
  const needsReassignment = followUps.needsReassignment || [];
  const noShowSuggestions = followUps.noShowSuggestions || [];
  const failedReminders = followUps.failedReminders || [];
  const followUpTotal =
    followUps.total ?? needsReassignment.length + noShowSuggestions.length + failedReminders.length;
  const cancelledCount = num(counts.cancelled) + num(counts.late_cancelled);
  const lateCount = num(counts.late_cancelled);

  const scrollToFollowUps = () => {
    const el = document.getElementById("ops-follow-ups");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const headerActions = (
    <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
      <Box sx={{ minWidth: 200 }}>
        <ClinicSelect value={clinicId} onChange={setClinicId} label="Clinic" />
      </Box>
      <TextField
        type="date"
        size="small"
        label="Day"
        value={date}
        onChange={(e) => e.target.value && setDate(e.target.value)}
        slotProps={{ inputLabel: { shrink: true } }}
        sx={{ width: 170 }}
      />
      <Tooltip title="Refresh now">
        <span>
          <IconButton aria-label="Refresh dashboard" onClick={() => load(false)} disabled={!clinicId || loading}>
            <RefreshIcon />
          </IconButton>
        </span>
      </Tooltip>
    </Stack>
  );

  return (
    <Box>
      <PageHeader
        title="Operations dashboard"
        subtitle={
          data?.clinic?.name
            ? `${data.clinic.name}: bookings, free time and things to follow up for ${isToday ? "today" : date}`
            : "Bookings, free time and things to follow up for one clinic and day"
        }
        actions={headerActions}
      />

      {error ? (
        <Box sx={{ mb: 2 }}>
          <ErrorAlert error={error} />
        </Box>
      ) : null}

      {!clinicId ? (
        <EmptyState title="No clinic selected" message="Choose a clinic to see its operations for the day." />
      ) : loading && !data ? (
        <LoadingBlock />
      ) : !data ? (
        error ? null : (
          <EmptyState title="No data" message="There is nothing to show for this clinic and day." />
        )
      ) : (
        <Box
          sx={{
            display: "grid",
            gap: { xs: 2, md: 2.5 },
            gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 360px" },
            alignItems: "start",
          }}
        >
          {/* Main column */}
          <Stack sx={{ gap: { xs: 2, md: 2.5 }, minWidth: 0 }}>
            <Box
              sx={{
                display: "grid",
                gap: { xs: 2, md: 2.5 },
                gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", xl: "repeat(4, minmax(0, 1fr))" },
              }}
            >
              <KpiCard
                label={isToday ? "Today's appointments" : "Appointments"}
                icon={<EventNoteIcon fontSize="small" />}
                value={num(counts.total)}
                hint={`${num(counts.booked)} booked · ${num(counts.attended)} attended`}
                tooltip={`${num(counts.booked)} booked · ${num(counts.checked_in)} checked in · ${num(counts.attended)} attended · ${num(counts.no_show)} no-show`}
              />
              <KpiCard
                label="Likely to attend"
                icon={<GroupsIcon fontSize="small" />}
                value={oneDecimal(demand.expectedAttendance)}
                hint={Math.round(num(demand.expectedNoShows)) > 0 ? `About ${Math.round(num(demand.expectedNoShows))} may not turn up` : "All expected to attend"}
                tooltip={`${num(demand.booked)} booked, minus about ${oneDecimal(demand.expectedNoShows)} who usually do not turn up${
                  demand.trailingNoShowRate?.value != null
                    ? ` (${fmtPct(demand.trailingNoShowRate.value)} missed appointments in the last 90 days)`
                    : ""
                } · on average ${oneDecimal(demand.historicUnmetPerDay)} patients a day could not be booked`}
              />
              <KpiCard
                label="Free slots"
                icon={<EventAvailableIcon fontSize="small" />}
                value={num(capacity.unusedSlots)}
                hint={`${fmtMinutes(num(capacity.unusedMinutes))} of ${fmtMinutes(num(capacity.rosteredMinutes))} free`}
                tooltip={`${num(capacity.slotMinutes) || 15}-minute slots · ${fmtMinutes(
                  num(capacity.unusedMinutes)
                )} free out of ${fmtMinutes(num(capacity.rosteredMinutes))} of working time (after breaks and leave)`}
                tone={num(capacity.unusedSlots) > 0 ? "info" : undefined}
              />
              <KpiCard
                label="Cancellations"
                icon={<EventBusyIcon fontSize="small" />}
                value={cancelledCount}
                hint={`incl. ${lateCount} late`}
                tooltip="A late cancellation is one made too close to the appointment, under the clinic's rules."
                tone={lateCount > 0 ? "warning" : undefined}
              />
            </Box>

            <ChartCard
              id="ops-by-hour"
              title="Bookings and free slots by hour"
              subtitle={`Appointments starting each hour, compared with the ${num(capacity.slotMinutes) || 15}-minute slots available.`}
              action={<PillSelect value={hourView} onChange={setHourView} options={BY_HOUR_VIEWS} label="Chart view" />}
              height={null}
              footer={<OpsByHourLegend view={hourView} />}
            >
              <OpsByHourChart byHour={data.byHour} view={hourView} height={290} />
            </ChartCard>

            <Box
              sx={{
                display: "grid",
                gap: { xs: 2, md: 2.5 },
                gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1fr) minmax(0, 1fr)" },
              }}
            >
              <SectionCard title="Appointments by status" subtitle="Everything booked for this day.">
                <OpsStatusDonut counts={counts} />
              </SectionCard>
              <SectionCard
                title="Cancellations"
                subtitle="Late means cancelled too close to the appointment, under the clinic's rules."
                action={<CountBadge count={cancelledCount} tone={lateCount > 0 ? "warning" : "default"} />}
              >
                <OpsAppointmentList
                  items={data.cancellations}
                  limit={5}
                  emptyText="No cancellations for this day."
                  extra={(a) =>
                    [cancelReasonLabel(a.cancelReasonCode), a.cancelledAt ? `cancelled ${fmtDateTime(a.cancelledAt)}` : ""]
                      .filter(Boolean)
                      .join(" · ")
                  }
                />
              </SectionCard>
            </Box>

            <SectionCard
              id="ops-follow-ups"
              title="Follow-ups"
              subtitle="Things someone needs to sort out. Open an item to deal with it."
              action={<CountBadge count={num(followUpTotal)} tone="warning" />}
            >
              {num(followUpTotal) === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
                  All clear: nothing needs reassignment, no suspected no-shows and no failed reminders.
                </Typography>
              ) : null}
              <FollowUpHeading label="Need a new time" count={needsReassignment.length} tone="warning" />
              <OpsAppointmentList
                items={needsReassignment}
                limit={6}
                showDate
                emptyText="No appointments need a new time."
                extra={(a) => a.reassignmentReason || "Clinician's hours changed"}
              />
              <Divider sx={{ my: 1.5 }} />
              <FollowUpHeading label="Possible no-shows" count={noShowSuggestions.length} tone="error" />
              <OpsAppointmentList
                items={noShowSuggestions}
                emptyText="Everyone due so far has arrived."
                extra={() => "Not arrived after the start time"}
              />
              <Divider sx={{ my: 1.5 }} />
              <FollowUpHeading
                label="Failed reminders"
                count={failedReminders.length}
                tone="warning"
                action={
                  <Button size="small" variant="text" component={RouterLink} to={`/manager/reminders?status=failed&clinicId=${clinicId}`}>
                    Reminders
                  </Button>
                }
              />
              <FailedReminderList items={failedReminders} clinicId={clinicId} />
            </SectionCard>
          </Stack>

          {/* Right column */}
          <Stack sx={{ gap: { xs: 2, md: 2.5 }, minWidth: 0 }}>
            <HighlightPanel
              title={num(followUpTotal) > 0 ? "Needs attention" : "All clear"}
              badge={`${num(followUpTotal)} follow-up${num(followUpTotal) === 1 ? "" : "s"}`}
              ctaLabel={num(followUpTotal) > 0 ? "Review follow-ups" : "Open analytics"}
              ctaIcon={num(followUpTotal) > 0 ? <AssignmentLateIcon /> : <InsightsIcon />}
              onCta={num(followUpTotal) > 0 ? scrollToFollowUps : undefined}
              ctaTo={num(followUpTotal) > 0 ? undefined : "/manager/analytics"}
              footer={
                <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
                  {[
                    { label: "need a new time", value: needsReassignment.length },
                    { label: "not arrived", value: noShowSuggestions.length },
                    { label: "failed reminders", value: failedReminders.length },
                  ].map((x) => (
                    <Box
                      key={x.label}
                      sx={{ bgcolor: "rgba(255,255,255,0.7)", borderRadius: 999, px: 1.5, py: 0.5, typography: "caption", color: chartColors.ink }}
                    >
                      <Box component="span" sx={{ fontWeight: 600 }}>
                        {x.value}
                      </Box>{" "}
                      {x.label}
                    </Box>
                  ))}
                </Stack>
              }
            >
              {num(followUpTotal) > 0
                ? "Appointments hit by changes to working hours, patients who have not arrived, and reminders that failed."
                : "Nothing to rebook, everyone due has arrived and no reminders failed today."}
            </HighlightPanel>

            <SectionCard
              title={isToday ? "Next appointments" : "Upcoming"}
              subtitle={isToday ? "Booked and checked-in patients due in the next 2 hours." : "Only shown when viewing today."}
            >
              <ScheduleList
                items={upcomingItems(data.upcoming)}
                emptyText={isToday ? "No appointments in the next 2 hours." : "Switch to today to see upcoming arrivals."}
              />
            </SectionCard>

            <SectionCard title="Planning" subtitle="Look further ahead.">
              <Stack sx={{ gap: 1 }}>
                <Button variant="outlined" startIcon={<InsightsIcon />} component={RouterLink} to="/manager/analytics" fullWidth>
                  Analytics
                </Button>
                <Button variant="outlined" startIcon={<ScienceIcon />} component={RouterLink} to="/manager/scenarios" fullWidth>
                  Capacity scenarios
                </Button>
              </Stack>
              <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1.5 }}>
                {updatedAt ? `Updated ${fmtTime(updatedAt)} · refreshes every 60 s` : "Refreshes every 60 s"}
              </Typography>
            </SectionCard>
          </Stack>
        </Box>
      )}
    </Box>
  );
}
