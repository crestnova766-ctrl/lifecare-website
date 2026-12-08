import React, { useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import Table from "@mui/material/Table";
import TableHead from "@mui/material/TableHead";
import TableBody from "@mui/material/TableBody";
import TableRow from "@mui/material/TableRow";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import api from "../../api/client";
import { PageHeader, EmptyState, ErrorAlert, LoadingBlock } from "../../components";
import { ChartCard, DarkTooltip, axisProps, barProps, chartColors, gridProps, yAxisProps } from "../../components/charts";
import { SeriesLegend } from "./components/AnalyticsTrendChart";
import AnalyticsPeriodPicker from "./components/AnalyticsPeriodPicker";
import AnalyticsDefinitionsPanel from "./components/AnalyticsDefinitionsPanel";
import {
  KPI_META,
  PERIOD_PRESETS,
  clinicLabel,
  fmtYmd,
  idOf,
  kpiCaption,
  kpiDisplay,
  kpiNumber,
  normaliseDefinitions,
  rangeForPreset,
  useDefinitions,
  useLoader,
  useLookups,
} from "./components/AnalyticsHelpers";

const DEFAULT_PRESET = "90";
const CHART_KEYS = ["noShowRate", "utilisation", "cancellationRate"];

function side(data, ...keys) {
  const k = keys.find((x) => data && data[x]);
  const s = k ? data[k] : null;
  if (!s) return { clinic: null, kpis: null };
  return { clinic: s.clinic || null, kpis: s.kpis || s };
}

function fmtDiff(meta, diff) {
  if (diff == null || Number.isNaN(diff)) return "n/a";
  const sign = diff > 0 ? "+" : diff < 0 ? "-" : "";
  const abs = Math.abs(diff);
  switch (meta.kind) {
    case "rate":
      return `${sign}${abs.toFixed(1)} pp`;
    case "days":
      return `${sign}${abs.toFixed(1)} days`;
    default:
      return `${sign}${Math.round(abs)} min`;
  }
}

function diffTone(meta, diff) {
  if (diff == null || Math.abs(diff) < 1e-9 || !meta.better) return "text.primary";
  const aBetter = meta.better === "high" ? diff > 0 : diff < 0;
  return aBetter ? "success.main" : "error.main";
}

function diffNote(meta, diff) {
  if (diff == null || Math.abs(diff) < 1e-9) return "No difference";
  if (!meta.better) return diff > 0 ? "A higher" : "B higher";
  const aBetter = meta.better === "high" ? diff > 0 : diff < 0;
  return aBetter ? "A better" : "B better";
}

const SOFT_CARD = { p: { xs: 2, sm: 2.75 }, borderRadius: "22px" };

// One clinic's headline rates as a soft card (A gets the tinted panel, B a white card).
function ClinicSummary({ tag, name, kpis, tinted }) {
  return (
    <Paper
      elevation={tinted ? 0 : 1}
      component="section"
      aria-label={`Clinic ${tag}: ${name}`}
      sx={{ ...SOFT_CARD, background: tinted ? chartColors.accentSoft : undefined, height: "100%" }}
    >
      <Stack direction="row" sx={{ alignItems: "center", gap: 1.25, mb: 2 }}>
        <Box
          aria-hidden="true"
          sx={{
            width: 36,
            height: 36,
            borderRadius: "12px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontWeight: 600,
            color: "#FFFFFF",
            bgcolor: tag === "A" ? chartColors.accent : chartColors.teal,
          }}
        >
          {tag}
        </Box>
        <Typography variant="h6" component="h2" sx={{ fontWeight: 500, fontSize: "1.15rem", minWidth: 0 }} noWrap>
          {name}
        </Typography>
      </Stack>
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 1.5 }}>
        {KPI_META.filter((m) => CHART_KEYS.includes(m.key)).map((m) => (
          <Box key={m.key} sx={{ minWidth: 0 }}>
            <Typography variant="caption" color="text.secondary" component="p" noWrap title={m.label}>
              {m.label}
            </Typography>
            <Typography sx={{ fontSize: { xs: "1.4rem", sm: "1.9rem" }, fontWeight: 400, lineHeight: 1.2, letterSpacing: "-0.02em" }}>
              {kpiDisplay(kpis, m)}
            </Typography>
          </Box>
        ))}
      </Box>
    </Paper>
  );
}

