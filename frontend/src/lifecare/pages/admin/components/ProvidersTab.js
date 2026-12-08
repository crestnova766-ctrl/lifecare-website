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
import { fieldError, idOf, idsOf, namesFor } from "./formUtils";

const EMPTY = { code: "", displayName: "", specialty: "", clinicIds: [], serviceIds: [], isActive: true };

function ProviderDialog({ open, provider, clinics, services, onClose, onSaved }) {
  const isEdit = Boolean(provider);
  const [form, setForm] = useState(EMPTY);
  const [localErrors, setLocalErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setLocalErrors({});
    setForm(provider ? {
      code: provider.code || "",
      displayName: provider.displayName || "",
      specialty: provider.specialty || "",
      clinicIds: idsOf(provider.clinicIds?.length ? provider.clinicIds : provider.clinics),
      serviceIds: idsOf(provider.serviceIds?.length ? provider.serviceIds : provider.services),
      isActive: provider.isActive !== false,
    } : EMPTY);
  }, [open, provider]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const onSubmit = async () => {
    setError(null);
    const errs = {};
    if (form.code.trim().length < 2) errs.code = "Code is required (2-20 characters)";
    if (form.displayName.trim().length < 2) errs.displayName = "Enter the provider's display name";
    if (!form.clinicIds.length) errs.clinicIds = "Assign at least one clinic";
    setLocalErrors(errs);
    if (Object.keys(errs).length) return;
    const body = {
      code: form.code.trim().toUpperCase(),
      displayName: form.displayName.trim(),
      specialty: form.specialty.trim(),
      clinicIds: form.clinicIds,
      serviceIds: form.serviceIds,
      isActive: form.isActive,
    };
    setSaving(true);
    try {
      const res = isEdit ? await api.patch(`/providers/${idOf(provider)}`, body) : await api.post("/providers", body);
      onSaved(res?.data, isEdit);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const err = (k) => localErrors[k] || fieldError(error, k);
  const clinicOptions = clinics.filter((c) => c.isActive !== false || form.clinicIds.includes(idOf(c)));
  const serviceOptions = services.filter((s) => s.isActive !== false || form.serviceIds.includes(idOf(s)));

  return (
    <FormDialog open={open} title={isEdit ? `Edit provider ${provider?.code || ""}` : "New provider"} onClose={onClose}
      onSubmit={onSubmit} saving={saving} error={error} submitText={isEdit ? "Save changes" : "Create provider"}>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 2fr" } }}>
        <TextField label="Code" required value={form.code} onChange={set("code")} autoFocus={!isEdit}
          error={Boolean(err("code"))} helperText={err("code") || "e.g. PRV-01"}
          slotProps={{ htmlInput: { style: { textTransform: "uppercase" }, maxLength: 20 } }} />
        <TextField label="Display name" required value={form.displayName} onChange={set("displayName")}
          error={Boolean(err("displayName"))} helperText={err("displayName") || "Shown on schedules, e.g. Dr A. Rahman"} />
      </Box>
      <TextField label="Specialty / role" value={form.specialty} onChange={set("specialty")}
        error={Boolean(err("specialty"))} helperText={err("specialty") || "Administrative label only, e.g. General practice, Nurse"} />
      <EntityMultiSelect label="Clinics" required options={clinicOptions} value={form.clinicIds}
        onChange={(clinicIds) => setForm((f) => ({ ...f, clinicIds }))}
        error={err("clinicIds")} helperText="Clinics where this provider can be rostered" />
      <EntityMultiSelect label="Services" options={serviceOptions} value={form.serviceIds}
        onChange={(serviceIds) => setForm((f) => ({ ...f, serviceIds }))}
        getLabel={(s) => `${s.code} - ${s.name}${s.durationMin ? ` (${s.durationMin} min)` : ""}`}
        error={err("serviceIds")} helperText="Services this provider can deliver" />
      <FormControlLabel
        control={<Switch checked={form.isActive} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} />}
        label="Active (inactive providers are hidden from booking)"
      />
    </FormDialog>
  );
}

export default function ProvidersTab({ providers, clinics, services, loading, error, reload, onToast }) {
  const [dialog, setDialog] = useState({ open: false, provider: null });

  const chips = (items) => (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
      {items.map((x) => <Chip key={idOf(x)} size="small" variant="outlined" label={x.code || x.name} />)}
      {!items.length && <Typography variant="body2" color="text.secondary">None</Typography>}
    </Box>
  );

  const columns = [
    { key: "code", label: "Code", render: (p) => <Typography variant="body2" sx={{ fontWeight: 600, whiteSpace: "nowrap" }}>{p.code}</Typography> },
    {
      key: "displayName", label: "Name",
      render: (p) => (
        <Box>
          <Typography variant="body2">{p.displayName}</Typography>
          {p.specialty && <Typography variant="caption" color="text.secondary">{p.specialty}</Typography>}
        </Box>
      ),
    },
    { key: "clinics", label: "Clinics", hideBelow: "sm", render: (p) => chips(p.clinics?.length ? p.clinics : namesFor(p.clinicIds, clinics)) },
    { key: "services", label: "Services", hideBelow: "md", render: (p) => chips(p.services?.length ? p.services : namesFor(p.serviceIds, services)) },
    { key: "account", label: "Account", hideBelow: "lg", render: (p) => (p.userId ? <Chip size="small" label="Linked" color="primary" variant="outlined" /> : <Typography variant="body2" color="text.secondary">-</Typography>) },
    {
      key: "isActive", label: "Status",
      render: (p) => <Chip size="small" variant="outlined" color={p.isActive === false ? "default" : "success"} label={p.isActive === false ? "Inactive" : "Active"} />,
    },
  ];

  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, mb: 2, flexWrap: "wrap" }}>
        <Typography variant="body2" color="text.secondary">
          Providers who can be rostered. Link a sign-in account to a provider from the Users page.
        </Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ open: true, provider: null })}>New provider</Button>
      </Box>
      {error && <ErrorAlert error={error} onRetry={reload} />}
      {loading && !providers.length ? <LoadingBlock /> : providers.length === 0 && !error ? (
        <EmptyState title="No providers yet" message="Add providers, then build their weekly rosters."
          action={<Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ open: true, provider: null })}>New provider</Button>} />
      ) : providers.length > 0 ? (
        <SimpleTable ariaLabel="Providers" columns={columns} rows={providers}
          editLabel={(p) => `Edit ${p.displayName}`} onEdit={(p) => setDialog({ open: true, provider: p })} />
      ) : null}
      <ProviderDialog open={dialog.open} provider={dialog.provider} clinics={clinics} services={services}
        onClose={() => setDialog({ open: false, provider: null })}
        onSaved={(saved, isEdit) => {
          setDialog({ open: false, provider: null });
          onToast(isEdit ? "Provider updated." : `Provider ${saved?.displayName || ""} created.`);
          reload();
        }} />
    </Box>
  );
}
