import React, { useRef } from "react";
import Snackbar from "@mui/material/Snackbar";
import Alert from "@mui/material/Alert";

// Short confirmation message after a save. toast = { message, severity } or null.
// Each new toast object remounts the Snackbar so its auto-hide timer restarts.
export default function Toast({ toast, onClose }) {
  const seq = useRef(0);
  const last = useRef(null);
  if (toast && toast !== last.current) {
    seq.current += 1;
    last.current = toast;
  }
  const shown = toast || last.current; // keep the text during the exit transition
  return (
    <Snackbar
      key={seq.current}
      open={Boolean(toast)}
      autoHideDuration={4000}
      onClose={(_, reason) => { if (reason !== "clickaway") onClose(); }}
      anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
    >
      {shown ? (
        <Alert onClose={onClose} severity={shown.severity || "success"} variant="filled" sx={{ width: "100%" }}>
          {shown.message}
        </Alert>
      ) : undefined}
    </Snackbar>
  );
}
