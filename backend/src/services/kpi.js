// LifeCare KPI engine (owner: B5). ONE definition of every KPI, shared by the analytics API,
// the operational dashboard and the scenario engine (B6). Definitions match CONTRACT.md.
//
// Period semantics used everywhere in this file:
//   from: Date or "YYYY-MM-DD"  -> inclusive (local midnight for a day string)
//   to:   "YYYY-MM-DD"          -> inclusive day (internally: next local midnight, exclusive)
//         Date                 -> exclusive instant
//   Missing from/to -> the last 90 completed days (today - 90 .. yesterday).
// Rates are fractions 0..1 rounded to 4 decimals; null when the denominator is 0.
import mongoose from "mongoose";
import { Appointment, RosterTemplate, RosterException, Provider, ACTIVE_STATUSES } from "../models/index.js";
import { addDays, atTime, dayStart, toYMD } from "../utils/time.js";

export const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const SLOT_MINUTES = 15; // slot equivalents for unused capacity
export const DEFAULT_PERIOD_DAYS = 90;
const MIN_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MIN_MS;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

export const WEEKDAY_LABELS = Object.freeze(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]);
export const LEAD_TIME_BANDS = Object.freeze([
  { key: "same_day", label: "Same day", maxDays: 0 },
  { key: "1_7", label: "1-7 days", maxDays: 7 },
  { key: "8_14", label: "8-14 days", maxDays: 14 },
  { key: "15_30", label: "15-30 days", maxDays: 30 },
  { key: "31_plus", label: "31+ days", maxDays: Infinity },
]);
export const LEAD_TIME_BAND_KEYS = Object.freeze(LEAD_TIME_BANDS.map((b) => b.key));

// Text definitions shown in the UI definitions panel and documented in docs/lifecare/KPI_DEFINITIONS.md.
export const KPI_DEFINITIONS = Object.freeze([
  {
    key: "noShowRate",
    label: "No-show rate",
    formula: "no_show / (attended + no_show)",
    numerator: "Appointments with status no_show whose start is in the period",
    denominator: "Eligible scheduled appointments: attended + no_show among appointments whose start is in the period",
    exclusions: "Cancellations (cancelled, late_cancelled) are excluded and reported separately; rescheduled appointments and appointments still booked or checked in are excluded",
    unit: "ratio",
  },
  {
    key: "utilisation",
    label: "Utilisation",
    formula: "attended appointment minutes / available minutes",
    numerator: "Attended appointment minutes (endAt - startAt of attended appointments starting in the period)",
    denominator: "Available minutes = rostered minutes - breaks - exceptions (leave / blocked time) in the period",
    exclusions: "No-show, cancelled, late-cancelled, rescheduled, booked and checked-in appointments do not count as occupied minutes; inactive or out-of-date rosters add no available minutes",
    unit: "ratio",
  },
  {
    key: "cancellationRate",
    label: "Cancellation rate",
    formula: "(cancelled + late_cancelled) / all non-rescheduled appointments",
    numerator: "Appointments with status cancelled or late_cancelled whose start is in the period",
    denominator: "All non-rescheduled appointments starting in the period",
    exclusions: "Rescheduled appointments are excluded (the replacement appointment is counted instead)",
    unit: "ratio",
  },
  {
    key: "lateCancellationRate",
    label: "Late cancellation rate",
    formula: "late_cancelled / all non-rescheduled appointments",
    numerator: "Appointments with status late_cancelled (cancelled inside the clinic's late-cancellation window) whose start is in the period",
    denominator: "All non-rescheduled appointments starting in the period",
    exclusions: "Rescheduled appointments are excluded",
    unit: "ratio",
  },
  {
    key: "medianLeadTimeDays",
    label: "Median booking lead time",
    formula: "median(startAt - bookedAt) days",
    numerator: "Booking lead time (startAt - bookedAt) of each non-rescheduled appointment starting in the period",
    denominator: "Median over those appointments (n)",
    exclusions: "Rescheduled appointments are excluded",
    unit: "days",
  },
  {
    key: "unusedCapacity",
    label: "Unused capacity",
    formula: "available - booked(active) minutes",
    numerator: "Available minutes (rostered - breaks - exceptions) minus minutes of active appointments (booked, checked_in, attended)",
    denominator: "Not a ratio; also shown as 15-minute slot equivalents",
    exclusions: "Cancelled, late-cancelled, no-show and rescheduled appointments do not occupy capacity",
    unit: "minutes",
  },
  {
    key: "averageDelayMinutes",
    label: "Average delay",
    formula: "mean(seenAt - startAt) minutes where seenAt exists",
    numerator: "Sum of (seenAt - startAt) minutes for appointments starting in the period that have a seenAt time",
    denominator: "Number of appointments with a seenAt time (n)",
    exclusions: "Appointments without arrival / seen data are excluded",
    unit: "minutes",
  },
]);

