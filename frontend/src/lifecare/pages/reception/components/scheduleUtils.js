// Helpers for the schedule calendar: which roster rows / exceptions apply on a given day,
// visible hour range, overlap handling and block styling.
import { alpha } from "@mui/material/styles";
import { hmToMin, idOf, isActiveStatus, minutesOfDay, parseYMD, weekdayOf, ymd } from "./f2utils";

export const PX_PER_MIN = 1.2; // 72 px per hour
export const MIN_COL_WIDTH = 150;
export const AXIS_WIDTH = 56;

const rowDay = (dateStr, iso) => dateStr || (iso ? ymd(iso) : "");

/** Roster rows that apply to providerId on day (YYYY-MM-DD). */
export function rostersFor(rosters, providerId, day) {
  const wd = weekdayOf(day);
  return (rosters || []).filter((r) => {
    if (r.isActive === false) return false;
    if (Number(r.weekday) !== wd) return false;
    if (providerId && idOf(r.provider) !== providerId && idOf(r.providerId) !== providerId) return false;
    const from = rowDay(r.effectiveFromDate, r.effectiveFrom);
    const to = rowDay(r.effectiveToDate, r.effectiveTo);
    if (from && day < from) return false;
    if (to && day > to) return false;
    return true;
  });
}

/** Leave / blocked intervals for providerId on day, as minute ranges clipped to the day. */
export function exceptionRanges(exceptions, providerId, clinicId, day) {
  const dayStart = parseYMD(day);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);
  return (exceptions || [])
    .filter((x) => idOf(x.provider) === providerId || idOf(x.providerId) === providerId)
    .filter((x) => {
      const xClinic = idOf(x.clinic) || idOf(x.clinicId);
      return !xClinic || xClinic === clinicId; // no clinic = applies to all clinics
    })
    .map((x) => ({ x, s: new Date(x.startAt), e: new Date(x.endAt) }))
    .filter(({ s, e }) => s < dayEnd && e > dayStart)
    .map(({ x, s, e }) => ({
      start: s <= dayStart ? 0 : minutesOfDay(s),
      end: e >= dayEnd ? 24 * 60 : minutesOfDay(e),
      label: x.type === "blocked" ? "Blocked" : "Leave",
      reason: x.reason,
    }));
}

/** Clinic opening hours for the weekday of day, or null when closed / unknown. */
export function openingFor(clinic, day) {
  const wd = weekdayOf(day);
  const oh = (clinic?.openingHours || []).find((h) => Number(h.weekday) === wd);
  return oh ? { start: hmToMin(oh.open), end: hmToMin(oh.close) } : null;
}

/** Visible minute range for a day: opening hours widened to include rosters and appointments. */
export function visibleRange({ opening, rosterRows, appointments }) {
  let start = opening ? opening.start : Infinity;
  let end = opening ? opening.end : -Infinity;
  (rosterRows || []).forEach((r) => {
    start = Math.min(start, hmToMin(r.start));
    end = Math.max(end, hmToMin(r.end));
  });
  (appointments || []).forEach((a) => {
    start = Math.min(start, minutesOfDay(a.startAt));
    const e = minutesOfDay(a.endAt);
    end = Math.max(end, e === 0 ? 24 * 60 : e);
  });
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    start = 8 * 60;
    end = 18 * 60;
  }
  start = Math.max(0, Math.floor(start / 60) * 60);
  end = Math.min(24 * 60, Math.ceil(end / 60) * 60);
  return { start, end };
}

const overlaps = (a, b) => new Date(a.startAt) < new Date(b.endAt) && new Date(b.startAt) < new Date(a.endAt);

/**
 * Horizontal placement: active appointments take the full column; inactive ones (cancelled,
 * rescheduled) sit in a faded strip on the right when they share time with an active one.
 */
export function layoutBlocks(appts) {
  const active = appts.filter((a) => isActiveStatus(a.status) || a.status === "no_show");
  const inactive = appts.filter((a) => !active.includes(a));
  return [
    ...inactive.map((a) => {
      const shared = active.some((b) => overlaps(a, b));
      return { appt: a, left: shared ? "62%" : "2px", right: "2px", z: 1 };
    }),
    ...active.map((a) => {
      const shared = inactive.some((b) => overlaps(a, b));
      return { appt: a, left: "2px", right: shared ? "40%" : "2px", z: 2 };
    }),
  ];
}

/** sx for an appointment block by service colour + status. */
export function blockSx(appt, theme) {
  const color = appt.service?.color || theme.palette.primary.main;
  const base = {
    borderLeft: `4px solid ${color}`,
    bgcolor: alpha(color, 0.16),
    color: "text.primary",
  };
  switch (appt.status) {
    case "attended":
      return { ...base, bgcolor: color, color: theme.palette.getContrastText(color) };
    case "checked_in":
      return { ...base, bgcolor: alpha(color, 0.32), boxShadow: `inset 0 0 0 2px ${alpha(color, 0.9)}` };
    case "no_show":
      return { ...base, bgcolor: alpha(theme.palette.error.main, 0.06), boxShadow: `inset 0 0 0 2px ${theme.palette.error.main}` };
    case "cancelled":
    case "late_cancelled":
    case "rescheduled":
      return { ...base, opacity: 0.5, textDecoration: "line-through", bgcolor: alpha(color, 0.08) };
    default:
      return base;
  }
}

export const BREAK_SHADE = (theme) =>
  `repeating-linear-gradient(45deg, ${alpha(theme.palette.text.primary, 0.07)} 0 6px, transparent 6px 12px)`;
