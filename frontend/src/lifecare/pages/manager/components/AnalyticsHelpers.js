// Shared helpers for the F5 analytics, compare and scenario pages.
import { useEffect, useState } from "react";
import api from "../../../api/client";
import { chartColors } from "../../../components/charts";

export const CHART = {
  green: chartColors.accent,
  greenLight: chartColors.accentLight,
  greenPale: chartColors.accentSoft,
  teal: chartColors.teal,
  tealLight: "#5FD3C6",
  amber: chartColors.amber,
  red: chartColors.red,
};

// Rates are expected as fractions (0..1). When numerator/denominator are present we
// self-calibrate (fraction or percent) so a backend that sends percents still renders right.
const RATES_ARE_FRACTIONS = true;

export function isNum(v) {
  return typeof v === "number" && Number.isFinite(v);
}

export function kpiValue(x) {
  if (x == null) return null;
  if (isNum(x)) return x;
  if (typeof x === "string" && x.trim() !== "" && !Number.isNaN(Number(x))) return Number(x);
  if (typeof x === "object") {
    if ("value" in x) return kpiValue(x.value);
    if ("rate" in x) return kpiValue(x.rate);
  }
  return null;
}

/** Converts a rate (number or {value,numerator,denominator}) to a percent number (0..100). */
export function toPercent(x) {
  const v = kpiValue(x);
  if (v == null) return null;
  if (x && typeof x === "object" && isNum(x.numerator) && isNum(x.denominator) && x.denominator > 0) {
    const ratio = x.numerator / x.denominator;
    if (Math.abs(v - ratio) < 1e-4) return v * 100;
    if (Math.abs(v - ratio * 100) < 0.05) return v;
  }
  return RATES_ARE_FRACTIONS ? v * 100 : v;
}

export function fmtRate(x) {
  const p = toPercent(x);
  return p == null ? "n/a" : `${p.toFixed(1)}%`;
}

export function fmtNumber(v, digits = 0) {
  const n = kpiValue(v);
  if (n == null) return "n/a";
  return n.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

export function fmtMins(v) {
  const n = kpiValue(v);
  if (n == null) return "n/a";
  const m = Math.round(n);
  if (Math.abs(m) < 120) return `${m} min`;
  const h = Math.trunc(m / 60);
  const r = Math.abs(m % 60);
  return r ? `${h} h ${r} min` : `${h} h`;
}

export function fmtDays(v) {
  const n = kpiValue(v);
  if (n == null) return "n/a";
  return `${n.toLocaleString(undefined, { maximumFractionDigits: 1 })} ${n === 1 ? "day" : "days"}`;
}

export function ymd(date) {
  const d = date instanceof Date ? date : new Date(date);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function fmtYmd(value) {
  if (!value) return "";
  const raw = String(value);
  // Full ISO timestamps (e.g. a stored local midnight) must be read in local time, not sliced.
  if (raw.length > 10 || value instanceof Date) {
    const d = value instanceof Date ? value : new Date(raw);
    if (!Number.isNaN(d.getTime())) return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }
  const s = raw.slice(0, 10);
  const [y, m, d] = s.split("-").map(Number);
  if (!y || !m || !d) return s;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export const PERIOD_PRESETS = [
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "180", label: "Last 180 days" },
  { value: "365", label: "Last 365 days" },
  { value: "custom", label: "Custom range" },
];

/** Last N completed days (matches the API default: from = today - N, to = yesterday). */
export function rangeForPreset(days) {
  const n = Number(days) || 90;
  const to = new Date();
  to.setDate(to.getDate() - 1);
  const from = new Date();
  from.setDate(from.getDate() - n);
  return { from: ymd(from), to: ymd(to) };
}

/** Resolves {preset, from, to} into concrete YYYY-MM-DD bounds. */
export function resolvePeriod({ preset, from, to }, defaultPreset = "90") {
  if (preset === "custom" && from && to) return { preset, from, to };
  const p = PERIOD_PRESETS.some((x) => x.value === preset && x.value !== "custom") ? preset : defaultPreset;
  return { preset: p, ...rangeForPreset(p) };
}

export const LEAD_TIME_BANDS = [
  { value: "same_day", label: "Same day" },
  { value: "1_7", label: "1-7 days" },
  { value: "8_14", label: "8-14 days" },
  { value: "15_30", label: "15-30 days" },
  { value: "31_plus", label: "31+ days" },
];

// JS convention: 0 = Sunday ... 6 = Saturday (listed Monday first).
export const WEEKDAYS = [
  { value: "1", label: "Monday" },
  { value: "2", label: "Tuesday" },
  { value: "3", label: "Wednesday" },
  { value: "4", label: "Thursday" },
  { value: "5", label: "Friday" },
  { value: "6", label: "Saturday" },
  { value: "0", label: "Sunday" },
];

/** Removes empty values so they never reach the API or the CSV link. */
export function cleanQuery(obj) {
  const out = {};
  Object.entries(obj || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === "") return;
    if (Array.isArray(v)) {
      if (v.length) out[k] = v.join(",");
      return;
    }
    out[k] = v;
  });
  return out;
}

