import React, { useEffect, useState } from "react";
import {
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  TextField,
} from "@mui/material";
import ErrorAlert from "./ErrorAlert";

// ConfirmDialog({open,title,message,onConfirm,onClose,confirmText,requireReason})
// onConfirm(reason) - reason is '' unless requireReason.
export default function ConfirmDialog({
  open,
  title = "Are you sure?",
  message,
  onConfirm,
  onClose,
  confirmText = "Confirm",
  cancelText = "Cancel",
  requireReason = false,
  reasonLabel = "Reason",
  reasonHelper,
  busy = false,
  tone = "primary",
  error,
  children,
}) {
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const trimmed = reason.trim();
  const canConfirm = !busy && (!requireReason || trimmed.length > 0);

  const submit = (e) => {
    if (e) e.preventDefault();
    if (canConfirm && onConfirm) onConfirm(trimmed);
  };

  return (
    <Dialog open={!!open} onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit} noValidate>
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <ErrorAlert error={error} />
          {message ? (
            typeof message === "string" ? (
              <DialogContentText>{message}</DialogContentText>
            ) : (
              message
            )
          ) : null}
          {children}
          {requireReason ? (
            <TextField
              autoFocus
              fullWidth
              required
              multiline
              minRows={2}
              margin="normal"
              label={reasonLabel}
              helperText={reasonHelper}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          ) : null}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={onClose} disabled={busy} color="inherit">
            {cancelText}
          </Button>
          <Button
            type="submit"
            variant="contained"
            color={tone}
            disabled={!canConfirm}
            startIcon={busy ? <CircularProgress size={16} color="inherit" /> : null}
          >
            {confirmText}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

export { ConfirmDialog };
