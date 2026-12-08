import React, { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardActions from "@mui/material/CardActions";
import CardContent from "@mui/material/CardContent";
import CardHeader from "@mui/material/CardHeader";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import TuneIcon from "@mui/icons-material/Tune";
import api from "../../api/client";
import useAsync from "../../hooks/useAsync";
import { PageHeader, EmptyState, ErrorAlert, LoadingBlock, ConfirmDialog } from "../../components";
import { fmtDateTime } from "../../utils/format";
import FormDialog from "./components/FormDialog";
import Toast from "./components/Toast";
import PolicyFields, { POLICY_FIELDS, POLICY_KEYS, formatPolicyValue, normalizePolicy, validatePolicy } from "./components/PolicyFields";
import { fieldError, idOf, listOf } from "./components/formUtils";

const pickPolicy = (p = {}) => Object.fromEntries(POLICY_KEYS.map((k) => [k, k === "reminderOffsetsHours" ? [...(p[k] || [])] : p[k] ?? ""]));

function GlobalPolicyCard({ policy, onSaved }) {
  const [values, setValues] = useState(pickPolicy(policy));
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { setValues(pickPolicy(policy)); setErrors({}); setError(null); }, [policy]);

  const dirty = JSON.stringify(normalizePolicy(values)) !== JSON.stringify(normalizePolicy(pickPolicy(policy)));

  const onSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    const errs = validatePolicy(values);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      await api.put("/policies/global", normalizePolicy(values));
      onSaved();
    } catch (err) {
      setError(err);
      const apiErrs = {};
      for (const k of POLICY_KEYS) { const m = fieldError(err, k); if (m) apiErrs[k] = m; }
      setErrors(apiErrs);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card variant="outlined" component="form" noValidate onSubmit={onSubmit} sx={{ mb: 3 }}>
      <CardHeader
        title="Global policy"
        subheader={policy?.updatedAt ? `Applies to every clinic without an override. Last updated ${fmtDateTime(policy.updatedAt)}` : "Applies to every clinic without an override"}
      />
      <CardContent>
        {error && <ErrorAlert error={error} />}
        <PolicyFields values={values} errors={errors} onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))} />
      </CardContent>
      <CardActions sx={{ px: 3, pb: 2.5, gap: 1, flexWrap: "wrap" }}>
        <Button type="submit" variant="contained" disabled={saving || !dirty}
          startIcon={saving ? <CircularProgress size={18} color="inherit" /> : null}>
          {saving ? "Saving..." : "Save global policy"}
        </Button>
        <Button disabled={saving || !dirty} onClick={() => { setValues(pickPolicy(policy)); setErrors({}); }}>Discard changes</Button>
      </CardActions>
    </Card>
  );
}

function OverrideDialog({ open, entry, global, onClose, onSaved }) {
  const [values, setValues] = useState({});
  const [overridden, setOverridden] = useState({});
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !entry) return;
    const ov = entry.overrides || {};
    setOverridden(Object.fromEntries(POLICY_KEYS.map((k) => [k, ov[k] !== undefined && ov[k] !== null])));
    setValues(pickPolicy({ ...global, ...Object.fromEntries(Object.entries(ov).filter(([, v]) => v !== null && v !== undefined)) }));
    setErrors({});
    setError(null);
  }, [open, entry, global]);

  const onSubmit = async () => {
    setError(null);
    const keys = POLICY_KEYS.filter((k) => overridden[k]);
    const errs = validatePolicy(values, keys);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      await api.put(`/policies/clinic/${entry.clinicId}`, normalizePolicy(values, keys));
      onSaved();
    } catch (err) {
      setError(err);
      const apiErrs = {};
      for (const k of POLICY_KEYS) { const m = fieldError(err, k); if (m) apiErrs[k] = m; }
      setErrors(apiErrs);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog open={open} title={`Policy overrides: ${entry?.clinic?.name || ""}`} onClose={onClose} onSubmit={onSubmit}
      saving={saving} error={error} maxWidth="md" submitText="Save overrides">
      <Alert severity="info" variant="outlined">
        Switch on only the settings that differ at this clinic. Everything else follows the global policy.
      </Alert>
      <PolicyFields
        overrideMode
        values={values}
        errors={errors}
        overridden={overridden}
        inherited={global || {}}
        onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))}
        onToggleOverride={(k, on) => setOverridden((s) => ({ ...s, [k]: on }))}
      />
    </FormDialog>
  );
}

