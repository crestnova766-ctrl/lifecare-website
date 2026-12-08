// Small helpers shared by the F2 pages (reception day view, schedule, reminders, provider area).
// Dates are handled as local YYYY-MM-DD strings (never toISOString, which is UTC).
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../../auth/AuthContext";

const pad = (n) => String(n).padStart(2, "0");

/** Local YYYY-MM-DD for a Date (or anything Date() accepts). */
export function ymd(value = new Date()) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local midnight Date for a YYYY-MM-DD string. */
export function parseYMD(s) {
  const [y, m, d] = String(s || "").split("-").map(Number);
  return new Date(y || 1970, (m || 1) - 1, d || 1);
}

export function addDays(s, n) {
  const d = parseYMD(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}

/** Monday of the week containing the given day. */
export function startOfWeek(s) {
  const d = parseYMD(s);
  const shift = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - shift);
  return ymd(d);
}

export const weekdayOf = (s) => parseYMD(s).getDay(); // 0 = Sunday

export function dayLabel(s, opts = { weekday: "short", day: "numeric", month: "short" }) {
  return parseYMD(s).toLocaleDateString(undefined, opts);
}

export function longDayLabel(s) {
  return dayLabel(s, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

/** Local HH:MM for an ISO string / Date. */
export function hhmm(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function dateTimeLabel(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} ${hhmm(d)}`;
}

/** Minutes since local midnight for an ISO string / Date. */
export function minutesOfDay(value) {
  const d = new Date(value);
  return d.getHours() * 60 + d.getMinutes();
}

export function hmToMin(hm) {
  const [h, m] = String(hm || "0:0").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export const minToHm = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

export function minutesLabel(min) {
  const n = Math.round(Number(min) || 0);
  if (n < 60) return `${n} min`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export const listOf = (res) => {
  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.data)) return res.data;
  return [];
};

export const idOf = (x) => {
  if (!x) return "";
  if (typeof x === "string") return x;
  return String(x._id || x.id || "");
};

export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

export const ACTIVE_STATUSES = ["booked", "checked_in", "attended"];
export const isActiveStatus = (status) => ACTIVE_STATUSES.includes(status);

export function errorMessage(err) {
  if (!err) return "";
  return err.message || "Something went wrong";
}

const CLINIC_KEY = "lifecare.f2.clinicId";

function readStoredClinic() {
  try {
    return window.sessionStorage.getItem(CLINIC_KEY) || "";
  } catch (e) {
    return "";
  }
}

function storeClinic(id) {
  try {
    if (id) window.sessionStorage.setItem(CLINIC_KEY, id);
  } catch (e) {
    // storage unavailable: ignore
  }
}

/**
 * Clinic picker state shared by the F2 pages (remembered for the browser tab). Defaults to the
 * user's first assigned clinic; for users without assigned clinics (Admin) ClinicSelect
 * auto-selects the first clinic it loads.
 */
export function useClinicChoice() {
  const { user } = useAuth();
  const assigned = (user?.clinics || []).map((c) => idOf(c)).filter(Boolean);
  const [clinicId, setClinicIdState] = useState(() => {
    const stored = readStoredClinic();
    if (stored && (assigned.length === 0 || assigned.includes(stored))) return stored;
    return assigned[0] || "";
  });
  const setClinicId = useCallback((id) => {
    storeClinic(id);
    setClinicIdState(id || "");
  }, []);
  return { clinicId, setClinicId };
}

/** Accept either a value or a change event from a select-like component. */
export const valueOf = (v) => (v && v.target ? v.target.value : v);

/**
 * Load data with fn(); reload when `key` changes (data is cleared), and optionally poll every
 * intervalMs (data is kept while polling so open dialogs are not lost).
 */
export function useLiveData(fn, key, { intervalMs = 0 } = {}) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const seq = useRef(0);
  const [state, setState] = useState({ data: null, error: null, loading: true, updatedAt: null });

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await fnRef.current();
      if (mine === seq.current) setState({ data, error: null, loading: false, updatedAt: new Date() });
    } catch (error) {
      if (mine === seq.current) setState((s) => ({ ...s, error, loading: false }));
    }
  }, []);

  useEffect(() => {
    setState({ data: null, error: null, loading: true, updatedAt: null });
    load();
  }, [key, load]);

  useEffect(() => {
    if (!intervalMs) return undefined;
    const t = setInterval(load, intervalMs);
    return () => clearInterval(t);
  }, [intervalMs, load]);

  return { ...state, reload: load };
}
