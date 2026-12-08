import React, { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import api from "../../../api/client";
import { EmptyState, ErrorAlert, LoadingBlock } from "../../../components";
import FormDialog from "./FormDialog";
import SimpleTable from "./SimpleTable";
import { fieldError, idOf } from "./formUtils";

const EMPTY = { code: "", label: "", isActive: true };

function ReasonDialog({ open, reason, onClose, onSaved }) {
  const isEdit = Boolean(reason);
  const [form, setForm] = useState(EMPTY);
  const [localErrors, setLocalErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setLocalErrors({});
    setForm(reason ? { code: reason.code || "", label: reason.label || "", isActive: reason.isActive !== false } : EMPTY);
  }, [open, reason]);

  const onSubmit = async () => {
    setError(null);
    const errs = {};
    if (!isEdit && !/^[A-Za-z0-9][A-Za-z0-9_]{1,39}$/.test(form.code.trim())) errs.code = "Use 2-40 letters, digits or _";
    if (form.label.trim().length < 2) errs.label = "Enter the label staff will see";
    setLocalErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const res = isEdit
        ? await api.patch(`/cancellation-reasons/${idOf(reason)}`, { label: form.label.trim(), isActive: form.isActive })
        : await api.post("/cancellation-reasons", { code: form.code.trim().toUpperCase(), label: form.label.trim(), isActive: form.isActive });
      onSaved(res?.data, isEdit);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const err = (k) => localErrors[k] || fieldError(error, k);

  return (
    <FormDialog open={open} title={isEdit ? "Edit cancellation reason" : "New cancellation reason"} onClose={onClose}
      onSubmit={onSubmit} saving={saving} error={error} submitText={isEdit ? "Save changes" : "Create reason"}>
      <TextField label="Code" required value={form.code} disabled={isEdit} autoFocus={!isEdit}
        onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
        error={Boolean(err("code"))} helperText={err("code") || (isEdit ? "The code cannot be changed (reports use it)" : "e.g. PATIENT_REQUEST")}
        slotProps={{ htmlInput: { style: { textTransform: "uppercase" }, maxLength: 40 } }} />
      <TextField label="Label" required value={form.label} autoFocus={isEdit}
        onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
        error={Boolean(err("label"))} helperText={err("label") || "Shown in the cancel dialog"} />
      <FormControlLabel
        control={<Switch checked={form.isActive} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} />}
        label="Active (inactive reasons are hidden when cancelling)"
      />
    </FormDialog>
  );
}

export default function ReasonsTab({ reasons, loading, error, reload, onToast }) {
  const [dialog, setDialog] = useState({ open: false, reason: null });

  const columns = [
    { key: "code", label: "Code", render: (r) => <Typography variant="body2" sx={{ fontWeight: 600, fontFamily: "monospace" }}>{r.code}</Typography> },
    { key: "label", label: "Label" },
    {
      key: "isActive", label: "Status",
      render: (r) => <Chip size="small" variant="outlined" color={r.isActive === false ? "default" : "success"} label={r.isActive === false ? "Inactive" : "Active"} />,
    },
  ];

  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, mb: 2, flexWrap: "wrap" }}>
        <Typography variant="body2" color="text.secondary">
          Reasons staff choose when cancelling. They feed the cancellation analytics.
        </Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ open: true, reason: null })}>New reason</Button>
      </Box>
      {error && <ErrorAlert error={error} onRetry={reload} />}
      {loading && !reasons.length ? <LoadingBlock /> : reasons.length === 0 && !error ? (
        <EmptyState title="No cancellation reasons yet" message="Add reasons such as 'Patient request' or 'Clinic closure'."
          action={<Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ open: true, reason: null })}>New reason</Button>} />
      ) : reasons.length > 0 ? (
        <SimpleTable ariaLabel="Cancellation reasons" columns={columns} rows={reasons}
          editLabel={(r) => `Edit ${r.label}`} onEdit={(r) => setDialog({ open: true, reason: r })} />
      ) : null}
      <ReasonDialog open={dialog.open} reason={dialog.reason}
        onClose={() => setDialog({ open: false, reason: null })}
        onSaved={(saved, isEdit) => {
          setDialog({ open: false, reason: null });
          onToast(isEdit ? "Reason updated." : `Reason ${saved?.code || ""} created.`);
          reload();
        }} />
    </Box>
  );
}
