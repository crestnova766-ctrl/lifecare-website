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
import EntityMultiSelect from "./EntityMultiSelect";
import OpeningHoursEditor, { openingHoursErrors, summarizeOpeningHours } from "./OpeningHoursEditor";
import { fieldError, idOf, idsOf } from "./formUtils";

const DEFAULT_HOURS = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, open: "08:00", close: "17:00" }));
const EMPTY = { code: "", name: "", address: "", phone: "", openingHours: DEFAULT_HOURS, serviceIds: [], isActive: true };

function ClinicDialog({ open, clinic, services, onClose, onSaved }) {
  const isEdit = Boolean(clinic);
  const [form, setForm] = useState(EMPTY);
  const [localErrors, setLocalErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setLocalErrors({});
    setForm(clinic ? {
      code: clinic.code || "",
      name: clinic.name || "",
      address: clinic.address || "",
      phone: clinic.phone || "",
      openingHours: (clinic.openingHours || []).map((h) => ({ weekday: h.weekday, open: h.open, close: h.close })),
      serviceIds: idsOf(clinic.serviceIds?.length ? clinic.serviceIds : clinic.services),
      isActive: clinic.isActive !== false,
    } : EMPTY);
  }, [open, clinic]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const onSubmit = async () => {
    setError(null);
    const errs = {};
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,19}$/.test(form.code.trim())) errs.code = "Use 2-20 letters, digits, - or _";
    if (form.name.trim().length < 2) errs.name = "Enter the clinic name";
    if (form.phone && !/^[0-9+\-() ]*$/.test(form.phone)) errs.phone = "Use digits, spaces, +, - or ()";
    if (Object.keys(openingHoursErrors(form.openingHours)).length) errs.openingHours = "Fix the highlighted opening hours";
    setLocalErrors(errs);
    if (Object.keys(errs).length) return;
    const body = {
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      address: form.address.trim(),
      phone: form.phone.trim(),
      openingHours: form.openingHours,
      serviceIds: form.serviceIds,
      isActive: form.isActive,
    };
    setSaving(true);
    try {
      const res = isEdit ? await api.patch(`/clinics/${idOf(clinic)}`, body) : await api.post("/clinics", body);
      onSaved(res?.data, isEdit);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const err = (k) => localErrors[k] || fieldError(error, k);
  const serviceOptions = services.filter((s) => s.isActive !== false || form.serviceIds.includes(idOf(s)));

  return (
    <FormDialog open={open} title={isEdit ? `Edit clinic ${clinic?.code || ""}` : "New clinic"} onClose={onClose}
      onSubmit={onSubmit} saving={saving} error={error} maxWidth="md" submitText={isEdit ? "Save changes" : "Create clinic"}>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 2fr" } }}>
        <TextField label="Code" required value={form.code} onChange={set("code")} autoFocus={!isEdit}
          error={Boolean(err("code"))} helperText={err("code") || "Short unique code, e.g. HILL"}
          slotProps={{ htmlInput: { style: { textTransform: "uppercase" }, maxLength: 20 } }} />
        <TextField label="Clinic name" required value={form.name} onChange={set("name")}
          error={Boolean(err("name"))} helperText={err("name") || " "} />
        <TextField label="Phone" value={form.phone} onChange={set("phone")}
          error={Boolean(err("phone"))} helperText={err("phone") || " "} />
        <TextField label="Address" value={form.address} onChange={set("address")}
          error={Boolean(err("address"))} helperText={err("address") || " "} />
      </Box>
      <OpeningHoursEditor value={form.openingHours} onChange={(openingHours) => setForm((f) => ({ ...f, openingHours }))}
        error={err("openingHours")} />
      <EntityMultiSelect
        label="Services offered"
        options={serviceOptions}
        value={form.serviceIds}
        onChange={(serviceIds) => setForm((f) => ({ ...f, serviceIds }))}
        getLabel={(s) => `${s.code} - ${s.name}${s.durationMin ? ` (${s.durationMin} min)` : ""}`}
        error={err("serviceIds")}
        helperText="Only these services can be booked at this clinic"
      />
      <FormControlLabel
        control={<Switch checked={form.isActive} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} />}
        label="Active (inactive clinics cannot take new bookings)"
      />
    </FormDialog>
  );
}

export default function ClinicsTab({ clinics, services, loading, error, reload, onToast }) {
  const [dialog, setDialog] = useState({ open: false, clinic: null });

  const columns = [
    { key: "code", label: "Code", render: (c) => <Typography variant="body2" sx={{ fontWeight: 600, whiteSpace: "nowrap" }}>{c.code}</Typography> },
    {
      key: "name", label: "Name",
      render: (c) => (
        <Box>
          <Typography variant="body2">{c.name}</Typography>
          {c.address && <Typography variant="caption" color="text.secondary">{c.address}</Typography>}
        </Box>
      ),
    },
    { key: "phone", label: "Phone", hideBelow: "lg", render: (c) => c.phone || "-" },
    { key: "hours", label: "Opening hours", hideBelow: "md", render: (c) => <Typography variant="body2">{summarizeOpeningHours(c.openingHours)}</Typography> },
    {
      key: "services", label: "Services", hideBelow: "md",
      render: (c) => {
        const list = c.services?.length ? c.services : [];
        if (!list.length) return <Typography variant="body2" color="text.secondary">{(c.serviceIds || []).length || "None"}</Typography>;
        return (
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
            {list.map((s) => <Chip key={idOf(s)} size="small" variant="outlined" label={s.code} />)}
          </Box>
        );
      },
    },
    {
      key: "isActive", label: "Status",
      render: (c) => <Chip size="small" variant="outlined" color={c.isActive === false ? "default" : "success"} label={c.isActive === false ? "Inactive" : "Active"} />,
    },
  ];

  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, mb: 2, flexWrap: "wrap" }}>
        <Typography variant="body2" color="text.secondary">
          Clinics, their weekly opening hours and the services each one offers.
        </Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ open: true, clinic: null })}>New clinic</Button>
      </Box>
      {error && <ErrorAlert error={error} onRetry={reload} />}
      {loading && !clinics.length ? <LoadingBlock /> : clinics.length === 0 && !error ? (
        <EmptyState title="No clinics yet" message="Add the first clinic to start setting up working hours and bookings."
          action={<Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ open: true, clinic: null })}>New clinic</Button>} />
      ) : clinics.length > 0 ? (
        <SimpleTable ariaLabel="Clinics" columns={columns} rows={clinics} onEdit={(c) => setDialog({ open: true, clinic: c })} />
      ) : null}
      <ClinicDialog open={dialog.open} clinic={dialog.clinic} services={services}
        onClose={() => setDialog({ open: false, clinic: null })}
        onSaved={(saved, isEdit) => {
          setDialog({ open: false, clinic: null });
          onToast(isEdit ? "Clinic updated." : `Clinic ${saved?.code || ""} created.`);
          reload();
        }} />
    </Box>
  );
}