// ---------- small helpers ----------
const round = (v, dp = 4) => (v === null || v === undefined || Number.isNaN(v) ? null : Math.round(v * 10 ** dp) / 10 ** dp);
export function ratio(numerator, denominator) {
  return { value: denominator > 0 ? round(numerator / denominator) : null, numerator, denominator };
}
const oid = (id) => (id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id)));
const idStr = (v) => (v && v._id ? String(v._id) : String(v));

// Normalise a period (see header). Returns { from: Date, to: Date } with `to` exclusive.
export function normalizePeriod(from, to) {
  const today = dayStart(new Date());
  let start;
  let end;
  if (to === undefined || to === null || to === "") end = today; // up to (excluding) today
  else if (typeof to === "string" && YMD_RE.test(to)) end = addDays(dayStart(to), 1);
  else end = new Date(to);
  if (from === undefined || from === null || from === "") start = addDays(end <= today ? dayStart(end) : today, -DEFAULT_PERIOD_DAYS);
  else if (typeof from === "string" && YMD_RE.test(from)) start = dayStart(from);
  else start = new Date(from);
  if (!(start < end)) end = new Date(start.getTime() + 1); // empty but valid range
  return { from: start, to: end };
}

// Normalise the KPI filter object. clinicIds: array (already scope-checked) or null for all clinics.
export function normalizeFilters(filters = {}) {
  const { from, to } = normalizePeriod(filters.from, filters.to);
  let clinicIds = filters.clinicIds;
  if (clinicIds === undefined && filters.clinicId) clinicIds = [filters.clinicId];
  if (clinicIds !== undefined && clinicIds !== null && !Array.isArray(clinicIds)) clinicIds = [clinicIds];
  const blank = (v) => v === undefined || v === null || v === "";
  return {
    clinicIds: clinicIds ? clinicIds.map(idStr) : null,
    serviceId: blank(filters.serviceId) ? null : idStr(filters.serviceId),
    providerId: blank(filters.providerId) ? null : idStr(filters.providerId),
    weekday: blank(filters.weekday) ? null : Number(filters.weekday),
    leadTimeBand: blank(filters.leadTimeBand) ? null : filters.leadTimeBand,
    from,
    to,
  };
}

// Echo of the filters for API responses (dates as inclusive YYYY-MM-DD).
export function describeFilters(f) {
  return {
    clinicIds: f.clinicIds,
    serviceId: f.serviceId,
    providerId: f.providerId,
    weekday: f.weekday,
    leadTimeBand: f.leadTimeBand,
    from: toYMD(f.from),
    to: toYMD(new Date(f.to.getTime() - 1)),
  };
}

// [s,e) intervals (ms) minus cut intervals.
function subtractIntervals(intervals, cuts) {
  let out = intervals;
  for (const [cs, ce] of cuts) {
    if (!(ce > cs)) continue;
    const next = [];
    for (const [s, e] of out) {
      if (ce <= s || cs >= e) { next.push([s, e]); continue; }
      if (cs > s) next.push([s, cs]);
      if (ce < e) next.push([ce, e]);
    }
    out = next;
  }
  return out;
}
const sumMinutes = (intervals) => intervals.reduce((acc, [s, e]) => acc + (e - s), 0) / MIN_MS;

