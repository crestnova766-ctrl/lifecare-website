// Time helpers. LifeCare runs in the server's local time zone (demo: Asia/Dhaka, UTC+6).
// Dates in query strings use "YYYY-MM-DD"; times of day use "HH:MM".

export const TICK_MIN = 5;
export const MS_MIN = 60 * 1000;

export function parseHHMM(hhmm) {
  const [h, m] = String(hhmm).split(":").map(Number);
  return h * 60 + m;
}

export function toHHMM(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

// "YYYY-MM-DD" -> local midnight Date
export function dayStart(ymd) {
  if (ymd instanceof Date) return new Date(ymd.getFullYear(), ymd.getMonth(), ymd.getDate());
  const [y, mo, d] = String(ymd).split("-").map(Number);
  return new Date(y, mo - 1, d);
}

export function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

export function addMinutes(date, n) {
  return new Date(new Date(date).getTime() + n * MS_MIN);
}

// Local date + "HH:MM" -> Date
export function atTime(day, hhmm) {
  const base = dayStart(day);
  return addMinutes(base, parseHHMM(hhmm));
}

export function toYMD(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Minutes since local midnight
export function minutesOfDay(date) {
  const d = new Date(date);
  return d.getHours() * 60 + d.getMinutes();
}

// All 5-minute tick starts covering [startAt, endAt)
export function ticksBetween(startAt, endAt) {
  const ticks = [];
  const start = new Date(startAt).getTime();
  const end = new Date(endAt).getTime();
  const step = TICK_MIN * MS_MIN;
  const first = Math.floor(start / step) * step;
  for (let t = first; t < end; t += step) ticks.push(new Date(t));
  return ticks;
}

export function overlaps(aStart, aEnd, bStart, bEnd) {
  return new Date(aStart) < new Date(bEnd) && new Date(bStart) < new Date(aEnd);
}
