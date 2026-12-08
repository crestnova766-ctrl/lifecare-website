// Capacity scenario engine (owner B6). SIMULATION ONLY: every result is an estimate, not a verified clinical
// improvement, and overbooking is never applied to real bookings.
//
// runScenario({ clinicIds, baselineFrom, baselineTo, assumptions }) -> { baseline, results, deltas, label, ... }
//   clinicIds: array of clinic ids already checked against the caller's scope, or null for all clinics (Admin).
//   baselineFrom / baselineTo: "YYYY-MM-DD" (both inclusive days) or Date (from inclusive, to exclusive).
//   assumptions: { reminderCoveragePct?, appointmentLengthByService?: {serviceId: minutes}, reservedSlotsPct?, overbookingPct? }
//   Any assumption that is left out keeps its baseline value.
//
// Inputs, all measured over the baseline period with the KPI engine's definitions (services/kpi.js):
//   - available minutes per clinic and day = rostered - breaks - exceptions (computeCapacityMinutes).
//   - demand per clinic and day = appointments that were kept or missed (attended, no_show, booked, checked_in;
//     cancellations and reschedules are excluded because the patient withdrew the request) + unmet requests.
//   - no-show rate WITH a sent reminder (rateWith) and WITHOUT one (rateWithout), over attended + no_show
//     appointments (computeKpis().reminderSplit). Baseline coverage = share of those appointments with a reminder.
//   - service mix w_s = share of demand for service s; current length L_s = Service.durationMin.
//
// Model, evaluated for every clinic-day cell and then summed (so Monday peaks and busy months are not averaged away):
//   averageLength          = sum_s w_s * L'_s           (L'_s = assumed length, default L_s)
//   availableSlots         = availableMinutes / averageLength
//   realCapacity           = availableSlots * (1 - reservedSlotsPct/100)        (reserved slots are held back)
//   bookableSlots          = realCapacity * (1 + overbookingPct/100)            (overbooking: SIMULATION ONLY)
//   booked                 = min(demand, bookableSlots)
//   unservedDemand         = max(0, demand - bookableSlots)
//   expectedNoShowRate     = cov * rateWith + (1 - cov) * rateWithout          (cov = assumed coverage 0..1)
//   expectedNoShows        = booked * expectedNoShowRate
//   expectedAttended       = booked - expectedNoShows
//   overflowRisk           = max(0, expectedAttended - realCapacity) when overbookingPct > 0, else 0
//                            (expected arrivals that the real roster cannot see in time)
//   modelledUtilisation    = min(expectedAttended, realCapacity) * averageLength / availableMinutes
//   utilisation            = measured KPI utilisation + (scenario modelledUtilisation - baseline modelledUtilisation)
//                            (anchored so the baseline equals /analytics/kpis for the same scope and period)
// The baseline is the same model evaluated with the baseline assumptions (measured coverage, current lengths,
// no reserved slots, no overbooking), so every delta is caused only by the changed assumptions. The measured KPIs
// for the period are returned next to it (baseline.measured) for traceability.
import mongoose from "mongoose";
import { Appointment, UnmetRequest, Service } from "../models/index.js";
import { computeKpis, computeCapacityMinutes, normalizePeriod, TZ } from "./kpi.js";
import { toYMD } from "../utils/time.js";

export const SCENARIO_LABEL = "Estimate - not a verified clinical improvement.";
export const SIMULATION_LABEL = "Simulation only - overbooking is never applied to real bookings.";
const DEMAND_STATUSES = ["attended", "no_show", "booked", "checked_in"];

const idStr = (v) => (v && v._id ? String(v._id) : String(v));
const oid = (id) => new mongoose.Types.ObjectId(String(id));
const r1 = (v) => Math.round(v * 10) / 10;
const r4 = (v) => Math.round(v * 10000) / 10000;

