import React from "react";
import { Alert, AlertTitle, Box, Button } from "@mui/material";

function titleFor(error) {
  if (!error || typeof error !== "object") return "Something went wrong";
  if (error.status === 0 || error.code === "NETWORK_ERROR") return "Server unreachable";
  if (error.status === 401) return "Signed out";
  if (error.status === 403) return "Access denied";
  if (error.status === 404) return "Not found";
  if (error.status === 409) return "Conflict";
  if (error.status === 400 || error.code === "VALIDATION_ERROR") return "Please check the form";
  if (error.status === 422) return "Action not allowed";
  return "Something went wrong";
}

// fields may be {field: message} or [{path|field, message}]
export function fieldList(fields) {
  if (!fields) return [];
  if (Array.isArray(fields)) {
    return fields.map((f) =>
      typeof f === "string"
        ? { field: "", message: f }
        : { field: Array.isArray(f.path) ? f.path.join(".") : f.path || f.field || "", message: f.message || String(f) }
    );
  }
  if (typeof fields === "object") {
    return Object.entries(fields).map(([field, msg]) => ({
      field,
      message: Array.isArray(msg) ? msg.join(", ") : typeof msg === "object" && msg ? msg.message || JSON.stringify(msg) : String(msg),
    }));
  }
  return [];
}

// fieldErrors(error) -> {field: message} for TextField helperText
export function fieldErrors(error) {
  const out = {};
  fieldList(error && error.fields).forEach(({ field, message }) => {
    if (field) out[field] = message;
  });
  return out;
}

// ErrorAlert({error, onRetry, title})
export default function ErrorAlert({ error, onRetry, title, sx }) {
  if (!error) return null;
  const message = typeof error === "string" ? error : error.message || "Unexpected error.";
  const fields = typeof error === "object" ? fieldList(error.fields) : [];
  return (
    <Alert
      severity="error"
      sx={{ mb: 2, ...sx }}
      action={
        onRetry ? (
          <Button color="inherit" size="small" onClick={onRetry}>
            Retry
          </Button>
        ) : undefined
      }
    >
      <AlertTitle>{title || titleFor(error)}</AlertTitle>
      {message}
      {fields.length ? (
        <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
          {fields.map((f, i) => (
            <li key={`${f.field}-${i}`}>
              {f.field ? <strong>{f.field}: </strong> : null}
              {f.message}
            </li>
          ))}
        </Box>
      ) : null}
    </Alert>
  );
}

export { ErrorAlert };
