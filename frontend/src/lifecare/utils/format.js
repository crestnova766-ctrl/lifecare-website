// Formatting helpers. All day strings (YYYY-MM-DD) use LOCAL date parts.
export const EMPTY = "—"; // em dash for missing values

const pad = (n) => String(n).padStart(2, "0");

export function toDate(value) {
  if (value === undefined || value === null || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toYMD(value) {
  const d = toDate(value);
  if (!d) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayYMD() {
  return toYMD(new Date());
}

export function addDays(value, days) {
  const d = toDate(value) || new Date();
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate() + Number(days || 0));
  return toYMD(out);
}

// Monday of the week containing value, as YYYY-MM-DD
export function startOfWeekYMD(value) {
  const d = toDate(value) || new Date();
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  return addDays(d, -dow);
}

export function fmtDate(value, options) {
  const d = toDate(value);
  if (!d) return EMPTY;
  return d.toLocaleDateString(
    "en-GB",
    options || { weekday: "short", day: "numeric", month: "short", year: "numeric" }
  );
}

export function fmtDateShort(value) {
  return fmtDate(value, { day: "numeric", month: "short" });
}

export function fmtTime(value) {
  if (typeof value === "string" && /^\d{1,2}:\d{2}$/.test(value)) {
    const [h, m] = value.split(":");
    return `${pad(Number(h))}:${m}`;
  }
  const d = toDate(value);
  if (!d) return EMPTY;
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtTimeRange(start, end) {
  if (!start) return EMPTY;
  return end ? `${fmtTime(start)}–${fmtTime(end)}` : fmtTime(start);
}

export function fmtDateTime(value) {
  const d = toDate(value);
  if (!d) return EMPTY;
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, ${fmtTime(d)}`;
}

// value is a 0-1 FRACTION (0.123 -> "12.3%")
export function fmtPct(value, digits = 1) {
  if (value === undefined || value === null || value === "" || Number.isNaN(Number(value))) return EMPTY;
  return `${(Number(value) * 100).toFixed(digits)}%`;
}

export function fmtNumber(value, digits = 0) {
  if (value === undefined || value === null || value === "" || Number.isNaN(Number(value))) return EMPTY;
  return Number(value).toLocaleString("en-GB", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

// 125 -> "2h 5m", 45 -> "45 min"
export function fmtMinutes(value) {
  if (value === undefined || value === null || value === "" || Number.isNaN(Number(value))) return EMPTY;
  const total = Math.round(Number(value));
  const sign = total < 0 ? "-" : "";
  const abs = Math.abs(total);
  if (abs < 60) return `${sign}${abs} min`;
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m ? `${sign}${h}h ${m}m` : `${sign}${h}h`;
}

export const STATUS_LABELS = {
  booked: "Booked",
  checked_in: "Checked in",
  attended: "Attended",
  cancelled: "Cancelled",
  late_cancelled: "Late cancellation",
  no_show: "No-show",
  rescheduled: "Rescheduled",
  queued: "Queued",
  sent_simulated: "Sent (demo)",
  failed: "Failed",
  success: "Success",
  denied: "Denied",
  active: "Active",
  inactive: "Inactive",
  leave: "Leave",
  blocked: "Blocked",
};

export function statusLabel(status) {
  if (!status) return EMPTY;
  if (STATUS_LABELS[status]) return STATUS_LABELS[status];
  const s = String(status).replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Plain wording for a reminder failure reason (older records say "Simulated delivery failure (...)").
export function reminderProblemLabel(reason) {
  if (!reason) return "";
  if (/^simulated delivery failure/i.test(reason)) return "Could not be delivered (demo failure)";
  if (/^appointment (is )?no longer active/i.test(reason)) return "Appointment was cancelled or moved";
  return reason;
}

// Readable labels for cancellation reason codes (the seeded list; unknown codes are tidied up).
export const CANCEL_REASON_LABELS = {
  PATIENT_REQUEST: "Patient request",
  ILLNESS: "Patient unwell",
  TRANSPORT: "Transport problem",
  WORK_FAMILY: "Work or family commitment",
  CLINIC_CHANGE: "Clinic-initiated change",
  OTHER: "Other",
};

export function cancelReasonLabel(code) {
  if (!code) return "";
  return CANCEL_REASON_LABELS[code] || String(code).replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
}

export const ROLE_LABELS = {
  Admin: "Administrator",
  ClinicManager: "Clinic manager",
  Receptionist: "Receptionist",
  Provider: "Provider",
};

export function roleLabel(role) {
  return ROLE_LABELS[role] || role || EMPTY;
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const format = {
  fmtDate,
  fmtDateShort,
  fmtTime,
  fmtTimeRange,
  fmtDateTime,
  fmtPct,
  fmtNumber,
  fmtMinutes,
  statusLabel,
  roleLabel,
  todayYMD,
  toYMD,
  toDate,
  addDays,
  startOfWeekYMD,
};

export default format;