// Gather everything the model needs for one scope + period.
export async function loadBaselineInputs({ clinicIds = null, baselineFrom, baselineTo }) {
  const period = normalizePeriod(baselineFrom, baselineTo);
  const scope = clinicIds ? clinicIds.map(idStr) : null;
  const clinicMatch = scope ? { clinicId: { $in: scope.map(oid) } } : {};
  const [kpis, capacity, apptRows, unmetRows, services] = await Promise.all([
    computeKpis({ clinicIds: scope, from: period.from, to: period.to }),
    computeCapacityMinutes({ clinicIds: scope, from: period.from, to: period.to }),
    Appointment.aggregate([
      { $match: { ...clinicMatch, startAt: { $gte: period.from, $lt: period.to }, status: { $in: DEMAND_STATUSES } } },
      { $group: { _id: { d: { $dateToString: { format: "%Y-%m-%d", date: "$startAt", timezone: TZ } }, c: "$clinicId", s: "$serviceId" }, n: { $sum: 1 } } },
    ]),
    UnmetRequest.aggregate([
      { $match: { ...clinicMatch, requestedDate: { $gte: period.from, $lt: period.to } } },
      { $group: { _id: { d: { $dateToString: { format: "%Y-%m-%d", date: "$requestedDate", timezone: TZ } }, c: "$clinicId", s: "$serviceId" }, n: { $sum: 1 } } },
    ]),
    Service.find({}, "code name durationMin").lean(),
  ]);

  // Clinic-day cells: available minutes + demand.
  const cells = new Map();
  const cell = (d, c) => {
    const k = `${d}|${c}`;
    if (!cells.has(k)) cells.set(k, { minutes: 0, demand: 0 });
    return cells.get(k);
  };
  for (const seg of capacity.segments || []) cell(seg.date, seg.clinicId).minutes += seg.minutes;
  const serviceDemand = new Map();
  let appointments = 0;
  let unmet = 0;
  for (const row of apptRows) {
    cell(row._id.d, idStr(row._id.c)).demand += row.n;
    serviceDemand.set(idStr(row._id.s), (serviceDemand.get(idStr(row._id.s)) || 0) + row.n);
    appointments += row.n;
  }
  for (const row of unmetRows) {
    cell(row._id.d, idStr(row._id.c)).demand += row.n;
    serviceDemand.set(idStr(row._id.s), (serviceDemand.get(idStr(row._id.s)) || 0) + row.n);
    unmet += row.n;
  }

  // Service mix (share of demand) and current lengths.
  const totalDemand = appointments + unmet;
  const mix = services
    .filter((s) => serviceDemand.get(idStr(s._id)))
    .map((s) => ({ serviceId: idStr(s._id), code: s.code, name: s.name, currentMinutes: s.durationMin, demand: serviceDemand.get(idStr(s._id)), share: serviceDemand.get(idStr(s._id)) / totalDemand }));

  // No-show rates with / without a reminder; missing groups fall back to the overall rate (or 0).
  const split = kpis.reminderSplit || {};
  const nWith = split.withReminder?.n || 0;
  const nWithout = split.withoutReminder?.n || 0;
  const overall = kpis.noShowRate?.value ?? 0;
  const rateWith = nWith ? split.withReminder.noShowRate : overall;
  const rateWithout = nWithout ? split.withoutReminder.noShowRate : overall;
  const coverage = nWith + nWithout ? nWith / (nWith + nWithout) : 0;

  return {
    period: { from: toYMD(period.from), to: toYMD(new Date(period.to.getTime() - 1)) },
    clinicIds: scope,
    cells: [...cells.values()],
    mix,
    rates: { rateWith, rateWithout, coverage, nWith, nWithout },
    measured: {
      noShowRate: kpis.noShowRate?.value ?? null,
      noShowRateWithReminder: nWith ? split.withReminder.noShowRate : null,
      noShowRateWithoutReminder: nWithout ? split.withoutReminder.noShowRate : null,
      appointmentsWithReminder: nWith,
      appointmentsWithoutReminder: nWithout,
      utilisation: kpis.utilisation?.value ?? null,
      availableMinutes: kpis.capacity?.availableMinutes ?? capacity.availableMinutes,
      attended: kpis.totals?.attended ?? 0,
      noShows: kpis.totals?.noShow ?? 0,
      keptOrMissedAppointments: appointments,
      unmetRequests: unmet,
      cancellationRate: kpis.cancellationRate?.value ?? null,
    },
  };
}

// Normalise assumptions against the baseline inputs (missing values -> baseline values).
export function normaliseAssumptions(inputs, assumptions = {}) {
  const lengths = {};
  const given = assumptions.appointmentLengthByService || {};
  const getLen = (k) => (given instanceof Map ? given.get(k) : given[k]);
  for (const s of inputs.mix) {
    const v = getLen(s.serviceId) ?? getLen(s.code);
    lengths[s.serviceId] = Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : s.currentMinutes;
  }
  const num = (v, d) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? d : Number(v));
  return {
    reminderCoveragePct: r1(Math.min(100, Math.max(0, num(assumptions.reminderCoveragePct, inputs.rates.coverage * 100)))),
    appointmentLengthByService: lengths,
    reservedSlotsPct: Math.min(50, Math.max(0, num(assumptions.reservedSlotsPct, 0))),
    overbookingPct: Math.min(20, Math.max(0, num(assumptions.overbookingPct, 0))),
  };
}

