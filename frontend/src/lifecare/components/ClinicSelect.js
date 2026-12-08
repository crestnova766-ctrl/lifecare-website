import React, { useEffect, useMemo, useState } from "react";
import { MenuItem, TextField } from "@mui/material";
import api from "../api/client";
import { useAuth } from "../auth/AuthContext";

// Normalise User DTO clinics ({id,code,name}) and /clinics entities ({_id,...}) to {_id, code, name}.
export function normaliseClinic(c) {
  if (!c) return null;
  const id = c._id || c.id;
  return id ? { ...c, _id: String(id), code: c.code || "", name: c.name || c.code || "Clinic" } : null;
}

// useClinicOptions() -> {clinics, loading, error}. Admin (or a user without clinics on the DTO) loads GET /clinics.
export function useClinicOptions() {
  const { user } = useAuth();
  const own = useMemo(() => ((user && user.clinics) || []).map(normaliseClinic).filter(Boolean), [user]);
  const needsFetch = !!user && (user.role === "Admin" || own.length === 0);
  const [state, setState] = useState({ clinics: [], loading: needsFetch, error: null });

  useEffect(() => {
    if (!needsFetch) return undefined;
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    api
      .get("/clinics")
      .then((res) => {
        if (!alive) return;
        const list = ((res && res.data) || []).map(normaliseClinic).filter(Boolean);
        setState({ clinics: list, loading: false, error: null });
      })
      .catch((error) => {
        if (alive) setState({ clinics: [], loading: false, error });
      });
    return () => {
      alive = false;
    };
  }, [needsFetch]);

  if (!needsFetch) return { clinics: own, loading: false, error: null };
  return state;
}

// ClinicSelect({value, onChange, allowAll, label}) -> onChange(clinicId string, '' = all clinics)
export default function ClinicSelect({
  value,
  onChange,
  allowAll = false,
  label = "Clinic",
  size = "small",
  fullWidth = false,
  disabled = false,
  required = false,
  sx,
  helperText,
}) {
  const { clinics, loading, error } = useClinicOptions();
  const current = value ? String(value) : "";
  const known = clinics.some((c) => c._id === current);

  // Auto-select the first clinic when a specific clinic is required.
  useEffect(() => {
    if (!allowAll && !current && clinics.length && onChange) onChange(clinics[0]._id);
  }, [allowAll, current, clinics, onChange]);

  return (
    <TextField
      select
      label={label}
      size={size}
      value={known || (allowAll && !current) ? current : ""}
      onChange={(e) => onChange && onChange(e.target.value)}
      disabled={disabled || loading}
      required={required}
      fullWidth={fullWidth}
      error={!!error}
      helperText={error ? "Could not load clinics" : helperText}
      sx={{ minWidth: 200, ...sx }}
      slotProps={{
        select: { displayEmpty: allowAll },
        inputLabel: allowAll ? { shrink: true } : undefined,
      }}
    >
      {allowAll ? <MenuItem value="">All clinics</MenuItem> : null}
      {!allowAll && !clinics.length ? (
        <MenuItem value="" disabled>
          {loading ? "Loading clinics..." : "No clinics assigned"}
        </MenuItem>
      ) : null}
      {clinics.map((c) => (
        <MenuItem key={c._id} value={c._id}>
          {c.name}
          {c.code ? ` (${c.code})` : ""}
        </MenuItem>
      ))}
    </TextField>
  );
}

export { ClinicSelect };