// ---------- capacity ----------
// Available minutes from active roster templates (weekday, effectiveFrom/To inclusive days, isActive)
// minus breaks minus roster exceptions. Optional serviceId (rosters able to deliver the service) and weekday.
// withIntervals: include free [startMs,endMs) intervals per segment (used for the dashboard by-hour view).
export async function computeCapacityMinutes({ clinicIds = null, providerId = null, serviceId = null, weekday = null, from, to, withIntervals = false } = {}) {
  const period = normalizePeriod(from, to);
  const q = { isActive: { $ne: false } };
  if (clinicIds) q.clinicId = { $in: clinicIds.map(oid) };
  if (providerId) q.providerId = oid(providerId);
  if (weekday !== null && weekday !== undefined && weekday !== "") q.weekday = Number(weekday);
  let templates = await RosterTemplate.find(q).lean();

  if (serviceId && templates.length) {
    const sid = idStr(serviceId);
    const providers = await Provider.find({ _id: { $in: [...new Set(templates.map((t) => idStr(t.providerId)))] } }, "serviceIds").lean();
    const provServices = new Map(providers.map((p) => [idStr(p._id), (p.serviceIds || []).map(idStr)]));
    templates = templates.filter((t) => (t.serviceIds?.length ? t.serviceIds.map(idStr).includes(sid) : (provServices.get(idStr(t.providerId)) || []).includes(sid)));
  }

  const result = {
    availableMinutes: 0, minutes: 0, slots: 0, rosteredMinutes: 0, breakMinutes: 0, exceptionMinutes: 0,
    byDay: {}, byProvider: {}, byClinic: {}, byWeekday: {}, segments: [],
    from: period.from, to: period.to,
  };
  if (!templates.length) return result;

  const exceptions = await RosterException.find({
    providerId: { $in: [...new Set(templates.map((t) => idStr(t.providerId)))].map(oid) },
    startAt: { $lt: period.to },
    endAt: { $gt: period.from },
  }).lean();
  const exByProvider = new Map();
  for (const ex of exceptions) {
    const k = idStr(ex.providerId);
    if (!exByProvider.has(k)) exByProvider.set(k, []);
    exByProvider.get(k).push(ex);
  }
  const byWeekday = new Map();
  for (const t of templates) {
    if (!byWeekday.has(t.weekday)) byWeekday.set(t.weekday, []);
    byWeekday.get(t.weekday).push({
      ...t,
      _effFrom: t.effectiveFrom ? dayStart(new Date(t.effectiveFrom)).getTime() : -Infinity,
      _effTo: t.effectiveTo ? dayStart(new Date(t.effectiveTo)).getTime() : Infinity,
    });
  }

  const pFrom = period.from.getTime();
  const pTo = period.to.getTime();
  for (let d = dayStart(period.from); d.getTime() < pTo; d = addDays(d, 1)) {
    const list = byWeekday.get(d.getDay());
    if (!list) continue;
    const dayMs = d.getTime();
    const ymd = toYMD(d);
    for (const t of list) {
      if (dayMs < t._effFrom || dayMs > t._effTo) continue;
      const s = Math.max(atTime(d, t.start).getTime(), pFrom);
      const e = Math.min(atTime(d, t.end).getTime(), pTo);
      if (!(e > s)) continue;
      const base = [[s, e]];
      const afterBreaks = subtractIntervals(base, (t.breaks || []).map((b) => [atTime(d, b.start).getTime(), atTime(d, b.end).getTime()]));
      const exCuts = (exByProvider.get(idStr(t.providerId)) || [])
        .filter((ex) => !ex.clinicId || idStr(ex.clinicId) === idStr(t.clinicId))
        .map((ex) => [new Date(ex.startAt).getTime(), new Date(ex.endAt).getTime()]);
      const free = subtractIntervals(afterBreaks, exCuts);
      const rostered = sumMinutes(base);
      const afterBreakMin = sumMinutes(afterBreaks);
      const minutes = sumMinutes(free);
      result.rosteredMinutes += rostered;
      result.breakMinutes += rostered - afterBreakMin;
      result.exceptionMinutes += afterBreakMin - minutes;
      result.availableMinutes += minutes;
      const pid = idStr(t.providerId);
      const cid = idStr(t.clinicId);
      result.byDay[ymd] = (result.byDay[ymd] || 0) + minutes;
      result.byProvider[pid] = (result.byProvider[pid] || 0) + minutes;
      result.byClinic[cid] = (result.byClinic[cid] || 0) + minutes;
      result.byWeekday[t.weekday] = (result.byWeekday[t.weekday] || 0) + minutes;
      const seg = { date: ymd, weekday: t.weekday, providerId: pid, clinicId: cid, minutes };
      if (withIntervals) seg.intervals = free;
      result.segments.push(seg);
    }
  }
  result.minutes = result.availableMinutes;
  result.slots = Math.floor(result.availableMinutes / SLOT_MINUTES);
  return result;
}