export function listOf(res) {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if (Array.isArray(res.data)) return res.data;
  if (res.data && Array.isArray(res.data.items)) return res.data.items;
  return [];
}

export function idOf(x) {
  if (!x) return "";
  if (typeof x === "string") return x;
  return String(x._id || x.id || "");
}

export function clinicLabel(c) {
  if (!c) return "";
  return c.name || c.code || idOf(c);
}

export function providerLabel(p) {
  if (!p) return "";
  return p.displayName || p.name || p.code || idOf(p);
}

/** Loads clinics (already scoped server-side), services and providers once. */
export function useLookups({ providers = true } = {}) {
  const [state, setState] = useState({ clinics: [], services: [], providers: [], loading: true, error: null });
  useEffect(() => {
    let alive = true;
    Promise.allSettled([
      api.get("/clinics"),
      api.get("/services"),
      providers ? api.get("/providers") : Promise.resolve({ data: [] }),
    ]).then(([c, s, p]) => {
      if (!alive) return;
      setState({
        clinics: c.status === "fulfilled" ? listOf(c.value) : [],
        services: s.status === "fulfilled" ? listOf(s.value) : [],
        providers: p.status === "fulfilled" ? listOf(p.value) : [],
        loading: false,
        error: c.status === "rejected" ? c.reason : null,
      });
    });
    return () => {
      alive = false;
    };
  }, [providers]);
  return state;
}

/** Simple async loader that ignores stale responses. `key` decides when to reload. */
export function useLoader(fn, key, enabled = true) {
  const [state, setState] = useState({ data: null, error: null, loading: enabled });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) {
      setState({ data: null, error: null, loading: false });
      return undefined;
    }
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    Promise.resolve()
      .then(fn)
      .then((data) => alive && setState({ data, error: null, loading: false }))
      .catch((error) => alive && setState({ data: null, error, loading: false }));
    return () => {
      alive = false;
    };
    // fn changes every render; `key` captures its inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}

// ---------- KPI metadata ----------

// better: "low" = lower is better, "high" = higher is better, null = neutral.
export const KPI_META = [
  { key: "noShowRate", label: "No-show rate", kind: "rate", drill: "no_show", better: "low", aliases: ["no_show_rate", "noShow"] },
  { key: "utilisation", label: "Utilisation", kind: "rate", drill: "attended", better: "high", aliases: ["utilization", "slotUtilisation"] },
  { key: "cancellationRate", label: "Cancellation rate", kind: "rate", drill: "cancelled", better: "low", aliases: ["cancellation_rate"] },
  { key: "lateCancellationRate", label: "Late-cancellation rate", kind: "rate", drill: "late_cancelled", better: "low", aliases: ["late_cancellation_rate"] },
  { key: "medianLeadTimeDays", label: "Days booked ahead", kind: "days", drill: "all", better: null, aliases: ["medianLeadTime", "leadTime"] },
  { key: "unusedCapacity", label: "Unused time", kind: "capacity", drill: "all", better: "low", aliases: ["unused"] },
  { key: "averageDelayMinutes", label: "Average delay", kind: "minutes", drill: "attended", better: "low", aliases: ["averageDelay", "avgDelay"] },
];

export function kpiRaw(kpis, meta) {
  if (!kpis) return undefined;
  if (kpis[meta.key] !== undefined) return kpis[meta.key];
  const alias = (meta.aliases || []).find((a) => kpis[a] !== undefined);
  return alias ? kpis[alias] : undefined;
}

/** Numeric value used for comparisons/charts (rates in percent, capacity in minutes). */
export function kpiNumber(kpis, meta) {
  const raw = kpiRaw(kpis, meta);
  if (raw == null) return null;
  if (meta.kind === "rate") return toPercent(raw);
  if (meta.kind === "capacity") return typeof raw === "object" ? kpiValue(raw.minutes ?? raw.value) : kpiValue(raw);
  return kpiValue(raw);
}

export function kpiDisplay(kpis, meta) {
  const raw = kpiRaw(kpis, meta);
  if (raw == null) return "n/a";
  switch (meta.kind) {
    case "rate":
      return fmtRate(raw);
    case "days":
      return fmtDays(raw);
    case "minutes":
      return fmtMins(raw);
    case "capacity":
      return typeof raw === "object" ? fmtMins(raw.minutes ?? raw.value) : fmtMins(raw);
    default:
      return fmtNumber(raw, 1);
  }
}

