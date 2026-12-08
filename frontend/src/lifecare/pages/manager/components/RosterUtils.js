// Roster helpers: weekday labels (0 = Sunday, as stored), HH:MM maths and client-side validation.
export const WEEKDAYS = [
  { value: 1, label: "Monday", short: "Mon" },
  { value: 2, label: "Tuesday", short: "Tue" },
  { value: 3, label: "Wednesday", short: "Wed" },
  { value: 4, label: "Thursday", short: "Thu" },
  { value: 5, label: "Friday", short: "Fri" },
  { value: 6, label: "Saturday", short: "Sat" },
  { value: 0, label: "Sunday", short: "Sun" },
];

// Mon-first display order index for a stored weekday (0 = Sunday).
export const weekdayOrder = (wd) => (Number(wd) + 6) % 7;

export function weekdayLabel(wd, short = false) {
  const hit = WEEKDAYS.find((w) => w.value === Number(wd));
  if (!hit) return "?";
  return short ? hit.short : hit.label;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function toMin(hhmm) {
  if (!hhmm || !HHMM.test(hhmm)) return NaN;
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function fromMin(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function rosterMinutes(r) {
  const total = toMin(r.end) - toMin(r.start);
  const breaks = (r.breaks || []).reduce((s, b) => s + Math.max(0, toMin(b.end) - toMin(b.start)), 0);
  return Math.max(0, total - breaks);
}

// Returns { field: message } for the roster template form.
export function validateRosterForm(f) {
  const errs = {};
  const s = toMin(f.start);
  const e = toMin(f.end);
  if (Number.isNaN(s)) errs.start = "Use HH:MM";
  else if (s % 5) errs.start = "Use 5-minute steps, e.g. 09:05";
  if (Number.isNaN(e)) errs.end = "Use HH:MM";
  else if (e % 5) errs.end = "Use 5-minute steps, e.g. 17:00";
  if (!errs.start && !errs.end && e <= s) errs.end = "End must be after start";
  const breaks = f.breaks || [];
  const ranges = [];
  breaks.forEach((b, i) => {
    const bs = toMin(b.start);
    const be = toMin(b.end);
    if (Number.isNaN(bs) || Number.isNaN(be)) {
      errs[`breaks.${i}`] = "Enter both times";
      return;
    }
    if (bs % 5 || be % 5) errs[`breaks.${i}`] = "Use 5-minute steps";
    else if (be <= bs) errs[`breaks.${i}`] = "Break end must be after its start";
    else if (!errs.start && !errs.end && (bs < s || be > e)) errs[`breaks.${i}`] = "Break must be inside the working hours";
    else if (ranges.some(([a, z]) => bs < z && be > a)) errs[`breaks.${i}`] = "Breaks overlap";
    ranges.push([bs, be]);
  });
  if (!f.effectiveFrom) errs.effectiveFrom = "Required";
  if (f.effectiveTo && f.effectiveFrom && f.effectiveTo < f.effectiveFrom)
    errs.effectiveTo = "Must be on or after the start date";
  return errs;
}

export function sortRosters(list) {
  return [...list].sort(
    (a, b) =>
      weekdayOrder(a.weekday) - weekdayOrder(b.weekday) ||
      toMin(a.start) - toMin(b.start) ||
      String(a.effectiveFrom || "").localeCompare(String(b.effectiveFrom || ""))
  );
}
