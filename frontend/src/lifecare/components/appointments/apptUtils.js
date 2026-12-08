// Small helpers shared by the appointment dialogs, booking page and patient pages (F3).

export const CHANNEL_LABELS = {
  email_sim: "Email (simulated)",
  sms_sim: "SMS (simulated)",
};

export const ACTIVE_FOR_CHANGE = ["booked", "checked_in"];

const pad = (n) => String(n).padStart(2, "0");

/** Local YYYY-MM-DD for a Date (or anything Date() accepts). */
export function localYMD(value = new Date()) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Add n days to a YYYY-MM-DD string (local). */
export function addDaysYMD(ymd, n) {
  const [y, m, d] = String(ymd).split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + n);
  return localYMD(dt);
}

export const todayLocalYMD = () => localYMD(new Date());
export const tomorrowLocalYMD = () => addDaysYMD(localYMD(new Date()), 1);

/** Local HH:MM for an ISO string. */
export function localHHMM(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function isBeforeStart(appointment, now = Date.now()) {
  if (!appointment?.startAt) return false;
  return new Date(appointment.startAt).getTime() > now;
}

export function hoursUntil(iso, now = Date.now()) {
  return (new Date(iso).getTime() - now) / 3600000;
}

export function idOf(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value._id || value.id || "";
}

/** Normalise `error.fields` (object or array) into { field: message }. */
export function fieldErrors(error) {
  const f = error?.fields;
  if (!f) return {};
  if (Array.isArray(f)) {
    const out = {};
    f.forEach((item) => {
      const key = Array.isArray(item?.path) ? item.path.join(".") : item?.path || item?.field;
      if (key) out[key] = item.message || String(item);
    });
    return out;
  }
  if (typeof f === "object") {
    const out = {};
    Object.entries(f).forEach(([k, v]) => {
      out[k] = Array.isArray(v) ? v.join(", ") : typeof v === "string" ? v : v?.message || String(v);
    });
    return out;
  }
  return {};
}

/** Human message for an ApiError coming back from appointment endpoints. */
export function apptErrorMessage(error, fallback = "Something went wrong. Please try again.") {
  if (!error) return fallback;
  switch (error.code) {
    case "SLOT_TAKEN":
      return "That slot was just taken. Please pick another time.";
    case "OVERRIDE_REQUIRED":
      return error.message || "Marking attended before the scheduled start needs a documented reason.";
    case "INVALID_TRANSITION":
      return error.message || "That action is not allowed for the appointment's current status.";
    case "INVALID_SLOT":
      return error.message || "That time is not bookable.";
    default:
      break;
  }
  if (error.status === 403) return error.message || "You do not have access to this clinic.";
  if (error.status === 401) return "Your session has expired. Please sign in again.";
  return error.message || fallback;
}

/** Group free slots by provider, preserving time order. */
export function groupSlotsByProvider(slots = []) {
  const groups = new Map();
  slots.forEach((s) => {
    const key = idOf(s.providerId) || "unknown";
    if (!groups.has(key)) groups.set(key, { providerId: key, providerName: s.providerName || "Provider", slots: [] });
    groups.get(key).slots.push(s);
  });
  const list = Array.from(groups.values());
  list.forEach((g) => g.slots.sort((a, b) => new Date(a.startAt) - new Date(b.startAt)));
  list.sort((a, b) => a.providerName.localeCompare(b.providerName));
  return list;
}

export function serviceIdsOfClinic(clinic) {
  if (!clinic) return [];
  const raw = clinic.serviceIds || clinic.services || [];
  return raw.map(idOf).filter(Boolean);
}

export function leadTimeLabel(bookedAt, startAt) {
  if (!bookedAt || !startAt) return "-";
  const days = (new Date(startAt) - new Date(bookedAt)) / 86400000;
  if (days < 1) return "Same day";
  const n = Math.floor(days);
  return `${n} day${n === 1 ? "" : "s"}`;
}

/** Pull a list out of a `{ data: [...] }` body (tolerates a bare array). */
export function listOf(body) {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.data)) return body.data;
  return [];
}
