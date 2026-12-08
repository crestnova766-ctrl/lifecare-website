// Day calendar: time axis (clinic hours) x provider columns. Appointment blocks positioned by
// start/end; roster gaps and breaks shaded; click free rostered time to book.
import { Link as RouterLink } from "react-router-dom";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { hhmm, hmToMin, isActiveStatus, minToHm, minutesOfDay, plural, ymd } from "./f2utils";
import {
  AXIS_WIDTH,
  BREAK_SHADE,
  MIN_COL_WIDTH,
  PX_PER_MIN,
  blockSx,
  exceptionRanges,
  layoutBlocks,
  rostersFor,
} from "./scheduleUtils";

// Free slots are offered on a 15-minute grid; snap clicks to it so the booking page can preselect.
const SLOT_GRID_MIN = 15;

const STATUS_TEXT = {
  booked: "Booked",
  checked_in: "Checked in",
  attended: "Attended",
  no_show: "No-show",
  cancelled: "Cancelled",
  late_cancelled: "Late cancellation",
  rescheduled: "Rescheduled",
};

function freeSlotCount(cap) {
  if (!cap) return null;
  if (Array.isArray(cap.freeSlots)) return cap.freeSlots.length;
  return typeof cap.freeSlots === "number" ? cap.freeSlots : null;
}

function ProviderColumn({ provider, day, range, appts, rosters, rostersKnown, exceptions, clinicId, capacity, onEmptyClick }) {
  const theme = useTheme();
  const height = (range.end - range.start) * PX_PER_MIN;
  const top = (min) => (Math.max(min, range.start) - range.start) * PX_PER_MIN;
  const span = (s, e) => Math.max((Math.min(e, range.end) - Math.max(s, range.start)) * PX_PER_MIN, 0);

  const windows = rostersFor(rosters, provider._id, day);
  const breaks = windows.flatMap((r) => (r.breaks || []).map((b) => ({ start: hmToMin(b.start), end: hmToMin(b.end), label: b.label || "Break" })));
  const away = exceptionRanges(exceptions, provider._id, clinicId, day);
  const blocks = layoutBlocks(appts);
  const free = freeSlotCount(capacity);

  const isWorking = (min) => {
    if (!rostersKnown) return true;
    const inWindow = windows.some((r) => min >= hmToMin(r.start) && min < hmToMin(r.end));
    const inBreak = breaks.some((b) => min >= b.start && min < b.end);
    const inAway = away.some((b) => min >= b.start && min < b.end);
    return inWindow && !inBreak && !inAway;
  };
  const isTaken = (min) =>
    appts.some((a) => isActiveStatus(a.status) && min >= minutesOfDay(a.startAt) && min < minutesOfDay(a.endAt));

  const handleClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const raw = range.start + y / PX_PER_MIN;
    const min = Math.floor(raw / SLOT_GRID_MIN) * SLOT_GRID_MIN;
    onEmptyClick({ provider, min, working: isWorking(min), taken: isTaken(min) });
  };

  const now = new Date();
  const nowMin = day === ymd(now) ? minutesOfDay(now) : null;

  return (
    <Box sx={{ flex: `1 0 ${MIN_COL_WIDTH}px`, minWidth: MIN_COL_WIDTH, borderLeft: 1, borderColor: "divider" }}>
      <Box sx={{ height: 64, px: 1, py: 0.5, borderBottom: 1, borderColor: "divider", overflow: "hidden" }}>
        <Typography variant="subtitle2" noWrap title={provider.displayName}>
          {provider.displayName || provider.code || "Provider"}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap component="div">
          {windows.length
            ? windows.map((r) => `${r.start}-${r.end}`).join(", ")
            : rostersKnown
              ? "Not working this day"
              : ""}
          {free != null ? ` · ${plural(free, "free slot")}` : ""}
        </Typography>
        <Button
          size="small"
          sx={{ p: 0, minWidth: 0, fontSize: 12 }}
          component={RouterLink}
          to={`/reception/book?clinicId=${clinicId}&providerId=${provider._id}&date=${day}`}
          aria-label={`Book with ${provider.displayName || "this provider"} on ${day}`}
        >
          Book
        </Button>
      </Box>
      <Box
        onClick={handleClick}
        sx={{
          position: "relative",
          height,
          cursor: "pointer",
          bgcolor: rostersKnown ? "action.hover" : "background.paper",
          backgroundImage: `repeating-linear-gradient(to bottom, ${theme.palette.divider} 0 1px, transparent 1px ${60 * PX_PER_MIN}px)`,
        }}
        aria-label={`${provider.displayName} schedule. Click a free time to book.`}
      >
        {rostersKnown &&
          windows.map((r, i) => (
            <Box
              key={`w${i}`}
              sx={{
                position: "absolute",
                left: 0,
                right: 0,
                top: top(hmToMin(r.start)),
                height: span(hmToMin(r.start), hmToMin(r.end)),
                bgcolor: "background.paper",
                backgroundImage: `repeating-linear-gradient(to bottom, ${theme.palette.divider} 0 1px, transparent 1px ${60 * PX_PER_MIN}px)`,
                backgroundPosition: `0 ${-((hmToMin(r.start) - range.start) * PX_PER_MIN)}px`,
                pointerEvents: "none",
              }}
            />
          ))}
        {[...breaks, ...away].map((b, i) => (
          <Box
            key={`b${i}`}
            sx={{
              position: "absolute",
              left: 0,
              right: 0,
              top: top(b.start),
              height: span(b.start, b.end),
              backgroundImage: BREAK_SHADE(theme),
              bgcolor: "action.hover",
              pointerEvents: "none",
              overflow: "hidden",
            }}
          >
            <Typography variant="caption" color="text.secondary" sx={{ px: 0.5 }}>
              {b.label}
            </Typography>
          </Box>
        ))}
        {blocks.map(({ appt, left, right, z }) => {
          const s = minutesOfDay(appt.startAt);
          const eRaw = minutesOfDay(appt.endAt);
          const e = eRaw <= s ? 24 * 60 : eRaw;
          const h = Math.max(span(s, e) - 2, 18);
          const label = `${hhmm(appt.startAt)}-${hhmm(appt.endAt)} ${appt.patient?.refCode || ""} ${appt.patient?.alias || ""}, ${
            appt.service?.name || ""
          }, ${STATUS_TEXT[appt.status] || appt.status}${appt.needsReassignment ? ", needs reassignment" : ""}`;
          return (
            <Tooltip key={appt._id} title={label} placement="top" disableInteractive>
              <ButtonBase
                component={RouterLink}
                to={`/appointments/${appt._id}`}
                onClick={(ev) => ev.stopPropagation()}
                aria-label={label}
                sx={{
                  position: "absolute",
                  top: top(s) + 1,
                  height: h,
                  left,
                  right,
                  zIndex: z,
                  borderRadius: "10px",
                  px: 0.5,
                  py: 0.25,
                  display: "block",
                  textAlign: "left",
                  overflow: "hidden",
                  fontSize: 12,
                  lineHeight: 1.25,
                  outline: appt.needsReassignment ? `2px dashed ${theme.palette.warning.main}` : "none",
                  ...blockSx(appt, theme),
                }}
              >
                <Box component="span" sx={{ fontWeight: 600, display: "block", whiteSpace: "nowrap", textOverflow: "ellipsis", overflow: "hidden" }}>
                  {hhmm(appt.startAt)} {appt.patient?.refCode || ""}
                </Box>
                {h >= 34 && (
                  <Box component="span" sx={{ display: "block", whiteSpace: "nowrap", textOverflow: "ellipsis", overflow: "hidden" }}>
                    {appt.patient?.alias || ""} · {appt.service?.name || ""}
                  </Box>
                )}
              </ButtonBase>
            </Tooltip>
          );
        })}
        {nowMin != null && nowMin >= range.start && nowMin <= range.end && (
          <Box
            sx={{
              position: "absolute",
              left: 0,
              right: 0,
              top: top(nowMin),
              height: 2,
              bgcolor: "error.main",
              zIndex: 3,
              pointerEvents: "none",
            }}
            aria-hidden
          />
        )}
      </Box>
    </Box>
  );
}

