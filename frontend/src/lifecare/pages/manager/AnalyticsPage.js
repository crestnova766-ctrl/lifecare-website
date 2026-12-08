import React, { useMemo, useRef, useState } from "react";
import { Link as RouterLink, useSearchParams } from "react-router-dom";
import Box from "@mui/material/Box";
import Grid from "@mui/material/Grid";
import Paper from "@mui/material/Paper";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import DownloadIcon from "@mui/icons-material/Download";
import CompareArrowsIcon from "@mui/icons-material/CompareArrows";
import api, { apiUrl } from "../../api/client";
import { PageHeader, EmptyState, ErrorAlert, LoadingBlock } from "../../components";
import AnalyticsFilterBar from "./components/AnalyticsFilterBar";
import AnalyticsKpiCards from "./components/AnalyticsKpiCards";
import AnalyticsDrilldownDialog from "./components/AnalyticsDrilldownDialog";
import AnalyticsTrendChart from "./components/AnalyticsTrendChart";
import AnalyticsBreakdownChart, { BREAKDOWN_DIMENSIONS } from "./components/AnalyticsBreakdownChart";
import AnalyticsReminderCard from "./components/AnalyticsReminderCard";
import AnalyticsDefinitionsPanel from "./components/AnalyticsDefinitionsPanel";
import {
  LEAD_TIME_BANDS,
  PERIOD_PRESETS,
  WEEKDAYS,
  cleanQuery,
  fmtNumber,
  fmtYmd,
  rangeForPreset,
  totalAppointments,
  useDefinitions,
  useLoader,
  useLookups,
} from "./components/AnalyticsHelpers";

const DEFAULT_PRESET = "90";

function parseFilters(sp) {
  const presetRaw = sp.get("period") || DEFAULT_PRESET;
  const preset = PERIOD_PRESETS.some((p) => p.value === presetRaw) ? presetRaw : DEFAULT_PRESET;
  let from = "";
  let to = "";
  if (preset === "custom") {
    from = sp.get("from") || "";
    to = sp.get("to") || "";
  } else {
    ({ from, to } = rangeForPreset(preset));
  }
  const weekday = sp.get("weekday") || "";
  const band = sp.get("leadTimeBand") || "";
  return {
    clinicIds: (sp.get("clinicId") || "").split(",").filter(Boolean),
    serviceId: sp.get("serviceId") || "",
    providerId: sp.get("providerId") || "",
    weekday: WEEKDAYS.some((w) => w.value === weekday) ? weekday : "",
    leadTimeBand: LEAD_TIME_BANDS.some((b) => b.value === band) ? band : "",
    preset,
    from,
    to,
  };
}

function toSearch(f, extra) {
  return cleanQuery({
    clinicId: f.clinicIds,
    serviceId: f.serviceId,
    providerId: f.providerId,
    weekday: f.weekday,
    leadTimeBand: f.leadTimeBand,
    period: f.preset === DEFAULT_PRESET ? "" : f.preset,
    from: f.preset === "custom" ? f.from : "",
    to: f.preset === "custom" ? f.to : "",
    ...extra,
  });
}

const COUNT_LABELS = [
  ["appointments", "Appointments (not counting moved ones)"],
  ["attended", "Attended"],
  ["noShow", "No-show"],
  ["cancelled", "Cancelled"],
  ["lateCancelled", "Late-cancelled"],
  ["booked", "Still booked"],
  ["checkedIn", "Checked in"],
  ["rescheduled", "Moved to a new time (not counted)"],
];

