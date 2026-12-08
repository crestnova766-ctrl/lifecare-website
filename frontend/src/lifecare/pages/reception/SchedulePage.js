// Schedule calendar for a clinic: Day view (time axis x provider columns) and Week view
// (providers x days). Click an appointment to open it; click free rostered time to book.
import { useMemo, useState } from "react";
import { Link as RouterLink, useNavigate, useSearchParams } from "react-router-dom";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Snackbar from "@mui/material/Snackbar";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import RefreshIcon from "@mui/icons-material/Refresh";
import api from "../../api/client";
import { ClinicSelect, EmptyState, ErrorAlert, LoadingBlock, PageHeader } from "../../components";
import ScheduleDayView from "./components/ScheduleDayView";
import ScheduleWeekView from "./components/ScheduleWeekView";
import { PillToggle, SoftCard, darkPillSx, lightPillSx, pillFieldSx, ui } from "./components/frontdeskUi";
import { openingFor, rostersFor, visibleRange } from "./components/scheduleUtils";
import {
  addDays,
  dayLabel,
  idOf,
  listOf,
  longDayLabel,
  minToHm,
  startOfWeek,
  useClinicChoice,
  useLiveData,
  valueOf,
  ymd,
} from "./components/f2utils";

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function Legend() {
  const items = [
    { label: "Booked", sx: { bgcolor: "action.selected", borderLeft: 4, borderLeftColor: "primary.main" } },
    { label: "Checked in", sx: { bgcolor: "action.selected", border: 2, borderColor: "primary.main" } },
    { label: "Attended", sx: { bgcolor: "primary.main" } },
    { label: "No-show", sx: { border: 2, borderColor: "error.main" } },
    { label: "Cancelled / moved", sx: { bgcolor: "action.hover", opacity: 0.5 } },
    { label: "Not working / break", sx: { bgcolor: "action.hover" } },
  ];
  return (
    <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1.5, mt: 1.5 }} aria-label="Legend">
      {items.map((i) => (
        <Stack key={i.label} direction="row" spacing={0.75} alignItems="center">
          <Box sx={{ width: 16, height: 12, borderRadius: "4px", ...i.sx }} />
          <Typography variant="caption" color="text.secondary">
            {i.label}
          </Typography>
        </Stack>
      ))}
      <Typography variant="caption" color="text.secondary">
        Block colour shows the service.
      </Typography>
    </Stack>
  );
}

