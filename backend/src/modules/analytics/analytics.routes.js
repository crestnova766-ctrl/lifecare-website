// /api/v1/analytics (owner: B5): management KPIs with explicit definitions, trend, breakdown,
// clinic comparison, drill-down and CSV export. Admin (all clinics) and ClinicManager (own clinics).
// Every number comes from services/kpi.js so the dashboard, analytics and scenarios share one definition.
import { Router } from "express";
import { z } from "zod";
import { Appointment, Clinic, Provider, Service } from "../../models/index.js";
import { authorize, allowedClinicIds, assertClinicAccess, ROLE_GROUPS } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, badRequest, notFoundError } from "../../middleware/errors.js";
import { logAudit } from "../../utils/audit.js";
import { toYMD } from "../../utils/time.js";
import { APPOINTMENT_POPULATE, toAppointmentDTO } from "../../services/appointmentDto.js";
import {
  KPI_DEFINITIONS, LEAD_TIME_BANDS, LEAD_TIME_BAND_KEYS, WEEKDAY_LABELS, SLOT_MINUTES, TZ, DEFAULT_PERIOD_DAYS,
  BREAKDOWN_DIMENSIONS, DRILLDOWN_STATUSES,
  normalizeFilters, describeFilters, computeKpis, computeTrend, computeBreakdown, drilldownIds, exportFacts,
} from "../../services/kpi.js";

const router = Router();
router.use(authorize(...ROLE_GROUPS.management));

const MAX_PERIOD_DAYS = 3 * 366;
const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const blankToUndef = (v) => (v === "" || v === null || v === "all" ? undefined : v);
const opt = (schema) => z.preprocess(blankToUndef, schema.optional());
const objectId = z.string().regex(OBJECT_ID_RE, "Invalid id");
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((s) => !Number.isNaN(new Date(`${s}T00:00:00`).getTime()), "Invalid date");

const filterShape = {
  clinicId: opt(z.string().max(2000)), // csv of clinic ids
  serviceId: opt(objectId),
  providerId: opt(objectId),
  weekday: opt(z.coerce.number().int().min(0, "0 = Sunday").max(6, "6 = Saturday")),
  leadTimeBand: opt(z.enum(LEAD_TIME_BAND_KEYS)),
  from: opt(ymd),
  to: opt(ymd),
};
function checkPeriod(q, ctx) {
  if (q.from && q.to) {
    if (q.from > q.to) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["to"], message: "End date must be on or after the start date" });
    const days = (new Date(`${q.to}T00:00:00`) - new Date(`${q.from}T00:00:00`)) / 86400000;
    if (days > MAX_PERIOD_DAYS) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["from"], message: "Period can be at most 3 years" });
  }
}
const pageShape = {
  page: opt(z.coerce.number().int().min(1)),
  limit: opt(z.coerce.number().int().min(1).max(200)),
};
const filtersSchema = z.object(filterShape).passthrough().superRefine(checkPeriod);
const trendSchema = z.object({ ...filterShape, granularity: opt(z.enum(["week", "month"])) }).passthrough().superRefine(checkPeriod);
const breakdownSchema = z.object({ ...filterShape, dimension: z.enum(BREAKDOWN_DIMENSIONS, { errorMap: () => ({ message: `Use one of: ${BREAKDOWN_DIMENSIONS.join(", ")}` }) }) }).passthrough().superRefine(checkPeriod);
const compareSchema = z.object({ ...filterShape, clinicA: objectId, clinicB: objectId }).passthrough().superRefine(checkPeriod);
const drilldownSchema = z.object({ ...filterShape, ...pageShape, kpi: opt(z.enum(Object.keys(DRILLDOWN_STATUSES))) }).passthrough().superRefine(checkPeriod);

// clinicId csv -> scope-checked id array (403 + audit for a clinic outside scope). Default: all allowed (null = all for Admin).
async function resolveClinicIds(req, csv) {
  if (!csv) return allowedClinicIds(req.user);
  const ids = [...new Set(String(csv).split(",").map((s) => s.trim()).filter(Boolean))];
  if (!ids.length) return allowedClinicIds(req.user);
  if (ids.some((id) => !OBJECT_ID_RE.test(id))) throw badRequest("Invalid clinic id", { clinicId: "Invalid clinic id" });
  for (const id of ids) await assertClinicAccess(req, id, { entityType: "Clinic", entityId: id });
  return ids;
}