export default function AnalyticsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const spKey = searchParams.toString();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filters = useMemo(() => parseFilters(searchParams), [spKey]);
  const granularity = searchParams.get("granularity") === "month" ? "month" : "week";
  const dimRaw = searchParams.get("dimension");
  const dimension = BREAKDOWN_DIMENSIONS.some((d) => d.value === dimRaw) ? dimRaw : "weekday";

  const customInvalid = filters.preset === "custom" && (!filters.from || !filters.to || filters.from > filters.to);
  const period = customInvalid ? rangeForPreset(DEFAULT_PRESET) : { from: filters.from, to: filters.to };

  // Query sent to every analytics endpoint (and the CSV export).
  const query = useMemo(
    () =>
      cleanQuery({
        clinicId: filters.clinicIds,
        serviceId: filters.serviceId,
        providerId: filters.providerId,
        weekday: filters.weekday,
        leadTimeBand: filters.leadTimeBand,
        from: period.from,
        to: period.to,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spKey, period.from, period.to]
  );
  const queryKey = JSON.stringify(query);

  const lookups = useLookups();
  const definitions = useDefinitions();
  const kpiRes = useLoader(() => api.get("/analytics/kpis", query), queryKey);
  const kpis = kpiRes.data?.data || null;
  const total = totalAppointments(kpis);
  const isEmpty = kpis && total === 0;

  const [drill, setDrill] = useState(null);
  const [csvState, setCsvState] = useState({ busy: false, error: null });

  // Quick successive edits (e.g. From then To) must merge with the newest params, not the
  // render-time ones, so the latest requested params are tracked in a ref.
  const latestParams = useRef(searchParams);
  const seenParams = useRef(searchParams);
  if (seenParams.current !== searchParams) {
    // The URL really changed: it is now the newest state.
    seenParams.current = searchParams;
    latestParams.current = searchParams;
  }
  const setParams = (patch = {}, extra = {}) => {
    const prev = latestParams.current;
    const cur = parseFilters(prev);
    const next = { ...cur, ...patch };
    if (next.preset === "custom") {
      // Keep the visible range when switching to custom with one bound still empty.
      const fallback = rangeForPreset(DEFAULT_PRESET);
      next.from = next.from || cur.from || fallback.from;
      next.to = next.to || cur.to || fallback.to;
    }
    const nextSearch = toSearch(next, { granularity: prev.get("granularity") || "", dimension: prev.get("dimension") || "", ...extra });
    latestParams.current = new URLSearchParams(nextSearch);
    setSearchParams(nextSearch, { replace: true });
  };
  const updateFilters = (patch) => setParams(patch);
  const resetFilters = () => setSearchParams({}, { replace: true });

  const downloadCsv = async () => {
    setCsvState({ busy: true, error: null });
    try {
      if (typeof api.download === "function") {
        await api.download("/analytics/export.csv", query, `lifecare-kpis-${period.from}-to-${period.to}.csv`);
      } else {
        window.location.assign(apiUrl("/analytics/export.csv", query));
      }
      setCsvState({ busy: false, error: null });
    } catch (error) {
      setCsvState({ busy: false, error });
    }
  };

  return (
    <Box>
      <PageHeader
        title="Management analytics"
        subtitle="Missed appointments, how busy clinicians are, and unused time. Hover a figure to see how it is worked out."
        actions={
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
            <Button component={RouterLink} to="/manager/compare" variant="outlined" startIcon={<CompareArrowsIcon />}>
              Compare clinics
            </Button>
            <Button variant="contained" startIcon={<DownloadIcon />} onClick={downloadCsv} disabled={csvState.busy}>
              {csvState.busy ? "Preparing CSV..." : "Download CSV"}
            </Button>
          </Stack>
        }
      />

      <AnalyticsFilterBar filters={filters} onChange={updateFilters} onReset={resetFilters} lookups={lookups} />

      {customInvalid && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Choose a valid custom range (From on or before To). Showing the last 90 days until then.
        </Alert>
      )}
      {csvState.error && <ErrorAlert error={csvState.error} />}
      {lookups.error && <ErrorAlert error={lookups.error} />}

      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        Period: {fmtYmd(period.from)} to {fmtYmd(period.to)} (appointments by scheduled start)
        {total != null ? ` | ${fmtNumber(total)} appointments` : ""}
      </Typography>

      {kpiRes.error && <ErrorAlert error={kpiRes.error} onRetry={kpiRes.reload} />}

      {kpiRes.loading && !kpis ? (
        <LoadingBlock />
      ) : isEmpty ? (
        <EmptyState
          title="No appointments match these filters"
          message="Choose a longer period or clear a filter (clinic, service, provider, weekday or booking notice) to see figures."
          action={
            <Button variant="outlined" onClick={resetFilters}>
              Reset filters
            </Button>
          }
        />
      ) : kpis ? (
        <>
          <AnalyticsKpiCards kpis={kpis} definitions={definitions} onSelect={setDrill} selectedKey={drill?.key} />

          <Grid container spacing={2.5}>
            <Grid size={{ xs: 12, lg: 6 }}>
              <AnalyticsTrendChart
                query={query}
                granularity={granularity}
                onGranularityChange={(g) => setParams({}, { granularity: g === "week" ? "" : g })}
              />
            </Grid>
            <Grid size={{ xs: 12, lg: 6 }}>
              <AnalyticsBreakdownChart
                query={query}
                dimension={dimension}
                onDimensionChange={(d) => setParams({}, { dimension: d === "weekday" ? "" : d })}
              />
            </Grid>
            {kpis.reminderSplit && (
              <Grid size={{ xs: 12, md: 6 }}>
                <AnalyticsReminderCard split={kpis.reminderSplit} />
              </Grid>
            )}
            {kpis.totals && (
              <Grid size={{ xs: 12, md: kpis.reminderSplit ? 6 : 12 }}>
                <Paper elevation={1} sx={{ p: { xs: 2, sm: 2.75 }, height: "100%", borderRadius: "22px" }} component="section" aria-labelledby="counts-title">
                  <Typography id="counts-title" variant="h6" component="h2" sx={{ mb: 1.5, fontWeight: 500, fontSize: "1.2rem" }}>
                    Appointment counts
                  </Typography>
                  <Box
                    component="dl"
                    sx={{ m: 0, display: "grid", gridTemplateColumns: { xs: "1fr auto", sm: "1fr auto 1fr auto" }, columnGap: 2, rowGap: 0.5 }}
                  >
                    {COUNT_LABELS.filter(([k]) => kpis.totals[k] != null).map(([k, label]) => (
                      <React.Fragment key={k}>
                        <Typography component="dt" variant="body2" color="text.secondary">
                          {label}
                        </Typography>
                        <Typography component="dd" variant="body2" sx={{ m: 0, fontWeight: 600, textAlign: "right" }}>
                          {fmtNumber(kpis.totals[k])}
                        </Typography>
                      </React.Fragment>
                    ))}
                  </Box>
                </Paper>
              </Grid>
            )}
          </Grid>
        </>
      ) : null}

      <AnalyticsDefinitionsPanel definitions={definitions} />

      <AnalyticsDrilldownDialog open={Boolean(drill)} meta={drill} query={query} onClose={() => setDrill(null)} />
    </Box>
  );
}
