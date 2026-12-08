// Small helpers shared by the F4 manager pages (operations dashboard, rosters, clinic setup).
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import api from "../../../api/client";
import { useAuth } from "../../../auth/AuthContext";
import { chartColors } from "../../../components/charts";

const CLINIC_KEY = "lifecare.manager.clinicId";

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
    /* storage unavailable: ignore */
  }
}

// Clinic selection shared by the manager pages: ?clinicId -> last used -> first own clinic -> first clinic from the API.
export function useManagedClinicId() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const ownClinics = user?.clinics || [];
  const fromUrl = searchParams.get("clinicId") || "";
  const stored = readStoredClinic();
  const storedAllowed =
    stored && (user?.role === "Admin" || ownClinics.some((c) => String(c.id || c._id) === stored));
  const initial =
    fromUrl || (storedAllowed ? stored : "") || String(ownClinics[0]?.id || ownClinics[0]?._id || "");
  const [clinicId, setClinicIdState] = useState(initial);

  useEffect(() => {
    if (clinicId) return undefined;
    let alive = true;
    api
      .get("/clinics")
      .then((res) => {
        const first = res?.data?.[0];
        if (alive && first) setClinicIdState((prev) => prev || String(first._id || first.id));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [clinicId]);

  const setClinicId = (valueOrEvent) => {
    const value =
      valueOrEvent && typeof valueOrEvent === "object" && valueOrEvent.target
        ? valueOrEvent.target.value
        : valueOrEvent;
    const id = value ? String(value) : "";
    storeClinic(id);
    setClinicIdState(id);
  };

  return [clinicId, setClinicId];
}

// Field error lookup: supports { field: "msg" } and [{ path, message }] shapes.
export function fieldErr(error, name) {
  const fields = error?.fields;
  if (!fields) return "";
  if (Array.isArray(fields)) {
    const hit = fields.find((f) => {
      const p = Array.isArray(f.path) ? f.path.join(".") : f.path || f.field;
      return p === name;
    });
    return hit ? hit.message || String(hit) : "";
  }
  const v = fields[name];
  if (!v) return "";
  return Array.isArray(v) ? v.join(", ") : String(v);
}

// Any field error whose key starts with the prefix (e.g. "breaks").
export function fieldErrPrefix(error, prefix) {
  const fields = error?.fields;
  if (!fields) return "";
  const entries = Array.isArray(fields)
    ? fields.map((f) => [Array.isArray(f.path) ? f.path.join(".") : f.path || f.field || "", f.message])
    : Object.entries(fields);
  const hits = entries.filter(([k]) => String(k).startsWith(prefix)).map(([, m]) => m);
  return hits.join(", ");
}

// True when the error should be shown as a top alert: no field map, or a field key no input displays.
export function showTopError(error, shownPrefixes = []) {
  if (!error) return false;
  const fields = error.fields;
  if (!fields) return true;
  const keys = Array.isArray(fields)
    ? fields.map((f) => (Array.isArray(f?.path) ? f.path.join(".") : f?.path || f?.field || ""))
    : Object.keys(fields);
  if (!keys.length) return true;
  return keys.some((k) => !shownPrefixes.some((p) => k === p || String(k).startsWith(`${p}.`)));
}

// Normalises the `conflicts` block returned by roster / exception writes.
export function pickConflicts(res) {
  const c = res?.conflicts || res?.data?.conflicts || null;
  if (!c) return { flagged: 0, appointmentIds: [], cleared: 0 };
  const appointmentIds = Array.isArray(c.appointmentIds)
    ? c.appointmentIds.map((a) => String(a?._id || a))
    : [];
  let flagged = 0;
  if (typeof c.flagged === "number") flagged = c.flagged;
  else if (Array.isArray(c.flagged)) flagged = c.flagged.length;
  else flagged = appointmentIds.length;
  const cleared = typeof c.cleared === "number" ? c.cleared : Array.isArray(c.clearedIds) ? c.clearedIds.length : 0;
  return { flagged, appointmentIds, cleared };
}

// Local-time YYYY-MM-DD for a Date / ISO string.
export function ymdLocal(value) {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

// YYYY-MM-DD (local midnight) -> ISO string.
export function ymdToIso(ymd) {
  if (!ymd) return null;
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0).toISOString();
}

export function addDaysYmd(ymd, days) {
  const [y, m, d] = ymd.split("-").map(Number);
  return ymdLocal(new Date(y, m - 1, d + days));
}

export function idOf(x) {
  if (!x) return "";
  if (typeof x === "string") return x;
  return String(x._id || x.id || "");
}

export const CHART_COLORS = {
  green: chartColors.accent,
  lightGreen: chartColors.accentLight,
  paleGreen: chartColors.accentSoft,
  teal: chartColors.teal,
  amber: chartColors.amber,
  red: chartColors.red,
  grey: chartColors.grey,
};
