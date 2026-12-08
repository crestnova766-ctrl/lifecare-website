import React, { useEffect, useState } from "react";
import Autocomplete from "@mui/material/Autocomplete";
import TextField from "@mui/material/TextField";
import CircularProgress from "@mui/material/CircularProgress";
import api from "../../api/client";
import { listOf } from "./apptUtils";

export const patientLabel = (p) => (p ? `${p.refCode || ""}${p.alias ? ` - ${p.alias}` : ""}` : "");

/**
 * Async patient search (refCode or alias).
 * Props: value (patient|null), onChange(patient|null), label, error, helperText, autoFocus
 */
export default function PatientPicker({ value, onChange, label = "Patient (reference code or alias)", error, helperText, autoFocus }) {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    const q = input.trim();
    const handle = setTimeout(() => {
      setLoading(true);
      api
        .get("/patients", { ...(q ? { q } : {}), limit: 20 })
        .then((body) => alive && setOptions(listOf(body)))
        .catch(() => alive && setOptions([]))
        .finally(() => alive && setLoading(false));
    }, 300);
    return () => {
      alive = false;
      clearTimeout(handle);
    };
  }, [input]);

  return (
    <Autocomplete
      value={value || null}
      onChange={(_, v) => onChange && onChange(v)}
      inputValue={input}
      onInputChange={(_, v) => setInput(v)}
      options={value && !options.some((o) => o._id === value._id) ? [value, ...options] : options}
      getOptionLabel={patientLabel}
      isOptionEqualToValue={(a, b) => a._id === b._id}
      filterOptions={(x) => x}
      loading={loading}
      noOptionsText={input ? "No matching patients" : "Type a reference code or alias"}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          autoFocus={autoFocus}
          error={error}
          helperText={helperText}
          slotProps={{
            input: {
              ...params.InputProps,
              endAdornment: (
                <>
                  {loading ? <CircularProgress color="inherit" size={18} /> : null}
                  {params.InputProps.endAdornment}
                </>
              ),
            },
          }}
        />
      )}
    />
  );
}