function ClinicPolicyCard({ entry, onEdit, onReset }) {
  const ov = entry.overrides || {};
  const overriddenKeys = POLICY_KEYS.filter((k) => ov[k] !== undefined && ov[k] !== null);
  return (
    <Card variant="outlined" sx={{ display: "flex", flexDirection: "column" }}>
      <CardHeader
        title={entry.clinic?.name || "Clinic"}
        subheader={entry.clinic?.code}
        action={overriddenKeys.length
          ? <Chip size="small" color="warning" variant="outlined" label={`${overriddenKeys.length} override${overriddenKeys.length === 1 ? "" : "s"}`} />
          : <Chip size="small" color="success" variant="outlined" label="Uses global" />}
        slotProps={{ title: { variant: "subtitle1", sx: { fontWeight: 600 } } }}
      />
      <CardContent sx={{ pt: 0, flex: 1 }}>
        <Box component="dl" sx={{ m: 0, display: "grid", gap: 1 }}>
          {POLICY_FIELDS.map((f) => {
            const isOv = overriddenKeys.includes(f.key);
            return (
              <Box key={f.key} sx={{ display: "flex", justifyContent: "space-between", gap: 2 }}>
                <Typography component="dt" variant="body2" color="text.secondary">{f.label}</Typography>
                <Typography component="dd" variant="body2" sx={{ m: 0, textAlign: "right", fontWeight: isOv ? 600 : 400, color: isOv ? "warning.dark" : "text.primary" }}>
                  {formatPolicyValue(f.key, entry.effective?.[f.key])}{isOv ? " *" : ""}
                </Typography>
              </Box>
            );
          })}
        </Box>
        {overriddenKeys.length > 0 && (
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>* overridden at this clinic</Typography>
        )}
      </CardContent>
      <CardActions sx={{ px: 3, pb: 2.5, gap: 1, flexWrap: "wrap" }}>
        <Button size="small" variant="outlined" startIcon={<TuneIcon />} onClick={() => onEdit(entry)}>Edit overrides</Button>
        {overriddenKeys.length > 0 && <Button size="small" color="inherit" onClick={() => onReset(entry)}>Reset to global</Button>}
      </CardActions>
    </Card>
  );
}

export default function PoliciesPage() {
  const policiesReq = useAsync(() => api.get("/policies"), []);
  const clinicsReq = useAsync(() => api.get("/clinics"), []);
  const [editing, setEditing] = useState(null);
  const [resetting, setResetting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [toast, setToast] = useState(null);

  const global = policiesReq.data?.data?.global || null;

  // One card per clinic: overrides from GET /policies, falling back to the global values.
  const entries = useMemo(() => {
    const fromApi = policiesReq.data?.data?.clinics || [];
    const byId = new Map(fromApi.map((e) => [idOf(e.clinicId || e.clinic), e]));
    const clinics = listOf(clinicsReq.data);
    const list = clinics.map((c) => {
      const e = byId.get(idOf(c));
      return {
        clinicId: idOf(c),
        clinic: { _id: idOf(c), code: c.code, name: c.name },
        overrides: e?.overrides || {},
        effective: e?.effective || { ...(global || {}), ...(e?.overrides || {}) },
      };
    });
    for (const e of fromApi) {
      if (!clinics.some((c) => idOf(c) === idOf(e.clinicId || e.clinic))) {
        list.push({ ...e, clinicId: idOf(e.clinicId || e.clinic) });
      }
    }
    return list;
  }, [policiesReq.data, clinicsReq.data, global]);

  const reloadAll = () => { policiesReq.reload(); };

  const doReset = async () => {
    if (!resetting) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.put(`/policies/clinic/${resetting.clinicId}`, {});
      setToast({ message: `${resetting.clinic?.name} now follows the global policy.` });
      reloadAll();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
      setResetting(null);
    }
  };

  return (
    <Box>
      <PageHeader title="Policies" subtitle="Cancellation, reminder, booking and no-show rules. Clinics can override the global values." />
      {policiesReq.error && <ErrorAlert error={policiesReq.error} onRetry={policiesReq.reload} />}
      {actionError && <ErrorAlert error={actionError} />}

      {policiesReq.loading && !policiesReq.data ? <LoadingBlock /> : global ? (
        <>
          <GlobalPolicyCard policy={global} onSaved={() => { setToast({ message: "Global policy saved." }); reloadAll(); }} />

          <Typography variant="h6" component="h2" sx={{ mb: 0.5 }}>Clinic overrides</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Values shown are the effective rules at each clinic. Overrides are applied to new bookings and reminders.
          </Typography>
          {clinicsReq.error && <ErrorAlert error={clinicsReq.error} onRetry={clinicsReq.reload} />}
          {entries.length === 0 ? (
            clinicsReq.loading ? <LoadingBlock /> : <EmptyState title="No clinics yet" message="Create clinics in Master data to set clinic-specific rules." />
          ) : (
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", lg: "repeat(3, 1fr)" } }}>
              {entries.map((e) => (
                <ClinicPolicyCard key={e.clinicId} entry={e} onEdit={setEditing} onReset={setResetting} />
              ))}
            </Box>
          )}
        </>
      ) : !policiesReq.error ? (
        <EmptyState title="No policy found" message="The global policy has not been created yet. Run the seed or contact the system owner." />
      ) : null}

      <OverrideDialog
        open={Boolean(editing)}
        entry={editing}
        global={global}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setToast({ message: `Overrides saved for ${editing?.clinic?.name || "clinic"}.` });
          setEditing(null);
          reloadAll();
        }}
      />
      <ConfirmDialog
        open={Boolean(resetting)}
        title="Reset to global policy?"
        message={`All overrides for ${resetting?.clinic?.name || "this clinic"} will be removed and the clinic will follow the global policy.`}
        confirmText="Reset"
        onConfirm={doReset}
        onClose={() => { if (!busy) setResetting(null); }}
        busy={busy}
        tone="warning"
      />
      <Toast toast={toast} onClose={() => setToast(null)} />
    </Box>
  );
}