async function buildFilters(req, overrides = {}) {
  const q = req.valid.query;
  const clinicIds = "clinicIds" in overrides ? overrides.clinicIds : await resolveClinicIds(req, q.clinicId);
  return normalizeFilters({
    clinicIds,
    serviceId: q.serviceId,
    providerId: q.providerId,
    weekday: q.weekday,
    leadTimeBand: q.leadTimeBand,
    from: q.from,
    to: q.to,
  });
}

const LABEL_SOURCES = {
  service: { model: Service, field: "name" },
  provider: { model: Provider, field: "displayName" },
  clinic: { model: Clinic, field: "name" },
};
async function labelLookup(dimension, keys) {
  const src = LABEL_SOURCES[dimension];
  if (!src) return new Map();
  const ids = keys.filter((k) => OBJECT_ID_RE.test(k));
  const docs = await src.model.find({ _id: { $in: ids } }, `${src.field} code`).lean();
  return new Map(docs.map((d) => [String(d._id), d[src.field]]));
}

const clinicSummary = (c) => (c ? { _id: String(c._id), code: c.code, name: c.name } : null);

// GET /analytics/definitions
router.get("/definitions", (req, res) => {
  res.json({
    data: KPI_DEFINITIONS,
    meta: {
      leadTimeBands: LEAD_TIME_BANDS.map(({ key, label }) => ({ key, label })),
      weekdays: WEEKDAY_LABELS.map((label, value) => ({ value, label })),
      slotMinutes: SLOT_MINUTES,
      defaultPeriodDays: DEFAULT_PERIOD_DAYS,
      timezone: TZ,
      notes: [
        "Rates are fractions between 0 and 1; null means the denominator is zero.",
        "An appointment belongs to the period, weekday and clinic of its scheduled start (server time zone).",
        "Lead-time band = calendar days between booking and the appointment start.",
        "Lead-time band filters do not change available minutes (capacity is not booked by lead time).",
      ],
    },
  });
});

// GET /analytics/kpis
router.get("/kpis", validate(filtersSchema, "query"), asyncHandler(async (req, res) => {
  const f = await buildFilters(req);
  const data = await computeKpis(f);
  res.json({ data, filters: describeFilters(f) });
}));

// GET /analytics/trend?granularity=week|month
router.get("/trend", validate(trendSchema, "query"), asyncHandler(async (req, res) => {
  const f = await buildFilters(req);
  const granularity = req.valid.query.granularity || "week";
  const data = await computeTrend(f, granularity);
  res.json({ data, granularity, filters: describeFilters(f) });
}));

// GET /analytics/breakdown?dimension=weekday|service|provider|clinic|leadTimeBand
router.get("/breakdown", validate(breakdownSchema, "query"), asyncHandler(async (req, res) => {
  const f = await buildFilters(req);
  const { dimension } = req.valid.query;
  const data = await computeBreakdown(f, dimension, labelLookup);
  res.json({ data, dimension, filters: describeFilters(f) });
}));

// GET /analytics/compare?clinicA&clinicB&from&to  (same computeKpis + same definitions for both clinics)
router.get("/compare", validate(compareSchema, "query"), asyncHandler(async (req, res) => {
  const { clinicA, clinicB } = req.valid.query;
  await assertClinicAccess(req, clinicA, { entityType: "Clinic", entityId: clinicA });
  await assertClinicAccess(req, clinicB, { entityType: "Clinic", entityId: clinicB });
  const clinics = await Clinic.find({ _id: { $in: [clinicA, clinicB] } }, "code name").lean();
  const byId = new Map(clinics.map((c) => [String(c._id), c]));
  if (!byId.has(clinicA) || !byId.has(clinicB)) throw notFoundError("Clinic");
  const fA = await buildFilters(req, { clinicIds: [clinicA] });
  const fB = await buildFilters(req, { clinicIds: [clinicB] });
  const [kA, kB] = await Promise.all([computeKpis(fA), computeKpis(fB)]);
  const filters = describeFilters(fA);
  filters.clinicIds = [clinicA, clinicB];
  res.json({
    data: {
      clinicA: { clinic: clinicSummary(byId.get(clinicA)), kpis: kA },
      clinicB: { clinic: clinicSummary(byId.get(clinicB)), kpis: kB },
      definitions: KPI_DEFINITIONS,
    },
    filters,
  });
}));

