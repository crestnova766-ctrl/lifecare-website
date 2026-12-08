import React, { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Grid from "@mui/material/Grid";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogActions from "@mui/material/DialogActions";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import ScienceOutlinedIcon from "@mui/icons-material/ScienceOutlined";
import SaveOutlinedIcon from "@mui/icons-material/SaveOutlined";
import api from "../../api/client";
import { PageHeader, EmptyState, ErrorAlert, LoadingBlock } from "../../components";
import { fmtDateTime } from "../../utils/format";
import ScenarioForm, { lengthError } from "./components/ScenarioForm";
import ScenarioResults, { SCENARIO_LABEL } from "./components/ScenarioResults";
import ScenarioSavedList from "./components/ScenarioSavedList";
import { clinicLabel, idOf, listOf, rangeForPreset, useLoader, useLookups } from "./components/AnalyticsHelpers";

const DEFAULT_PRESET = "90";

const initialForm = () => ({
  clinicId: "",
  period: { preset: DEFAULT_PRESET, ...rangeForPreset(DEFAULT_PRESET) },
  reminderCoveragePct: null, // null = keep the baseline coverage
  lengths: {},
  reservedSlotsPct: 0,
  overbookingPct: 0,
});

function SavedScenarioDialog({ scenario, onClose, services, clinics }) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const id = scenario?._id;
  const res = useLoader(() => api.get(`/scenarios/${id}`), id || "", Boolean(id));
  const data = res.data?.data || scenario;
  const clinicName = data?.clinic
    ? clinicLabel(data.clinic)
    : data?.clinicId
    ? clinicLabel(clinics.find((c) => idOf(c) === idOf(data.clinicId))) || "Clinic"
    : "All my clinics";
  return (
    <Dialog open={Boolean(scenario)} onClose={onClose} fullWidth maxWidth="md" fullScreen={fullScreen} aria-labelledby="saved-scenario-title">
      <DialogTitle id="saved-scenario-title">{data?.name || "Saved scenario"}</DialogTitle>
      <DialogContent dividers>
        {res.error && <ErrorAlert error={res.error} onRetry={res.reload} />}
        {data && (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              {clinicName} | Created by {data.createdBy?.name || "unknown user"}
              {data.createdAt ? ` on ${fmtDateTime(data.createdAt)}` : ""}
            </Typography>
            <ScenarioResults result={data} services={services} title="Saved comparison with the real past period" />
          </>
        )}
        {!data && res.loading && <LoadingBlock />}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

export default function ScenariosPage() {
  const lookups = useLookups({ providers: false });
  const [form, setForm] = useState(initialForm);
  const [preview, setPreview] = useState({ result: null, body: null, key: "", error: null, busy: false });
  const [formError, setFormError] = useState("");
  const [name, setName] = useState("");
  const [save, setSave] = useState({ busy: false, error: null, message: "" });
  const [viewing, setViewing] = useState(null);

  const clinics = lookups.clinics;
  const selectedClinic = clinics.find((c) => idOf(c) === form.clinicId);
  const services = useMemo(() => {
    const active = lookups.services.filter((s) => s.isActive !== false);
    const offered = selectedClinic && Array.isArray(selectedClinic.serviceIds) ? selectedClinic.serviceIds.map(idOf) : null;
    return offered && offered.length ? active.filter((s) => offered.includes(idOf(s))) : active;
  }, [lookups.services, selectedClinic]);

  const { period } = form;
  const periodValid = Boolean(period.from && period.to && period.from <= period.to);

  // Baseline (empty assumptions) gives the current reminder coverage for the slider.
  const baselineKey = JSON.stringify([form.clinicId, period.from, period.to]);
  const baselineRes = useLoader(
    () => api.post("/scenarios/preview", { clinicId: form.clinicId || null, baselineFrom: period.from, baselineTo: period.to, assumptions: {} }),
    baselineKey,
    periodValid
  );
  const baselineCoverage = baselineRes.data?.data?.baseline?.reminderCoveragePct ?? null;

  const savedRes = useLoader(() => api.get("/scenarios"), "scenarios");
  const savedRows = listOf(savedRes.data);

  const buildBody = () => {
    const lengths = {};
    services.forEach((s) => {
      const id = idOf(s);
      const v = form.lengths[id] ?? s.durationMin;
      if (v !== "" && v != null) lengths[id] = Number(v);
    });
    const assumptions = {
      appointmentLengthByService: lengths,
      reservedSlotsPct: form.reservedSlotsPct,
      overbookingPct: form.overbookingPct,
    };
    if (form.reminderCoveragePct != null) assumptions.reminderCoveragePct = form.reminderCoveragePct;
    return { clinicId: form.clinicId || null, baselineFrom: period.from, baselineTo: period.to, assumptions };
  };
  const currentKey = JSON.stringify(buildBody());
  const stale = Boolean(preview.result) && preview.key !== currentKey;

  const runPreview = async () => {
    setFormError("");
    if (!periodValid) {
      setFormError("Choose a valid past period to compare with (From on or before To).");
      return;
    }
    const badLength = services.find((s) => lengthError(form.lengths[idOf(s)] ?? s.durationMin));
    if (badLength) {
      setFormError(`Fix the appointment length for ${badLength.name || badLength.code}.`);
      return;
    }
    const body = buildBody();
    setPreview((p) => ({ ...p, busy: true, error: null }));
    setSave({ busy: false, error: null, message: "" });
    try {
      const res = await api.post("/scenarios/preview", body);
      setPreview({ result: res?.data || null, body, key: JSON.stringify(body), error: null, busy: false });
    } catch (error) {
      setPreview((p) => ({ ...p, busy: false, error }));
    }
  };

  const saveScenario = async () => {
    if (!name.trim()) {
      setSave({ busy: false, error: null, message: "" });
      setFormError("Enter a scenario name before saving.");
      return;
    }
    setFormError("");
    setSave({ busy: true, error: null, message: "" });
    try {
      const res = await api.post("/scenarios", { ...preview.body, name: name.trim() });
      setSave({ busy: false, error: null, message: `Saved "${res?.data?.name || name.trim()}".` });
      setName("");
      savedRes.reload();
    } catch (error) {
      setSave({ busy: false, error, message: "" });
    }
  };

  const resetAssumptions = () =>
    setForm((f) => ({ ...f, reminderCoveragePct: null, lengths: {}, reservedSlotsPct: 0, overbookingPct: 0 }));

  return (
    <Box>
      <PageHeader
        title="Capacity scenarios"
        subtitle="Try 'what if' changes (more reminders, different appointment lengths, slots kept free, small overbooking) and see the likely effect. Nothing real changes."
      />

      <Alert severity="info" icon={<ScienceOutlinedIcon />} sx={{ mb: 2 }}>
        <strong>{SCENARIO_LABEL}</strong> Results are calculated from the baseline period's observed rates and do not change any real schedule.
      </Alert>

      {lookups.error && <ErrorAlert error={lookups.error} />}

      {lookups.loading ? (
        <LoadingBlock />
      ) : (
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, md: 5 }}>
            <ScenarioForm
              value={form}
              onChange={setForm}
              clinics={clinics}
              services={services}
              baselineCoverage={baselineCoverage}
              baselineLoading={baselineRes.loading}
              onPreview={runPreview}
              previewing={preview.busy}
              onResetAssumptions={resetAssumptions}
            />
            {baselineRes.error && (
              <Box sx={{ mt: 1 }}>
                <ErrorAlert error={baselineRes.error} onRetry={baselineRes.reload} />
              </Box>
            )}
          </Grid>

          <Grid size={{ xs: 12, md: 7 }}>
            <Stack spacing={2}>
              {formError && <Alert severity="error">{formError}</Alert>}
              {preview.error && <ErrorAlert error={preview.error} />}
              {preview.busy && !preview.result && <LoadingBlock />}
              {!preview.result && !preview.busy && !preview.error && (
                <EmptyState
                  title="No preview yet"
                  message="Change the settings and select Preview to compare with what really happened in the chosen period."
                />
              )}
              {preview.result && (
                <>
                  {stale && (
                    <Alert severity="info" action={<Button color="inherit" size="small" onClick={runPreview}>Preview again</Button>}>
                      The assumptions changed since this preview. Run Preview again before saving.
                    </Alert>
                  )}
                  <ScenarioResults result={{ ...preview.body, ...preview.result }} services={services} />
                  <Paper elevation={1} sx={{ p: { xs: 2, sm: 2.75 }, borderRadius: "22px" }} component="section" aria-labelledby="save-scenario-title">
                    <Typography id="save-scenario-title" variant="subtitle1" component="h2" sx={{ fontWeight: 600, mb: 1 }}>
                      Save this scenario
                    </Typography>
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { sm: "flex-start" } }}>
                      <TextField
                        size="small"
                        id="scenario-name"
                        label="Scenario name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        slotProps={{ htmlInput: { maxLength: 120 } }}
                        sx={{ flexGrow: 1 }}
                      />
                      <Button
                        variant="contained"
                        startIcon={<SaveOutlinedIcon />}
                        onClick={saveScenario}
                        disabled={save.busy || stale || !name.trim()}
                      >
                        {save.busy ? "Saving..." : "Save scenario"}
                      </Button>
                    </Stack>
                    <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
                      Saving stores the assumptions, the baseline period and both result sets so the comparison stays traceable.
                    </Typography>
                    {save.error && (
                      <Box sx={{ mt: 1 }}>
                        <ErrorAlert error={save.error} />
                      </Box>
                    )}
                    {save.message && (
                      <Alert severity="success" sx={{ mt: 1 }}>
                        {save.message}
                      </Alert>
                    )}
                  </Paper>
                </>
              )}
            </Stack>
          </Grid>
        </Grid>
      )}

      <ScenarioSavedList
        rows={savedRows}
        loading={savedRes.loading}
        error={savedRes.error}
        onRetry={savedRes.reload}
        onView={setViewing}
        services={lookups.services}
        clinics={clinics}
        selectedId={viewing?._id}
      />

      <SavedScenarioDialog scenario={viewing} onClose={() => setViewing(null)} services={lookups.services} clinics={clinics} />
    </Box>
  );
}
