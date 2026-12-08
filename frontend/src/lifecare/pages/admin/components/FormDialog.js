import React from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import CircularProgress from "@mui/material/CircularProgress";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import { ErrorAlert } from "../../../components";

// Dialog wrapper for create/edit forms: full screen on phones, shows the API error, Save + Cancel.
export default function FormDialog({
  open, title, onClose, onSubmit, saving = false, error, submitText = "Save", maxWidth = "sm", children,
}) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const titleId = `form-dialog-${String(title || "").replace(/\W+/g, "-").toLowerCase()}`;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!saving) onSubmit();
  };

  return (
    <Dialog
      open={open}
      onClose={saving ? undefined : onClose}
      fullWidth
      maxWidth={maxWidth}
      fullScreen={fullScreen}
      aria-labelledby={titleId}
    >
      <Box component="form" noValidate onSubmit={handleSubmit} sx={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}>
        <DialogTitle id={titleId}>{title}</DialogTitle>
        <DialogContent dividers>
          {error && (
            <ErrorAlert error={error} />
          )}
          <Box sx={{ display: "grid", gap: 2 }}>{children}</Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={saving}
            startIcon={saving ? <CircularProgress size={18} color="inherit" /> : null}>
            {saving ? "Saving..." : submitText}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