export default function ComparePage() {
  const [sp, setSp] = useSearchParams();
  const theme = useTheme();
  const isXs = useMediaQuery(theme.breakpoints.down("sm"));
  const lookups = useLookups({ providers: false });
  const clinics = lookups.clinics;
  const definitionsFallback = useDefinitions();

  const presetRaw = sp.get("period") || DEFAULT_PRESET;
  const preset = PERIOD_PRESETS.some((p) => p.value === presetRaw) ? presetRaw : DEFAULT_PRESET;
  const custom = preset === "custom";
  const customFrom = sp.get("from") || "";
  const customTo = sp.get("to") || "";
  const customInvalid = custom && (!customFrom || !customTo || customFrom > customTo);
  const period = custom && !customInvalid ? { from: customFrom, to: customTo } : rangeForPreset(custom ? DEFAULT_PRESET : preset);

  const a = sp.get("clinicA") || "";
  const b = sp.get("clinicB") || "";

  // Merge with the newest requested params (ref), not the render-time ones, so quick
  // successive edits (From then To) do not overwrite each other.
  const latestParams = useRef(sp);
  const seenParams = useRef(sp);
  if (seenParams.current !== sp) {
    seenParams.current = sp;
    latestParams.current = sp;
  }
  const setParams = (patch) => {
    const prev = latestParams.current;
    const next = (() => {
      const prevPeriod = prev.get("period") || DEFAULT_PRESET;
      const cur = {
        clinicA: prev.get("clinicA") || "",
        clinicB: prev.get("clinicB") || "",
        period: prevPeriod,
        from: prevPeriod === "custom" ? prev.get("from") || "" : "",
        to: prevPeriod === "custom" ? prev.get("to") || "" : "",
      };
      return cleanCompareParams({ ...cur, ...patch });
    })();
    latestParams.current = new URLSearchParams(next);
    setSp(next, { replace: true });
  };
  const cleanCompareParams = (next) => {
    const clean = {};
    Object.entries(next).forEach(([k, v]) => {
      if (v) clean[k] = v;
    });
    if (clean.period !== "custom") {
      delete clean.from;
      delete clean.to;
    }
    if (clean.period === DEFAULT_PRESET) delete clean.period;
    return clean;
  };

  // Default to the first two clinics in scope.
  useEffect(() => {
    if (lookups.loading || clinics.length < 2) return;
    const ids = clinics.map(idOf);
    const nextA = ids.includes(a) ? a : ids[0];
    const nextB = ids.includes(b) && b !== nextA ? b : ids.find((id) => id !== nextA);
    if (nextA !== a || nextB !== b) setParams({ clinicA: nextA, clinicB: nextB });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookups.loading, clinics.length, a, b]);

  const ready = Boolean(a && b && a !== b);
  const query = { clinicA: a, clinicB: b, from: period.from, to: period.to };
  const key = JSON.stringify(query);
  const res = useLoader(() => api.get("/analytics/compare", query), key, ready);
  const data = res.data?.data || null;
  const A = side(data, "clinicA", "a");
  const B = side(data, "clinicB", "b");
  const nameA = clinicLabel(A.clinic) || clinicLabel(clinics.find((c) => idOf(c) === a)) || "Clinic A";
  const nameB = clinicLabel(B.clinic) || clinicLabel(clinics.find((c) => idOf(c) === b)) || "Clinic B";
  const definitions = useMemo(
    () => (data?.definitions ? normaliseDefinitions(data.definitions) : definitionsFallback),
    [data, definitionsFallback]
  );

  const chartData = KPI_META.filter((m) => CHART_KEYS.includes(m.key)).map((m) => ({
    metric: m.label,
    A: kpiNumber(A.kpis, m),
    B: kpiNumber(B.kpis, m),
  }));

  const clinicSelect = (id, label, value, other, field) => (
    <TextField
      select
      size="small"
      id={id}
      label={label}
      value={clinics.some((c) => idOf(c) === value) ? value : ""}
      onChange={(e) => setParams({ [field]: e.target.value })}
      sx={{ minWidth: 200 }}
    >
      {clinics.map((c) => (
        <MenuItem key={idOf(c)} value={idOf(c)} disabled={idOf(c) === other}>
          {clinicLabel(c)}
        </MenuItem>
      ))}
    </TextField>
  );

  return (
    <Box>
      <PageHeader
        title="Compare clinics"
        subtitle="Two clinics side by side for the same period, measured the same way."
      />

      <Paper elevation={1} sx={{ ...SOFT_CARD, mb: 2.5 }} component="section" aria-label="Comparison settings">
        <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ alignItems: { md: "flex-start" } }}>
          {clinicSelect("compare-clinic-a", "Clinic A", a, b, "clinicA")}
          {clinicSelect("compare-clinic-b", "Clinic B", b, a, "clinicB")}
          <AnalyticsPeriodPicker
            idPrefix="compare-period"
            value={{ preset, from: custom ? customFrom : period.from, to: custom ? customTo : period.to }}
            onChange={({ preset: pr, ...range }) => setParams({ period: pr, ...(pr === "custom" ? range : { from: "", to: "" }) })}
          />
        </Stack>
      </Paper>

      {customInvalid && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Choose a valid custom range (From on or before To). Showing the last 90 days until then.
        </Alert>
      )}
      {lookups.error && <ErrorAlert error={lookups.error} />}

      <Alert severity="info" sx={{ mb: 2 }}>
        Both clinics are measured the same way (see the rules below). Period: {fmtYmd(period.from)} to {fmtYmd(period.to)}, by appointment
        date.
      </Alert>

      {lookups.loading ? (
        <LoadingBlock />
      ) : clinics.length < 2 ? (
        <EmptyState title="Not enough clinics to compare" message="Your account has access to fewer than two clinics." />
      ) : !ready ? (
        <EmptyState title="Choose two different clinics" message="Select Clinic A and Clinic B to compare them." />
      ) : res.error ? (
        <ErrorAlert error={res.error} onRetry={res.reload} />
      ) : res.loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <>
          <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, mb: 2.5 }}>
            <ClinicSummary tag="A" name={nameA} kpis={A.kpis} tinted />
            <ClinicSummary tag="B" name={nameB} kpis={B.kpis} />
          </Box>

          <Paper elevation={1} sx={{ mb: 2.5, borderRadius: "22px", overflow: "hidden" }} component="section" aria-labelledby="compare-table-title">
            <Typography id="compare-table-title" variant="h6" component="h2" sx={{ px: { xs: 2, sm: 2.75 }, pt: 2.5, pb: 1, fontWeight: 500, fontSize: "1.2rem" }}>
              Figures side by side
            </Typography>
            {isXs ? (
              <Box component="ul" sx={{ listStyle: "none", m: 0, p: 2, pt: 1, display: "grid", gap: 1.5 }} aria-label={`KPI comparison of ${nameA} and ${nameB}`}>
                {KPI_META.map((m) => {
                  const va = kpiNumber(A.kpis, m);
                  const vb = kpiNumber(B.kpis, m);
                  const diff = va != null && vb != null ? va - vb : null;
                  return (
                    <Box component="li" key={m.key} sx={{ bgcolor: "#F9FAFA", borderRadius: "16px", p: 1.5 }}>
                      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 1, mb: 0.5 }}>
                        <Typography variant="subtitle2" component="h3">
                          {m.label}
                        </Typography>
                        <Typography variant="body2" sx={{ fontWeight: 700, color: diffTone(m, diff) }}>
                          {fmtDiff(m, diff)}
                          {diff == null ? "" : ` (${diffNote(m, diff)})`}
                        </Typography>
                      </Box>
                      <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1 }}>
                        {[["A", nameA, A.kpis], ["B", nameB, B.kpis]].map(([tag, nm, k]) => (
                          <Box key={tag} sx={{ minWidth: 0 }}>
                            <Typography variant="caption" color="text.secondary" noWrap component="p">
                              {tag}: {nm}
                            </Typography>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                              {kpiDisplay(k, m)}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {kpiCaption(k, m)}
                            </Typography>
                          </Box>
                        ))}
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            ) : (
            <TableContainer sx={{ overflowX: "auto" }}>
              <Table size="small" aria-label={`KPI comparison of ${nameA} and ${nameB}`}>
                <TableHead>
                  <TableRow>
                    <TableCell>Measure</TableCell>
                    <TableCell align="right">A: {nameA}</TableCell>
                    <TableCell align="right">B: {nameB}</TableCell>
                    <TableCell align="right">Difference (A - B)</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {KPI_META.map((m) => {
                    const va = kpiNumber(A.kpis, m);
                    const vb = kpiNumber(B.kpis, m);
                    const diff = va != null && vb != null ? va - vb : null;
                    return (
                      <TableRow key={m.key}>
                        <TableCell component="th" scope="row" sx={{ fontWeight: 600 }}>
                          {m.label}
                        </TableCell>
                        <TableCell align="right">
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {kpiDisplay(A.kpis, m)}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {kpiCaption(A.kpis, m)}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {kpiDisplay(B.kpis, m)}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {kpiCaption(B.kpis, m)}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          <Typography variant="body2" sx={{ fontWeight: 700, color: diffTone(m, diff) }}>
                            {fmtDiff(m, diff)}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {diff == null ? "" : diffNote(m, diff)}
                          </Typography>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
            )}
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", px: { xs: 2, sm: 2.75 }, py: 1.5 }}>
              pp = percentage points (for example 7% to 9% is 2 pp). Green means Clinic A does better, red means Clinic B does. Days booked ahead is neither better nor worse.
            </Typography>
          </Paper>

          <ChartCard
            id="compare-chart"
            title="No-show, utilisation and cancellation rate"
            height={null}
            footer={
              <SeriesLegend
                series={[
                  { key: "A", name: `A: ${nameA}`, color: chartColors.accent },
                  { key: "B", name: `B: ${nameB}`, color: chartColors.teal },
                ]}
              />
            }
          >
            <Box
              sx={{ width: "100%", height: 300 }}
              role="img"
              aria-label={`Grouped bar chart comparing ${nameA} and ${nameB} on no-show rate, utilisation and cancellation rate`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }} barGap={6} barCategoryGap="28%">
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="metric" {...axisProps} interval={0} />
                  <YAxis tickFormatter={(v) => `${v}%`} {...yAxisProps} />
                  <Tooltip
                    content={<DarkTooltip valueFormatter={(v) => (v == null ? "n/a" : `${Number(v).toFixed(1)}%`)} />}
                    cursor={{ fill: "rgba(41,45,50,0.04)" }}
                  />
                  <Bar dataKey="A" name={`A: ${nameA}`} {...barProps(chartColors.accent)} />
                  <Bar dataKey="B" name={`B: ${nameB}`} {...barProps(chartColors.teal)} />
                </BarChart>
              </ResponsiveContainer>
            </Box>
          </ChartCard>
        </>
      ) : null}

      <AnalyticsDefinitionsPanel definitions={definitions} defaultExpanded title="How each figure is worked out (same for both clinics)" />
    </Box>
  );
}