export default function ScheduleDayView({ day, providers, appointments, rosters, rostersKnown, exceptions, clinicId, capacity, range, onEmptyClick }) {
  const height = (range.end - range.start) * PX_PER_MIN;
  const hours = [];
  for (let m = range.start; m < range.end; m += 60) hours.push(m);
  const capByProvider = new Map((capacity || []).map((c) => [String(c.providerId), c]));

  return (
    <Box sx={{ overflowX: "auto", border: "1px solid", borderColor: "rgba(41, 45, 50, 0.08)", borderRadius: "16px", bgcolor: "background.paper" }}>
      <Box sx={{ display: "flex", minWidth: AXIS_WIDTH + providers.length * MIN_COL_WIDTH }}>
        <Box
          sx={{
            width: AXIS_WIDTH,
            flex: `0 0 ${AXIS_WIDTH}px`,
            position: "sticky",
            left: 0,
            zIndex: 4,
            bgcolor: "background.paper",
            borderRight: 1,
            borderColor: "divider",
          }}
        >
          <Box sx={{ height: 64, borderBottom: 1, borderColor: "divider" }} />
          <Box sx={{ position: "relative", height }}>
            {hours.map((m) => (
              <Typography
                key={m}
                variant="caption"
                color="text.secondary"
                sx={{ position: "absolute", top: (m - range.start) * PX_PER_MIN + 2, right: 6 }}
              >
                {minToHm(m)}
              </Typography>
            ))}
          </Box>
        </Box>
        {providers.map((p) => (
          <ProviderColumn
            key={p._id}
            provider={p}
            day={day}
            range={range}
            appts={appointments.filter((a) => String(a.provider?._id) === String(p._id))}
            rosters={rosters}
            rostersKnown={rostersKnown}
            exceptions={exceptions}
            clinicId={clinicId}
            capacity={capByProvider.get(String(p._id))}
            onEmptyClick={onEmptyClick}
          />
        ))}
      </Box>
    </Box>
  );
}