/** "numerator / denominator" caption text for a KPI. */
export function kpiCaption(kpis, meta) {
  const raw = kpiRaw(kpis, meta);
  if (raw == null || typeof raw !== "object") return "";
  const n = raw.numerator;
  const d = raw.denominator;
  if (meta.kind === "rate" && isNum(n) && isNum(d)) {
    if (meta.key === "utilisation") return `${fmtNumber(n)} of ${fmtNumber(d)} min used`;
    return `${fmtNumber(n)} of ${fmtNumber(d)} appointments`;
  }
  if (meta.kind === "capacity") {
    const parts = [];
    if (isNum(raw.availableMinutes) && isNum(raw.bookedMinutes)) {
      parts.push(`${fmtNumber(raw.availableMinutes)} min available, ${fmtNumber(raw.bookedMinutes)} booked`);
    }
    if (isNum(raw.slots)) parts.push(`about ${fmtNumber(raw.slots)} free slots`);
    return parts.join(" · ");
  }
  if (isNum(raw.n)) {
    return meta.kind === "minutes" ? `average of ${fmtNumber(raw.n)} appointments` : `typical value across ${fmtNumber(raw.n)} appointments`;
  }
  if (isNum(n) && isNum(d)) return `${fmtNumber(n)} / ${fmtNumber(d)}`;
  return "";
}

export function totalAppointments(kpis) {
  if (!kpis) return null;
  const t = kpis.totals || {};
  const candidates = [t.total, t.appointments, t.all, t.count];
  const found = candidates.find((v) => isNum(v));
  if (found !== undefined) return found;
  const c = kpiRaw(kpis, KPI_META[2]);
  if (c && isNum(c.denominator)) return c.denominator;
  return null;
}

// ---------- KPI definitions ----------

export const DEFAULT_DEFINITIONS = [
  {
    key: "noShowRate",
    name: "No-show rate",
    numerator: "Appointments the patient did not turn up for",
    denominator: "Appointments that were attended or missed in the period",
    exclusions: "Cancelled, moved and upcoming appointments (cancellations have their own rate)",
  },
  {
    key: "utilisation",
    name: "Utilisation",
    numerator: "Minutes of appointments that patients attended",
    denominator: "Minutes clinicians were working, after breaks, leave and blocked time",
    exclusions: "Time outside working hours",
  },
  {
    key: "cancellationRate",
    name: "Cancellation rate",
    numerator: "Cancelled appointments, including late cancellations",
    denominator: "All appointments in the period, except ones moved to a new time",
    exclusions: "Moved appointments (only the new appointment is counted)",
  },
  {
    key: "lateCancellationRate",
    name: "Late-cancellation rate",
    numerator: "Appointments cancelled too close to the start time, under the clinic's rules",
    denominator: "All appointments in the period, except ones moved to a new time",
    exclusions: "Moved appointments",
  },
  {
    key: "medianLeadTimeDays",
    name: "Days booked ahead",
    numerator: "The typical (middle) number of days between booking and the appointment",
    denominator: "Appointments in the period",
    exclusions: "Moved appointments",
  },
  {
    key: "unusedCapacity",
    name: "Unused time",
    numerator: "Working minutes not taken by booked, arrived or attended appointments",
    denominator: "Shown in minutes and as 15-minute slots",
    exclusions: "Cancelled, missed and moved appointments free up their time",
  },
  {
    key: "averageDelayMinutes",
    name: "Average delay",
    numerator: "Average minutes between the appointment time and when the patient was seen",
    denominator: "Appointments where the time seen was recorded",
    exclusions: "Appointments with no time seen recorded",
  },
];

/** Accepts an array or an object keyed by KPI and returns a normalised array. */
export function normaliseDefinitions(res) {
  const raw = res && res.data !== undefined ? res.data : res;
  let list = [];
  if (Array.isArray(raw)) list = raw;
  else if (raw && typeof raw === "object") {
    const inner = Array.isArray(raw.kpis) ? raw.kpis : Array.isArray(raw.definitions) ? raw.definitions : null;
    list = inner || Object.entries(raw).map(([key, v]) => (typeof v === "object" ? { key, ...v } : { key, description: String(v) }));
  }
  list = list
    .filter(Boolean)
    .map((d) => ({
      key: d.key || d.id || d.kpi || "",
      name: d.name || d.label || d.title || d.key || "",
      numerator: d.numerator || "",
      denominator: d.denominator || "",
      exclusions: Array.isArray(d.exclusions) ? d.exclusions.join("; ") : d.exclusions || "",
      description: d.description || d.formula || d.definition || "",
    }));
  return list.length ? list : DEFAULT_DEFINITIONS;
}

export function findDefinition(defs, meta) {
  const keys = [meta.key, ...(meta.aliases || [])].map((k) => k.toLowerCase());
  return (
    (defs || []).find((d) => keys.includes(String(d.key).toLowerCase())) ||
    (defs || []).find((d) => String(d.name).toLowerCase() === meta.label.toLowerCase()) ||
    DEFAULT_DEFINITIONS.find((d) => d.key === meta.key)
  );
}

export function useDefinitions() {
  const [defs, setDefs] = useState(DEFAULT_DEFINITIONS);
  useEffect(() => {
    let alive = true;
    api
      .get("/analytics/definitions")
      .then((res) => alive && setDefs(normaliseDefinitions(res)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return defs;
}