// ---------- appointment facts ----------
// Aggregation stages: period/clinic/service/provider match, derived fields, weekday + lead-band match.
//   _weekday 0=Sunday (server time zone), _leadMs = startAt - bookedAt, _leadCalDays = calendar-day difference,
//   _band = lead-time band, _minutes = appointment length.
export function factStages(f) {
  const match = { startAt: { $gte: f.from, $lt: f.to } };
  if (f.clinicIds) match.clinicId = { $in: f.clinicIds.map(oid) };
  if (f.serviceId) match.serviceId = oid(f.serviceId);
  if (f.providerId) match.providerId = oid(f.providerId);
  const booked = { $ifNull: ["$bookedAt", "$createdAt"] };
  const stages = [
    { $match: match },
    {
      $addFields: {
        _weekday: { $subtract: [{ $dayOfWeek: { date: "$startAt", timezone: TZ } }, 1] },
        _leadMs: { $subtract: ["$startAt", booked] },
        _leadCalDays: { $dateDiff: { startDate: booked, endDate: "$startAt", unit: "day", timezone: TZ } },
        _minutes: { $divide: [{ $subtract: ["$endAt", "$startAt"] }, MIN_MS] },
      },
    },
    {
      $addFields: {
        _band: {
          $switch: {
            branches: LEAD_TIME_BANDS.filter((b) => b.maxDays !== Infinity).map((b) => ({ case: { $lte: ["$_leadCalDays", b.maxDays] }, then: b.key })),
            default: "31_plus",
          },
        },
      },
    },
  ];
  const post = {};
  if (f.weekday !== null && f.weekday !== undefined) post._weekday = f.weekday;
  if (f.leadTimeBand) post._band = f.leadTimeBand;
  if (Object.keys(post).length) stages.push({ $match: post });
  return stages;
}