// Pure model (see the header for every formula).
export function evaluate(inputs, a) {
  const avgLen = inputs.mix.length
    ? inputs.mix.reduce((s, m) => s + m.share * (a.appointmentLengthByService[m.serviceId] ?? m.currentMinutes), 0)
    : 15;
  const cov = a.reminderCoveragePct / 100;
  const { rateWith, rateWithout } = inputs.rates;
  const noShowRate = cov * rateWith + (1 - cov) * rateWithout;
  const reserved = a.reservedSlotsPct / 100;
  const over = a.overbookingPct / 100;
  const t = { availableMinutes: 0, availableSlots: 0, realCapacity: 0, bookableSlots: 0, demand: 0, booked: 0, unserved: 0, attended: 0, served: 0, overflow: 0 };
  for (const c of inputs.cells) {
    const slots = c.minutes / avgLen;
    const real = slots * (1 - reserved);
    const bookable = real * (1 + over);
    const booked = Math.min(c.demand, bookable);
    const attended = booked * (1 - noShowRate);
    t.availableMinutes += c.minutes;
    t.availableSlots += slots;
    t.realCapacity += real;
    t.bookableSlots += bookable;
    t.demand += c.demand;
    t.booked += booked;
    t.unserved += Math.max(0, c.demand - bookable);
    t.attended += attended;
    t.served += Math.min(attended, real);
    t.overflow += over > 0 ? Math.max(0, attended - real) : 0;
  }
  return {
    availableMinutes: Math.round(t.availableMinutes),
    averageAppointmentMinutes: r1(avgLen),
    availableSlots: r1(t.availableSlots),
    bookableSlots: r1(t.bookableSlots),
    demand: Math.round(t.demand),
    booked: r1(t.booked),
    reminderCoveragePct: a.reminderCoveragePct,
    expectedNoShowRate: r4(noShowRate),
    expectedNoShows: r1(t.booked * noShowRate),
    expectedAttended: r1(t.attended),
    utilisation: t.availableMinutes > 0 ? r4((t.served * avgLen) / t.availableMinutes) : null,
    unservedDemand: r1(t.unserved),
    overflowRisk: r1(t.overflow),
  };
}

export function computeDeltas(baseline, results) {
  const out = {};
  for (const [k, b] of Object.entries(baseline)) {
    const v = results[k];
    if (typeof b !== "number" || typeof v !== "number") continue;
    const abs = v - b;
    out[k] = { absolute: Math.abs(b) < 1 && Math.abs(v) < 1 ? r4(abs) : r1(abs), pct: b !== 0 ? r1((abs / b) * 100) : null };
  }
  return out;
}

export async function runScenario({ clinicIds = null, baselineFrom, baselineTo, assumptions = {} } = {}) {
  const inputs = await loadBaselineInputs({ clinicIds, baselineFrom, baselineTo });
  const baseAssumptions = normaliseAssumptions(inputs, {});
  const scenarioAssumptions = normaliseAssumptions(inputs, assumptions);
  const baselineMetrics = evaluate(inputs, baseAssumptions);
  const resultMetrics = evaluate(inputs, scenarioAssumptions);
  // Utilisation is anchored to the measured KPI (same number as /analytics/kpis for this scope and period):
  // baseline = measured utilisation; scenario = measured + modelled change. The raw model values stay visible.
  const measuredUtil = inputs.measured.utilisation;
  baselineMetrics.modelledUtilisation = baselineMetrics.utilisation;
  resultMetrics.modelledUtilisation = resultMetrics.utilisation;
  if (typeof measuredUtil === "number" && typeof baselineMetrics.utilisation === "number" && typeof resultMetrics.utilisation === "number") {
    const change = resultMetrics.utilisation - baselineMetrics.utilisation;
    baselineMetrics.utilisation = measuredUtil;
    resultMetrics.utilisation = r4(Math.min(1, Math.max(0, measuredUtil + change)));
  }
  const simulationOnly = scenarioAssumptions.overbookingPct > 0;
  const notes = [
    "Estimates only, based on the selected baseline period. They are not a forecast or a verified clinical improvement.",
    "Expected no-show rate = coverage x no-show rate with a reminder + (1 - coverage) x no-show rate without one.",
    "Demand = kept or missed appointments + recorded unmet requests (cancellations excluded).",
    "Baseline utilisation is the measured KPI (attended minutes / available minutes); scenario utilisation = measured value + the modelled change.",
  ];
  if (simulationOnly) notes.push(`${SIMULATION_LABEL} Overflow risk counts expected arrivals above the real roster capacity.`);
  const baseline = {
    ...baselineMetrics,
    period: inputs.period,
    assumptions: baseAssumptions,
    serviceMix: inputs.mix.map((m) => ({ serviceId: m.serviceId, code: m.code, name: m.name, currentMinutes: m.currentMinutes, share: r4(m.share), demand: m.demand })),
    noShowRateWithReminder: r4(inputs.rates.rateWith),
    noShowRateWithoutReminder: r4(inputs.rates.rateWithout),
    measured: inputs.measured,
  };
  const results = { ...resultMetrics, assumptions: scenarioAssumptions, simulationOnly, ...(simulationOnly ? { simulationLabel: SIMULATION_LABEL } : {}) };
  return {
    baseline,
    results,
    deltas: computeDeltas(baselineMetrics, resultMetrics),
    label: SCENARIO_LABEL,
    simulationOnly,
    ...(simulationOnly ? { simulationLabel: SIMULATION_LABEL } : {}),
    assumptions: scenarioAssumptions,
    baselineFrom: inputs.period.from,
    baselineTo: inputs.period.to,
    clinicIds: inputs.clinicIds,
    notes,
  };
}

export default runScenario;
