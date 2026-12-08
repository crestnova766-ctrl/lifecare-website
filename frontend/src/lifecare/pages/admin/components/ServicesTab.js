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
import { fmtMinutes } from "../../../utils/format";
import FormDialog from "./FormDialog";
import SimpleTable from "./SimpleTable";
import { fieldError, idOf } from "./formUtils";

const DEFAULT_COLOR = "#2E7D32";
const EMPTY = { code: "", name: "", durationMin: 15, color: DEFAULT_COLOR, isActive: true };

function ServiceDialog({ open, service, onClose, onSaved }) {
  const isEdit = Boolean(service);
  const [form, setForm] = useState(EMPTY);
  const [localErrors, setLocalErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setLocalErrors({});
    setForm(service ? {
      code: service.code || "",
      name: service.name || "",
      durationMin: service.durationMin ?? 15,
      color: service.color || DEFAULT_COLOR,
      isActive: service.isActive !== false,
    } : EMPTY);
  }, [open, service]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const onSubmit = async () => {
    setError(null);
    const errs = {};
    const duration = Number(form.durationMin);
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,19}$/.test(form.code.trim())) errs.code = "Use 2-20 letters, digits, - or _";
    if (form.name.trim().length < 2) errs.name = "Enter the service name";
    if (!Number.isInteger(duration) || duration < 5 || duration > 240 || duration % 5 !== 0) {
      errs.durationMin = "Duration must be 5 to 240 minutes in steps of 5";
    }
    if (!/^#[0-9A-Fa-f]{6}$/.test(form.color)) errs.color = "Pick a colour";
    setLocalErrors(errs);
    if (Object.keys(errs).length) return;
    const body = {
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      durationMin: duration,
      color: form.color.toUpperCase(),
      isActive: form.isActive,
    };
    setSaving(true);
    try {
      const res = isEdit ? await api.patch(`/services/${idOf(service)}`, body) : await api.post("/services", body);
      onSaved(res?.data, isEdit);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const err = (k) => localErrors[k] || fieldError(error, k);

  return (
    <FormDialog open={open} title={isEdit ? `Edit service ${service?.code || ""}` : "New service"} onClose={onClose}
      onSubmit={onSubmit} saving={saving} error={error} submitText={isEdit ? "Save changes" : "Create service"}>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 2fr" } }}>
        <TextField label="Code" required value={form.code} onChange={set("code")} autoFocus={!isEdit}
          error={Boolean(err("code"))} helperText={err("code") || "e.g. GP15"}
          slotProps={{ htmlInput: { style: { textTransform: "uppercase" }, maxLength: 20 } }} />
        <TextField label="Service name" required value={form.name} onChange={set("name")}
          error={Boolean(err("name"))} helperText={err("name") || " "} />
        <TextField label="Duration (minutes)" type="number" required value={form.durationMin} onChange={set("durationMin")}
          error={Boolean(err("durationMin"))} helperText={err("durationMin") || "5 to 240, in steps of 5"}
          slotProps={{ htmlInput: { min: 5, max: 240, step: 5 } }} />
        <TextField label="Calendar colour" type="color" value={form.color} onChange={set("color")}
          error={Boolean(err("color"))} helperText={err("color") || "Used on the schedule and booking screens"}
          slotProps={{ htmlInput: { "aria-label": "Calendar colour" } }} />
      </Box>
      <FormControlLabel
        control={<Switch checked={form.isActive} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} />}
        label="Active (inactive services cannot be booked)"
      />
    </FormDialog>
  );
}

export default function ServicesTab({ services, loading, error, reload, onToast }) {
  const [dialog, setDialog] = useState({ open: false, service: null });

  const columns = [
    {
      key: "code", label: "Code",
      render: (s) => (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Box aria-hidden="true" sx={{ width: 14, height: 14, borderRadius: "50%", bgcolor: s.color || "primary.main", border: 1, borderColor: "divider", flexShrink: 0 }} />
          <Typography variant="body2" sx={{ fontWeight: 600, whiteSpace: "nowrap" }}>{s.code}</Typography>
        </Box>
      ),
    },
    { key: "name", label: "Name" },
    { key: "durationMin", label: "Duration", render: (s) => fmtMinutes(s.durationMin) },
    { key: "color", label: "Colour", hideBelow: "md", render: (s) => <Typography variant="body2" sx={{ fontFamily: "monospace" }}>{s.color || "-"}</Typography> },
    {
      key: "isActive", label: "Status",
      render: (s) => <Chip size="small" variant="outlined" color={s.isActive === false ? "default" : "success"} label={s.isActive === false ? "Inactive" : "Active"} />,
    },
  ];

  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, mb: 2, flexWrap: "wrap" }}>
        <Typography variant="body2" color="text.secondary">
          Bookable services. The duration sets how long each appointment occupies the provider.
        </Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ open: true, service: null })}>New service</Button>
      </Box>
      {error && <ErrorAlert error={error} onRetry={reload} />}
      {loading && !services.length ? <LoadingBlock /> : services.length === 0 && !error ? (
        <EmptyState title="No services yet" message="Add services such as a 15-minute consultation."
          action={<Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ open: true, service: null })}>New service</Button>} />
      ) : services.length > 0 ? (
        <SimpleTable ariaLabel="Services" columns={columns} rows={services} onEdit={(s) => setDialog({ open: true, service: s })} />
      ) : null}
      <ServiceDialog open={dialog.open} service={dialog.service}
        onClose={() => setDialog({ open: false, service: null })}
        onSaved={(saved, isEdit) => {
          setDialog({ open: false, service: null });
          onToast(isEdit ? "Service updated." : `Service ${saved?.code || ""} created.`);
          reload();
        }} />
    </Box>
  );
}