// Status counts/minutes -> rate block shared by kpis, trend, breakdown.
function tally(rows) {
  const t = { appointments: 0, attended: 0, noShow: 0, cancelled: 0, lateCancelled: 0, checkedIn: 0, booked: 0, rescheduled: 0, attendedMinutes: 0, activeMinutes: 0 };
  for (const r of rows) {
    const status = r.status ?? r._id;
    const count = r.count || 0;
    const minutes = r.minutes || 0;
    if (status !== "rescheduled") t.appointments += count;
    if (status === "attended") { t.attended += count; t.attendedMinutes += minutes; }
    if (status === "no_show") t.noShow += count;
    if (status === "cancelled") t.cancelled += count;
    if (status === "late_cancelled") t.lateCancelled += count;
    if (status === "checked_in") t.checkedIn += count;
    if (status === "booked") t.booked += count;
    if (status === "rescheduled") t.rescheduled += count;
    if (ACTIVE_STATUSES.includes(status)) t.activeMinutes += minutes;
  }
  t.attendedMinutes = round(t.attendedMinutes, 2);
  t.activeMinutes = round(t.activeMinutes, 2);
  return t;
}
function rates(t, availableMinutes) {
  return {
    noShowRate: ratio(t.noShow, t.attended + t.noShow),
    cancellationRate: ratio(t.cancelled + t.lateCancelled, t.appointments),
    lateCancellationRate: ratio(t.lateCancelled, t.appointments),
    utilisation: availableMinutes === null ? null : ratio(t.attendedMinutes, round(availableMinutes, 2)),
  };
}
function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// ---------- KPIs ----------
// filters: { clinicIds (array, already scope-checked; null = all), serviceId, providerId, weekday (0-6),
//            leadTimeBand, from, to }. Returns the CONTRACT /analytics/kpis data object.
export async function computeKpis(filters = {}) {
  const f = normalizeFilters(filters);
  const [aggRes, capacity] = await Promise.all([
    Appointment.aggregate([
      ...factStages(f),
      {
        $facet: {
          byStatus: [{ $group: { _id: "$status", count: { $sum: 1 }, minutes: { $sum: "$_minutes" } } }],
          delay: [
            { $match: { seenAt: { $ne: null } } },
            { $group: { _id: null, sum: { $sum: { $divide: [{ $subtract: ["$seenAt", "$startAt"] }, MIN_MS] } }, n: { $sum: 1 } } },
          ],
          leads: [{ $match: { status: { $ne: "rescheduled" } } }, { $group: { _id: null, v: { $push: "$_leadMs" } } }],
          reminders: [
            { $match: { status: { $in: ["attended", "no_show"] } } },
            { $group: { _id: { r: { $eq: ["$reminderCoverage", true] }, s: "$status" }, count: { $sum: 1 } } },
          ],
        },
      },
    ]),
    computeCapacityMinutes(f),
  ]);
  const agg = aggRes[0] || {};
  const t = tally(agg.byStatus || []);
  const available = round(capacity.availableMinutes, 2);
  const r = rates(t, available);
  const delay = agg.delay?.[0];
  const leads = (agg.leads?.[0]?.v || []).filter((v) => typeof v === "number");
  const med = median(leads);
  const unusedMinutes = Math.max(0, round(available - t.activeMinutes, 2));
  const split = { withReminder: { attended: 0, noShow: 0 }, withoutReminder: { attended: 0, noShow: 0 } };
  for (const row of agg.reminders || []) {
    const bucket = row._id.r ? split.withReminder : split.withoutReminder;
    if (row._id.s === "attended") bucket.attended += row.count; else bucket.noShow += row.count;
  }
  const splitBlock = (b) => {
    const x = ratio(b.noShow, b.attended + b.noShow);
    return { ...x, noShowRate: x.value, n: x.denominator };
  };
  return {
    noShowRate: r.noShowRate,
    utilisation: r.utilisation,
    cancellationRate: r.cancellationRate,
    lateCancellationRate: r.lateCancellationRate,
    medianLeadTimeDays: { value: med === null ? null : round(med / DAY_MS, 1), n: leads.length },
    unusedCapacity: { minutes: unusedMinutes, slots: Math.floor(unusedMinutes / SLOT_MINUTES), availableMinutes: available, bookedMinutes: t.activeMinutes },
    averageDelayMinutes: { value: delay?.n ? round(delay.sum / delay.n, 1) : null, n: delay?.n || 0 },
    totals: {
      appointments: t.appointments, attended: t.attended, noShow: t.noShow, cancelled: t.cancelled,
      lateCancelled: t.lateCancelled, checkedIn: t.checkedIn, booked: t.booked, rescheduled: t.rescheduled,
    },
    reminderSplit: { withReminder: splitBlock(split.withReminder), withoutReminder: splitBlock(split.withoutReminder) },
    capacity: {
      availableMinutes: available, // NET: rostered - breaks - exceptions (the utilisation denominator)
      rosteredMinutes: round(capacity.rosteredMinutes, 2), // GROSS: before breaks and exceptions
      grossRosteredMinutes: round(capacity.rosteredMinutes, 2),
      breakMinutes: round(capacity.breakMinutes, 2),
      exceptionMinutes: round(capacity.exceptionMinutes, 2),
      slots: capacity.slots,
    },
    period: { from: toYMD(f.from), to: toYMD(new Date(f.to.getTime() - 1)) },
  };
}

