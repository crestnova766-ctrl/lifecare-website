// Small helpers shared by the account and administration pages (F1).

export const ROLE_OPTIONS = [
  { value: "Admin", label: "Administrator" }, // labels match utils/format ROLE_LABELS
  { value: "ClinicManager", label: "Clinic manager" },
  { value: "Receptionist", label: "Receptionist" },
  { value: "Provider", label: "Provider" },
];

export const ROLE_LABELS = Object.fromEntries(ROLE_OPTIONS.map((r) => [r.value, r.label]));

export const roleLabel = (role) => ROLE_LABELS[role] || role || "-";

// Chip colours per role (theme palette keys only, no hard-coded colours).
export const ROLE_COLORS = {
  Admin: "secondary",
  ClinicManager: "primary",
  Receptionist: "info",
  Provider: "success",
};

export const REMINDER_CHANNEL_OPTIONS = [
  { value: "email_sim", label: "Email (simulated)" },
  { value: "sms_sim", label: "SMS (simulated)" },
];

export const channelLabel = (v) => REMINDER_CHANNEL_OPTIONS.find((o) => o.value === v)?.label || v || "-";

// Weekdays use the backend convention 0 = Sunday. Display order starts on Monday.
export const WEEKDAYS = [
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
  { value: 6, short: "Sat", label: "Saturday" },
  { value: 0, short: "Sun", label: "Sunday" },
];

// Field-level message from an ApiError ({ fields: { "name": "...", "clinicIds.0": "..." } }).
export function fieldError(error, name) {
  const fields = error?.fields;
  if (!fields || typeof fields !== "object") return undefined;
  if (fields[name]) return fields[name];
  const nested = Object.keys(fields).find((k) => k.startsWith(`${name}.`));
  return nested ? fields[nested] : undefined;
}

// Accepts an id string, an ObjectId-like value or a populated object and returns the id string.
export function idOf(x) {
  if (x == null) return "";
  if (typeof x === "object") return String(x._id ?? x.id ?? "");
  return String(x);
}

export const idsOf = (arr) => (Array.isArray(arr) ? arr.map(idOf).filter(Boolean) : []);

// Items from list responses ({ data: [...] }) or a bare array.
export const listOf = (body) => (Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : []);

export function initials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[1][0] : "")).toUpperCase(); // same as the top-bar avatar
}

// Look up names for a list of ids (or populated objects) using a lookup array of entities.
export function namesFor(values, lookup, labelKey = "name") {
  const map = new Map((lookup || []).map((e) => [idOf(e), e]));
  return (values || []).map((v) => {
    if (v && typeof v === "object" && (v[labelKey] || v.code)) return v;
    return map.get(idOf(v)) || { _id: idOf(v), [labelKey]: idOf(v) };
  });
}