// GET /analytics/drilldown?kpi=no_show|cancelled|late_cancelled|attended|all&page&limit (+ filters)
router.get("/drilldown", validate(drilldownSchema, "query"), asyncHandler(async (req, res) => {
  const f = await buildFilters(req);
  const kpi = req.valid.query.kpi || "all";
  const page = req.valid.query.page || 1;
  const limit = req.valid.query.limit || 25;
  const { ids, total } = await drilldownIds(f, kpi, { page, limit });
  const docs = ids.length ? await Appointment.find({ _id: { $in: ids } }).populate(APPOINTMENT_POPULATE).lean() : [];
  const order = new Map(ids.map((id, i) => [String(id), i]));
  docs.sort((a, b) => order.get(String(a._id)) - order.get(String(b._id)));
  res.json({ data: docs.map((d) => toAppointmentDTO(d)), total, page, limit, kpi, filters: describeFilters(f) });
}));

// ---------- CSV export ----------
function csvCell(v) {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`; // spreadsheet formula guard
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}
const csvLine = (cells) => cells.map(csvCell).join(",");
const hhmm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

// GET /analytics/export.csv (same query params as /kpis). Header lines start with "#" (pandas: comment="#").
router.get("/export.csv", validate(filtersSchema, "query"), asyncHandler(async (req, res) => {
  const f = await buildFilters(req);
  const [kpis, rows] = await Promise.all([computeKpis(f), exportFacts(f)]);
  const ids = (key) => [...new Set(rows.map((r) => String(r[key])))];
  const [clinics, providers, services] = await Promise.all([
    Clinic.find({ _id: { $in: f.clinicIds || ids("clinicId") } }, "code name").lean(),
    Provider.find({ _id: { $in: ids("providerId") } }, "code displayName").lean(),
    Service.find({ _id: { $in: ids("serviceId") } }, "code name").lean(),
  ]);
  const cMap = new Map(clinics.map((c) => [String(c._id), c]));
  const pMap = new Map(providers.map((p) => [String(p._id), p]));
  const sMap = new Map(services.map((s) => [String(s._id), s]));
  const d = describeFilters(f);
  const filterServiceName = f.serviceId ? (sMap.get(f.serviceId)?.name || (await Service.findById(f.serviceId, "name").lean())?.name || f.serviceId) : "All";
  const filterProviderName = f.providerId ? (pMap.get(f.providerId)?.displayName || (await Provider.findById(f.providerId, "displayName").lean())?.displayName || f.providerId) : "All";

  const lines = [];
  const meta = (...cells) => lines.push(`# ${csvLine(cells)}`);
  meta("LifeCare analytics export", "fictional demonstration data");
  meta("generatedAt", new Date().toISOString());
  meta("period", d.from, d.to);
  meta("clinics", f.clinicIds ? f.clinicIds.map((id) => cMap.get(id)?.name || id).join("; ") : "All clinics in scope");
  meta("service", filterServiceName);
  meta("provider", filterProviderName);
  meta("weekday", f.weekday === null ? "All" : WEEKDAY_LABELS[f.weekday]);
  meta("leadTimeBand", f.leadTimeBand || "All");
  meta("kpi", "value", "numerator", "denominator");
  for (const key of ["noShowRate", "utilisation", "cancellationRate", "lateCancellationRate"]) {
    meta(key, kpis[key].value, kpis[key].numerator, kpis[key].denominator);
  }
  meta("medianLeadTimeDays", kpis.medianLeadTimeDays.value, "", kpis.medianLeadTimeDays.n);
  meta("averageDelayMinutes", kpis.averageDelayMinutes.value, "", kpis.averageDelayMinutes.n);
  meta("unusedCapacityMinutes", kpis.unusedCapacity.minutes, "", "");
  meta("unusedCapacitySlots", kpis.unusedCapacity.slots, "", "");
  meta("appointments", kpis.totals.appointments, "", "");
  lines.push("");
  lines.push(csvLine(["refCode", "date", "time", "clinic", "provider", "service", "status", "leadTimeDays", "reminderCoverage", "durationMin"]));
  for (const r of rows) {
    const start = new Date(r.startAt);
    lines.push(csvLine([
      r.refCode || String(r._id),
      toYMD(start),
      hhmm(start),
      cMap.get(String(r.clinicId))?.name || String(r.clinicId),
      pMap.get(String(r.providerId))?.displayName || String(r.providerId),
      sMap.get(String(r.serviceId))?.name || String(r.serviceId),
      r.status,
      typeof r._leadMs === "number" ? Math.round((r._leadMs / 86400000) * 10) / 10 : "",
      r.reminderCoverage ? "true" : "false",
      Math.round(r._minutes),
    ]));
  }
  await logAudit(req, { action: "analytics.export", entityType: "AnalyticsExport", details: { filters: d, rows: rows.length } });
  const filename = `lifecare-analytics-${d.from}-to-${d.to}.csv`;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(`${lines.join("\n")}\n`);
}));

export default router;