// ---------- trend ----------
function isoWeekLabel(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((t - yearStart) / DAY_MS + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
// Bucket of a local day for a granularity: { period, start (Date) }.
export function periodOf(day, granularity) {
  const d = dayStart(day);
  if (granularity === "month") {
    return { period: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, start: new Date(d.getFullYear(), d.getMonth(), 1) };
  }
  const start = addDays(d, -((d.getDay() + 6) % 7)); // Monday
  return { period: isoWeekLabel(start), start };
}

export async function computeTrend(filters = {}, granularity = "week") {
  const f = normalizeFilters(filters);
  const [rows, capacity] = await Promise.all([
    Appointment.aggregate([
      ...factStages(f),
      {
        $group: {
          _id: { day: { $dateToString: { date: "$startAt", format: "%Y-%m-%d", timezone: TZ } }, status: "$status" },
          count: { $sum: 1 },
          minutes: { $sum: "$_minutes" },
        },
      },
    ]),
    computeCapacityMinutes(f),
  ]);
  const buckets = new Map();
  const lastDay = new Date(f.to.getTime() - 1);
  for (let d = dayStart(f.from); d <= lastDay; d = addDays(d, 1)) {
    const { period, start } = periodOf(d, granularity);
    if (!buckets.has(period)) buckets.set(period, { period, start, from: d, to: d, rows: [], available: 0 });
    buckets.get(period).to = d;
  }
  for (const r of rows) {
    const { period } = periodOf(r._id.day, granularity);
    buckets.get(period)?.rows.push({ status: r._id.status, count: r.count, minutes: r.minutes });
  }
  for (const [ymd, minutes] of Object.entries(capacity.byDay)) {
    const { period } = periodOf(ymd, granularity);
    const b = buckets.get(period);
    if (b) b.available += minutes;
  }
  return [...buckets.values()].map((b) => {
    const t = tally(b.rows);
    const r = rates(t, b.available);
    return {
      period: b.period,
      from: toYMD(b.from),
      to: toYMD(b.to),
      noShowRate: r.noShowRate.value,
      utilisation: r.utilisation.value,
      cancellationRate: r.cancellationRate.value,
      lateCancellationRate: r.lateCancellationRate.value,
      appointments: t.appointments,
      total: t.appointments,
      attended: t.attended,
      noShow: t.noShow,
      availableMinutes: round(b.available, 2),
      attendedMinutes: t.attendedMinutes,
    };
  });
}

// ---------- breakdown ----------
export const BREAKDOWN_DIMENSIONS = Object.freeze(["weekday", "service", "provider", "clinic", "leadTimeBand"]);
const DIM_FIELD = { weekday: "$_weekday", service: "$serviceId", provider: "$providerId", clinic: "$clinicId", leadTimeBand: "$_band" };

// Returns [{ key, label, appointments, total, noShowRate, cancellationRate, lateCancellationRate, utilisation, ... }].
// labelLookup(dimension, keys) -> Map(key -> label) is supplied by the caller for service/provider/clinic names.
export async function computeBreakdown(filters = {}, dimension = "clinic", labelLookup = null) {
  if (!BREAKDOWN_DIMENSIONS.includes(dimension)) throw new Error(`Unknown dimension ${dimension}`);
  const f = normalizeFilters(filters);
  const [rows, capacity] = await Promise.all([
    Appointment.aggregate([
      ...factStages(f),
      { $group: { _id: { k: DIM_FIELD[dimension], status: "$status" }, count: { $sum: 1 }, minutes: { $sum: "$_minutes" } } },
    ]),
    dimension === "leadTimeBand" || dimension === "service" ? null : computeCapacityMinutes(f),
  ]);
  const groups = new Map();
  const ensure = (key) => {
    if (!groups.has(key)) groups.set(key, { rows: [], available: 0 });
    return groups.get(key);
  };
  for (const r of rows) ensure(String(r._id.k)).rows.push({ status: r._id.status, count: r.count, minutes: r.minutes });
  if (capacity) {
    const src = { weekday: capacity.byWeekday, provider: capacity.byProvider, clinic: capacity.byClinic }[dimension];
    for (const [k, minutes] of Object.entries(src)) ensure(String(k)).available += minutes;
  }
  if (dimension === "service") {
    await Promise.all([...groups.keys()].map(async (sid) => {
      const cap = await computeCapacityMinutes({ ...f, serviceId: sid });
      groups.get(sid).available = cap.availableMinutes;
    }));
  }
  let labels = new Map();
  if (dimension === "weekday") labels = new Map(WEEKDAY_LABELS.map((l, i) => [String(i), l]));
  else if (dimension === "leadTimeBand") labels = new Map(LEAD_TIME_BANDS.map((b) => [b.key, b.label]));
  else if (labelLookup) labels = await labelLookup(dimension, [...groups.keys()]);

  const out = [...groups.entries()].map(([key, g]) => {
    const t = tally(g.rows);
    const r = rates(t, dimension === "leadTimeBand" ? null : g.available);
    return {
      key,
      label: labels.get(key) || key,
      appointments: t.appointments,
      total: t.appointments,
      attended: t.attended,
      noShow: t.noShow,
      cancelled: t.cancelled,
      lateCancelled: t.lateCancelled,
      noShowRate: r.noShowRate.value,
      cancellationRate: r.cancellationRate.value,
      lateCancellationRate: r.lateCancellationRate.value,
      utilisation: r.utilisation ? r.utilisation.value : null,
      availableMinutes: dimension === "leadTimeBand" ? null : round(g.available, 2),
      attendedMinutes: t.attendedMinutes,
    };
  });
  if (dimension === "weekday") out.sort((a, b) => ((Number(a.key) + 6) % 7) - ((Number(b.key) + 6) % 7)); // Monday first
  else if (dimension === "leadTimeBand") out.sort((a, b) => LEAD_TIME_BAND_KEYS.indexOf(a.key) - LEAD_TIME_BAND_KEYS.indexOf(b.key));
  else out.sort((a, b) => String(a.label).localeCompare(String(b.label)));
  return out;
}

// ---------- drill-down / export ----------
export const DRILLDOWN_STATUSES = Object.freeze({
  no_show: ["no_show"],
  cancelled: ["cancelled", "late_cancelled"], // cancellation-rate numerator
  late_cancelled: ["late_cancelled"],
  attended: ["attended"],
  all: null,
});

// Page of appointment ids behind a KPI (newest first) + total.
export async function drilldownIds(filters = {}, kpi = "all", { page = 1, limit = 25 } = {}) {
  const f = normalizeFilters(filters);
  const statuses = DRILLDOWN_STATUSES[kpi];
  const stages = [...factStages(f)];
  if (statuses) stages.push({ $match: { status: { $in: statuses } } });
  stages.push({ $sort: { startAt: -1, _id: 1 } });
  stages.push({ $facet: { ids: [{ $skip: (page - 1) * limit }, { $limit: limit }, { $project: { _id: 1 } }], total: [{ $count: "n" }] } });
  const [res] = await Appointment.aggregate(stages);
  return { ids: (res?.ids || []).map((d) => d._id), total: res?.total?.[0]?.n || 0 };
}

// All appointment facts for the CSV export (lean rows with derived fields), oldest first.
export async function exportFacts(filters = {}) {
  const f = normalizeFilters(filters);
  return Appointment.aggregate([
    ...factStages(f),
    { $sort: { startAt: 1, _id: 1 } },
    {
      $project: {
        refCode: 1, clinicId: 1, providerId: 1, serviceId: 1, status: 1, startAt: 1, endAt: 1,
        reminderCoverage: 1, _leadMs: 1, _minutes: 1, _weekday: 1, _band: 1,
      },
    },
  ]);
}

// Trailing no-show rate (same definition) for a set of clinics over [before - days, before).
export async function trailingNoShowRate({ clinicIds = null, before = new Date(), days = DEFAULT_PERIOD_DAYS } = {}) {
  const to = dayStart(before);
  const from = addDays(to, -days);
  const match = { startAt: { $gte: from, $lt: to }, status: { $in: ["attended", "no_show"] } };
  if (clinicIds) match.clinicId = { $in: clinicIds.map(oid) };
  const rows = await Appointment.aggregate([{ $match: match }, { $group: { _id: "$status", count: { $sum: 1 } } }]);
  const noShow = rows.find((r) => r._id === "no_show")?.count || 0;
  const attended = rows.find((r) => r._id === "attended")?.count || 0;
  return ratio(noShow, attended + noShow);
}
