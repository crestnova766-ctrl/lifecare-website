import React from "react";
import Autocomplete from "@mui/material/Autocomplete";
import TextField from "@mui/material/TextField";
import Chip from "@mui/material/Chip";
import { idOf } from "./formUtils";

// Multi-select of entities (clinics, services, providers) that stores an array of id strings.
export default function EntityMultiSelect({
  label, options = [], value = [], onChange, getLabel, error, helperText, disabled, placeholder, required,
}) {
  const labelOf = getLabel || ((o) => (o.code ? `${o.code} - ${o.name || o.displayName || ""}` : o.name || o.displayName || idOf(o)));
  const ids = (value || []).map(idOf);
  const selected = ids.map((id) => options.find((o) => idOf(o) === id) || { _id: id, name: id });

  return (
    <Autocomplete
      multiple
      disableCloseOnSelect
      options={options}
      value={selected}
      disabled={disabled}
      getOptionLabel={labelOf}
      isOptionEqualToValue={(a, b) => idOf(a) === idOf(b)}
      onChange={(_, next) => onChange(next.map(idOf))}
      renderValue={(vals, getItemProps) =>
        vals.map((option, index) => {
          const { key, ...itemProps } = getItemProps({ index });
          return <Chip key={key} size="small" label={option.code || labelOf(option)} {...itemProps} />;
        })
      }
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          required={required}
          placeholder={ids.length ? "" : placeholder}
          error={Boolean(error)}
          helperText={error || helperText || " "}
        />
      )}
    />
  );
}