export default function SchedulePage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { clinicId, setClinicId } = useClinicChoice();
  const today = ymd();
  const dateParam = params.get("date");
  const date = dateParam && YMD_RE.test(dateParam) ? dateParam : today;
  const view = params.get("view") === "week" ? "week" : "day";
  const providerFilter = params.get("providerId") || "";
  const [toast, setToast] = useState("");

  const setParam = (changes) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
        return next;
      },
      { replace: true }
    );
  };

  const weekStart = startOfWeek(date);
  const from = view === "week" ? weekStart : date;
  const to = view === "week" ? addDays(weekStart, 6) : date;

  const clinicRes = useLiveData(() => (clinicId ? api.get(`/clinics/${clinicId}`) : Promise.resolve(null)), `c|${clinicId}`);
  const providersRes = useLiveData(
    () => (clinicId ? api.get("/providers", { clinicId, active: "true" }) : Promise.resolve(null)),
    `p|${clinicId}`
  );
  const rostersRes = useLiveData(
    () => (clinicId ? api.get("/rosters", { clinicId }).catch(() => ({ data: null })) : Promise.resolve(null)),
    `r|${clinicId}`
  );
  const exceptionsRes = useLiveData(
    () =>
      clinicId
        ? api.get("/rosters/exceptions", { clinicId, from, to }).catch(() => ({ data: [] }))
        : Promise.resolve(null),
    `x|${clinicId}|${from}|${to}`
  );
  const apptRes = useLiveData(
    () =>
      clinicId
        ? api.get("/appointments", {
            clinicId,
            providerId: providerFilter,
            ...(view === "week" ? { from, to } : { date }),
            limit: 500,
          })
        : Promise.resolve(null),
    `a|${clinicId}|${providerFilter}|${view}|${from}|${to}`,
    { intervalMs: 60 * 1000 }
  );
  const capacityRes = useLiveData(
    () =>
      clinicId && view === "day"
        ? api.get("/availability/capacity", { clinicId, date }).catch(() => ({ data: [] }))
        : Promise.resolve(null),
    `cap|${clinicId}|${view}|${date}`
  );

  const clinic = clinicRes.data?.data || null;
  const rostersKnown = Array.isArray(rostersRes.data?.data);
  const rosters = rostersKnown ? rostersRes.data.data : [];
  const exceptions = listOf(exceptionsRes.data);
  const appointments = useMemo(
    () =>
      listOf(apptRes.data)
        .filter((a) => {
          const d = ymd(a.startAt);
          return d >= from && d <= to;
        })
        .sort((a, b) => new Date(a.startAt) - new Date(b.startAt)),
    [apptRes.data, from, to]
  );
  const total = apptRes.data?.total ?? appointments.length;

  const allProviders = useMemo(() => {
    const map = new Map();
    listOf(providersRes.data).forEach((p) => map.set(idOf(p), { ...p, _id: idOf(p) }));
    appointments.forEach((a) => {
      const id = idOf(a.provider);
      if (id && !map.has(id)) map.set(id, { _id: id, displayName: a.provider.displayName, code: a.provider.code });
    });
    return [...map.values()].sort((a, b) => String(a.displayName).localeCompare(String(b.displayName)));
  }, [providersRes.data, appointments]);
  const providers = providerFilter ? allProviders.filter((p) => p._id === providerFilter) : allProviders;

  const opening = openingFor(clinic, date);
  const range = visibleRange({
    opening,
    rosterRows: providers.flatMap((p) => rostersFor(rosters, p._id, date)),
    appointments,
  });

  const shift = (n) => setParam({ date: addDays(date, view === "week" ? 7 * n : n) });
  const reloadAll = () => {
    apptRes.reload();
    capacityRes.reload();
    exceptionsRes.reload();
  };

  const onEmptyClick = ({ provider, min, working, taken }) => {
    const time = minToHm(min);
    const when = new Date(`${date}T${time}:00`);
    if (when < new Date()) {
      setToast(`${time} has already passed. Choose a future time.`);
      return;
    }
    if (taken) {
      setToast(`${provider.displayName} already has an appointment at ${time}.`);
      return;
    }
    if (!working) {
      setToast(`${provider.displayName} is not available at ${time} (not rostered, on a break or on leave).`);
      return;
    }
    navigate(`/reception/book?clinicId=${clinicId}&providerId=${provider._id}&date=${date}&time=${time}`);
  };

  const onOpenDay = (day, providerId) => {
    setParam({ view: "day", date: day, providerId: providerId || providerFilter });
  };

  const loading = (apptRes.loading && !apptRes.data) || (providersRes.loading && !providersRes.data);
  const error = apptRes.error || providersRes.error || clinicRes.error;

  return (
    <Box sx={{ minWidth: 0 }}>
      <PageHeader
        title="Schedule"
        subtitle={
          view === "week"
            ? `Week of ${dayLabel(weekStart)} to ${dayLabel(addDays(weekStart, 6))}${clinic?.name ? ` · ${clinic.name}` : ""}`
            : `${longDayLabel(date)}${clinic?.name ? ` · ${clinic.name}` : ""}`
        }
        actions={
          <Button
            startIcon={<AddIcon />}
            sx={darkPillSx}
            component={RouterLink}
            to={`/reception/book?clinicId=${clinicId}&date=${date}${providerFilter ? `&providerId=${providerFilter}` : ""}`}
          >
            Book appointment
          </Button>
        }
      />

      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5, alignItems: "center", mb: 3 }}>
        <Box sx={{ minWidth: 200, flex: { xs: "1 1 100%", sm: "0 1 240px" }, ...pillFieldSx }}>
          <ClinicSelect
            value={clinicId}
            onChange={(v) => {
              setClinicId(valueOf(v));
              setParam({ providerId: "" });
            }}
            label="Clinic"
            size="small"
            fullWidth
          />
        </Box>
        <TextField
          select
          size="small"
          label="Provider"
          value={allProviders.some((p) => p._id === providerFilter) ? providerFilter : ""}
          onChange={(e) => setParam({ providerId: e.target.value })}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          sx={{ minWidth: 180, flex: { xs: "1 1 160px", sm: "0 0 auto" }, ...pillFieldSx }}
        >
          <MenuItem value="">All providers</MenuItem>
          {allProviders.map((p) => (
            <MenuItem key={p._id} value={p._id}>
              {p.displayName || p.code}
            </MenuItem>
          ))}
        </TextField>
        <PillToggle
          value={view}
          onChange={(v) => setParam({ view: v === "week" ? "week" : "" })}
          ariaLabel="Calendar view"
          options={[
            { value: "day", label: "Day" },
            { value: "week", label: "Week" },
          ]}
        />
        <Stack direction="row" spacing={0.75} alignItems="center">
          <Tooltip title={view === "week" ? "Previous week" : "Previous day"}>
            <IconButton
              onClick={() => shift(-1)}
              aria-label={view === "week" ? "Previous week" : "Previous day"}
              sx={{ bgcolor: ui.surface, border: "1px solid", borderColor: "rgba(41, 45, 50, 0.1)" }}
            >
              <ChevronLeftIcon />
            </IconButton>
          </Tooltip>
          <Button size="small" onClick={() => setParam({ date: "" })} sx={lightPillSx}>
            Today
          </Button>
          <Tooltip title={view === "week" ? "Next week" : "Next day"}>
            <IconButton
              onClick={() => shift(1)}
              aria-label={view === "week" ? "Next week" : "Next day"}
              sx={{ bgcolor: ui.surface, border: "1px solid", borderColor: "rgba(41, 45, 50, 0.1)" }}
            >
              <ChevronRightIcon />
            </IconButton>
          </Tooltip>
        </Stack>
        <TextField
          label="Date"
          type="date"
          size="small"
          value={date}
          onChange={(e) => e.target.value && setParam({ date: e.target.value === today ? "" : e.target.value })}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={pillFieldSx}
        />
        <Button size="small" startIcon={<RefreshIcon />} onClick={reloadAll} disabled={apptRes.loading} sx={lightPillSx}>
          Refresh
        </Button>
      </Box>

      {error && <ErrorAlert error={error} onRetry={reloadAll} />}
      {!clinicId ? (
        <EmptyState title="Choose a clinic" message="Select a clinic to see its schedule." />
      ) : loading ? (
        <LoadingBlock />
      ) : !apptRes.data || !providersRes.data ? null : providers.length === 0 ? (
        <EmptyState title="No providers" message="No active providers work at this clinic yet." />
      ) : (
        <SoftCard sx={{ minWidth: 0 }} contentSx={{ px: { xs: 1.5, sm: 2.5 } }}>
          {view === "day" && !opening && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              The clinic is closed on this day.
            </Typography>
          )}
          {view === "day" && appointments.length === 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              No appointments booked for this day. Click a free time to book.
            </Typography>
          )}
          {view === "day" ? (
            <ScheduleDayView
              day={date}
              providers={providers}
              appointments={appointments}
              rosters={rosters}
              rostersKnown={rostersKnown}
              exceptions={exceptions}
              clinicId={clinicId}
              capacity={listOf(capacityRes.data)}
              range={range}
              onEmptyClick={onEmptyClick}
            />
          ) : (
            <ScheduleWeekView
              weekStart={weekStart}
              providers={providers}
              appointments={appointments}
              rosters={rosters}
              rostersKnown={rostersKnown}
              onOpenDay={onOpenDay}
            />
          )}
          {total > listOf(apptRes.data).length && (
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
              Showing the first {listOf(apptRes.data).length} of {total} appointments. Filter by provider to see the rest.
            </Typography>
          )}
          <Legend />
        </SoftCard>
      )}

      <Snackbar open={!!toast} autoHideDuration={4000} onClose={() => setToast("")} message={toast} />
    </Box>
  );
}
