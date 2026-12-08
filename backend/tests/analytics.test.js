// Analytics + operational dashboard tests (owner: B5). Deterministic data with hand-computed KPI values.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as M from "../src/models/index.js";
import { setup, teardown, loginAs, fx, futureAt } from "./helpers.js";
import { addDays, addMinutes, atTime, dayStart, toYMD } from "../src/utils/time.js";
import { computeKpis, computeCapacityMinutes, KPI_DEFINITIONS } from "../src/services/kpi.js";

const API = "/api/v1";
let D; // a past Monday 7-13 days ago (inside the default 90-day period and the test rosters)
let DY; // D as YYYY-MM-DD
let seq = 0;
const now0 = new Date();

function appt({ clinic, provider, service, at, min, status, leadDays = 1, bookedAt, seenAfter, reminder = false, extra = {} }) {
  const startAt = atTime(D, at);
  seq += 1;
  return {
    refCode: `AP-T${String(seq).padStart(4, "0")}`,
    clinicId: clinic._id,
    providerId: provider._id,
    serviceId: service._id,
    patientId: fx.pt1._id,
    startAt,
    endAt: addMinutes(startAt, min),
    status,
    bookedAt: bookedAt || addDays(startAt, -leadDays),
    seenAt: seenAfter !== undefined ? addMinutes(startAt, seenAfter) : undefined,
    reminderCoverage: reminder,
    ...extra,
  };
}

before(async () => {
  await setup("analytics");
  D = addDays(dayStart(new Date()), -7);
  while (D.getDay() !== 1) D = addDays(D, -1);
  DY = toYMD(D);
  const { clinicA, clinicB, prov1, prov2, svcGP, svcPH } = fx;
  const A = { clinic: clinicA, provider: prov1 };
  const B = { clinic: clinicB, provider: prov2 };
  await M.Appointment.create([
    // Clinic A on D
    appt({ ...A, service: svcPH, at: "10:00", min: 30, status: "attended", leadDays: 10, seenAfter: 10, reminder: true }),
    appt({ ...A, service: svcGP, at: "10:30", min: 15, status: "attended", leadDays: 3, seenAfter: 20 }),
    appt({ ...A, service: svcGP, at: "11:00", min: 15, status: "no_show", leadDays: 20 }),
    appt({ ...A, service: svcGP, at: "11:15", min: 15, status: "cancelled", leadDays: 5 }),
    appt({ ...A, service: svcGP, at: "13:00", min: 15, status: "late_cancelled", leadDays: 1 }),
    appt({ ...A, service: svcGP, at: "13:30", min: 15, status: "rescheduled", leadDays: 2 }),
    appt({ ...A, service: svcPH, at: "14:00", min: 30, status: "attended", bookedAt: atTime(D, "08:00"), reminder: true }),
    // Clinic B on D
    appt({ ...B, service: svcGP, at: "09:00", min: 15, status: "attended" }),
    appt({ ...B, service: svcGP, at: "09:15", min: 15, status: "no_show" }),
    appt({ ...B, service: svcGP, at: "09:30", min: 15, status: "no_show" }),
  ]);
  // Leave for provider 1 on D 09:00-10:00 -> clinic A available = 480 - 60 = 420 minutes.
  await M.RosterException.create({ providerId: prov1._id, clinicId: null, type: "leave", startAt: atTime(D, "09:00"), endAt: atTime(D, "10:00"), reason: "Training" });
});
after(teardown);

const qA = () => `clinicId=${fx.clinicA._id}&from=${DY}&to=${DY}`;

test("capacity: rostered - breaks - exceptions", async () => {
  const cap = await computeCapacityMinutes({ clinicIds: [String(fx.clinicA._id)], from: DY, to: DY });
  assert.equal(cap.rosteredMinutes, 540);
  assert.equal(cap.breakMinutes, 60);
  assert.equal(cap.exceptionMinutes, 60);
  assert.equal(cap.availableMinutes, 420);
  assert.equal(cap.slots, 28);
  assert.equal(cap.byDay[DY], 420);
});

test("kpis: exact values and denominators for clinic A", async () => {
  const agent = await loginAs("manager");
  const res = await agent.get(`${API}/analytics/kpis?${qA()}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const k = res.body.data;
  assert.deepEqual(k.noShowRate, { value: 0.25, numerator: 1, denominator: 4 });
  assert.deepEqual(k.utilisation, { value: 0.1786, numerator: 75, denominator: 420 });
  assert.deepEqual(k.cancellationRate, { value: 0.3333, numerator: 2, denominator: 6 });
  assert.deepEqual(k.lateCancellationRate, { value: 0.1667, numerator: 1, denominator: 6 });
  assert.deepEqual(k.medianLeadTimeDays, { value: 4, n: 6 });
  assert.equal(k.unusedCapacity.minutes, 345);
  assert.equal(k.unusedCapacity.slots, 23);
  assert.deepEqual(k.averageDelayMinutes, { value: 15, n: 2 });
  assert.deepEqual(k.totals, { appointments: 6, attended: 3, noShow: 1, cancelled: 1, lateCancelled: 1, checkedIn: 0, booked: 0, rescheduled: 1 });
  assert.equal(k.reminderSplit.withReminder.noShowRate, 0);
  assert.equal(k.reminderSplit.withReminder.n, 2);
  assert.equal(k.reminderSplit.withoutReminder.noShowRate, 0.5);
  assert.equal(k.reminderSplit.withoutReminder.n, 2);
  assert.equal(res.body.filters.from, DY);
  assert.equal(res.body.filters.to, DY);
});

test("kpis: weekday and lead-time filters", async () => {
  const agent = await loginAs("manager");
  const mon = await agent.get(`${API}/analytics/kpis?${qA()}&weekday=1`);
  assert.equal(mon.body.data.totals.appointments, 6);
  const tue = await agent.get(`${API}/analytics/kpis?${qA()}&weekday=2`);
  assert.equal(tue.body.data.totals.appointments, 0);
  assert.equal(tue.body.data.noShowRate.value, null);
  assert.equal(tue.body.data.utilisation.denominator, 0);
  const same = await agent.get(`${API}/analytics/kpis?${qA()}&leadTimeBand=same_day`);
  assert.equal(same.body.data.totals.appointments, 1);
  assert.equal(same.body.data.totals.attended, 1);
  const bad = await agent.get(`${API}/analytics/kpis?weekday=9`);
  assert.equal(bad.status, 400);
  assert.ok(bad.body.error.fields.weekday);
});

test("kpis: computeKpis service call matches the API", async () => {
  const k = await computeKpis({ clinicIds: [String(fx.clinicB._id)], from: DY, to: DY });
  assert.deepEqual(k.noShowRate, { value: 0.6667, numerator: 2, denominator: 3 });
  assert.deepEqual(k.utilisation, { value: 0.0313, numerator: 15, denominator: 480 });
});

test("empty period returns zeros and null rates, not errors", async () => {
  const agent = await loginAs("admin");
  const res = await agent.get(`${API}/analytics/kpis?from=2020-01-01&to=2020-01-31`);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.totals.appointments, 0);
  assert.equal(res.body.data.noShowRate.value, null);
  assert.equal(res.body.data.unusedCapacity.minutes, 0);
});

test("definitions are published", async () => {
  const agent = await loginAs("manager");
  const res = await agent.get(`${API}/analytics/definitions`);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, KPI_DEFINITIONS.length);
  const ns = res.body.data.find((d) => d.key === "noShowRate");
  assert.equal(ns.formula, "no_show / (attended + no_show)");
  for (const d of res.body.data) for (const f of ["key", "label", "numerator", "denominator", "exclusions", "unit"]) assert.ok(d[f], `${d.key}.${f}`);
});

test("compare clinic A vs B with the same definitions (admin)", async () => {
  const agent = await loginAs("admin");
  const res = await agent.get(`${API}/analytics/compare?clinicA=${fx.clinicA._id}&clinicB=${fx.clinicB._id}&from=${DY}&to=${DY}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const { clinicA, clinicB, definitions } = res.body.data;
  assert.equal(clinicA.clinic.code, "CL-A");
  assert.equal(clinicB.clinic.code, "CL-B");
  assert.equal(clinicA.kpis.noShowRate.value, 0.25);
  assert.equal(clinicB.kpis.noShowRate.value, 0.6667);
  assert.equal(clinicA.kpis.utilisation.value, 0.1786);
  assert.equal(clinicB.kpis.utilisation.value, 0.0313);
  assert.equal(definitions.length, KPI_DEFINITIONS.length);
});

test("trend and breakdown", async () => {
  const agent = await loginAs("admin");
  const trend = await agent.get(`${API}/analytics/trend?${qA()}&granularity=week`);
  assert.equal(trend.status, 200);
  assert.equal(trend.body.data.length, 1);
  assert.equal(trend.body.data[0].noShowRate, 0.25);
  assert.equal(trend.body.data[0].utilisation, 0.1786);
  assert.equal(trend.body.data[0].appointments, 6);
  const month = await agent.get(`${API}/analytics/trend?${qA()}&granularity=month`);
  assert.equal(month.body.data[0].period, DY.slice(0, 7));

  const byClinic = await agent.get(`${API}/analytics/breakdown?dimension=clinic&from=${DY}&to=${DY}`);
  assert.equal(byClinic.status, 200);
  const rowA = byClinic.body.data.find((r) => r.key === String(fx.clinicA._id));
  const rowB = byClinic.body.data.find((r) => r.key === String(fx.clinicB._id));
  assert.equal(rowA.label, "Clinic A");
  assert.equal(rowA.noShowRate, 0.25);
  assert.equal(rowA.utilisation, 0.1786);
  assert.equal(rowB.noShowRate, 0.6667);

  const bands = await agent.get(`${API}/analytics/breakdown?dimension=leadTimeBand&${qA()}`);
  const keys = Object.fromEntries(bands.body.data.map((r) => [r.key, r.appointments]));
  assert.deepEqual(keys, { same_day: 1, "1_7": 3, "8_14": 1, "15_30": 1 });

  const bySvc = await agent.get(`${API}/analytics/breakdown?dimension=service&${qA()}`);
  const ph = bySvc.body.data.find((r) => r.key === String(fx.svcPH._id));
  assert.equal(ph.label, "Physiotherapy");
  assert.equal(ph.utilisation, Math.round((60 / 420) * 10000) / 10000);

  const missing = await agent.get(`${API}/analytics/breakdown`);
  assert.equal(missing.status, 400);
});

test("drill-down returns appointment DTOs behind a KPI", async () => {
  const agent = await loginAs("manager");
  const ns = await agent.get(`${API}/analytics/drilldown?kpi=no_show&${qA()}`);
  assert.equal(ns.status, 200);
  assert.equal(ns.body.total, 1);
  assert.equal(ns.body.data[0].status, "no_show");
  assert.equal(ns.body.data[0].clinic.code, "CL-A");
  assert.ok(ns.body.data[0].patient.refCode);
  const cx = await agent.get(`${API}/analytics/drilldown?kpi=cancelled&${qA()}`);
  assert.equal(cx.body.total, 2);
  const all = await agent.get(`${API}/analytics/drilldown?kpi=all&${qA()}&limit=3&page=2`);
  assert.equal(all.body.total, 7);
  assert.equal(all.body.data.length, 3);
});

test("CSV export: content type, header rows and one row per appointment", async () => {
  const agent = await loginAs("manager");
  const res = await agent.get(`${API}/analytics/export.csv?${qA()}`);
  assert.equal(res.status, 200);
  assert.match(res.headers["content-type"], /text\/csv/);
  assert.match(res.headers["content-disposition"], /attachment; filename="lifecare-analytics-/);
  const lines = res.text.trim().split("\n");
  assert.ok(lines.some((l) => l.startsWith("# noShowRate,0.25,1,4")));
  const headerIdx = lines.findIndex((l) => l.startsWith("refCode,date,time,clinic,provider,service,status,leadTimeDays,reminderCoverage"));
  assert.ok(headerIdx > 0);
  assert.equal(lines.length - headerIdx - 1, 7);
});

test("RBAC: receptionist 403 on analytics; manager 403 for another clinic (audited)", async () => {
  const rec = await loginAs("reception");
  const r1 = await rec.get(`${API}/analytics/kpis`);
  assert.equal(r1.status, 403);
  const mgr = await loginAs("manager");
  const r2 = await mgr.get(`${API}/analytics/kpis?clinicId=${fx.clinicB._id}`);
  assert.equal(r2.status, 403);
  const r3 = await mgr.get(`${API}/analytics/compare?clinicA=${fx.clinicA._id}&clinicB=${fx.clinicB._id}`);
  assert.equal(r3.status, 403);
  const audit = await M.AuditEvent.findOne({ action: "access.denied", actorUserId: fx.users.manager._id, clinicId: fx.clinicB._id });
  assert.ok(audit, "denied access to clinic B is audited");
  // Manager default scope = own clinics only (clinic B data never included).
  const own = await mgr.get(`${API}/analytics/kpis?from=${DY}&to=${DY}`);
  assert.equal(own.body.data.totals.appointments, 6);
  const prov = await loginAs("provider");
  assert.equal((await prov.get(`${API}/analytics/definitions`)).status, 403);
});

test("operational dashboard: today's counts, demand, capacity, follow-ups", async () => {
  const { clinicA, prov1, svcGP, pt1 } = fx;
  const now = new Date();
  const today = dayStart(now);
  const mk = (startAt, status, extra = {}) => ({
    clinicId: clinicA._id, providerId: prov1._id, serviceId: svcGP._id, patientId: pt1._id,
    startAt, endAt: addMinutes(startAt, 15), status, bookedAt: addDays(startAt, -2), ...extra,
  });
  const pastToday = new Date(Math.max(today.getTime() + 60000, now.getTime() - 30 * 60000));
  const soon = addMinutes(now, 30);
  const [, upcoming] = await M.Appointment.create([
    mk(pastToday, "booked"),
    mk(soon, "checked_in", { arrivedAt: now }),
    mk(addMinutes(today, 9 * 60), "cancelled"),
    mk(addMinutes(today, 9 * 60 + 15), "late_cancelled"),
    mk(addMinutes(today, 9 * 60 + 30), "attended"),
    mk(futureAt(3, "10:00"), "booked", { needsReassignment: true, reassignmentReason: "Provider on leave" }),
  ]);
  await M.Reminder.create({ appointmentId: upcoming._id, patientId: pt1._id, clinicId: clinicA._id, channel: "sms_sim", offsetHours: 24, scheduledFor: addMinutes(now, -60), status: "failed", failureReason: "Simulated gateway error" });
  await M.UnmetRequest.create([1, 2, 3].map((n) => ({ clinicId: clinicA._id, serviceId: svcGP._id, requestedDate: addDays(today, -n), reason: "no_slot" })));

  const rec = await loginAs("reception");
  const res = await rec.get(`${API}/dashboard/operational?clinicId=${clinicA._id}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  const sameDay = toYMD(soon) === toYMD(now);
  assert.equal(d.date, toYMD(now));
  assert.equal(d.clinic.code, "CL-A");
  assert.equal(d.counts.total, sameDay ? 5 : 4);
  assert.equal(d.counts.booked, 1);
  assert.equal(d.counts.cancelled, 1);
  assert.equal(d.counts.late_cancelled, 1);
  assert.equal(d.counts.attended, 1);
  assert.equal(d.cancellations.length, 2);
  assert.equal(d.expectedDemand.trailingNoShowRate.value, 0.25); // clinic A history: 1 / 4
  assert.equal(d.expectedDemand.expectedNoShows, 0.3); // 1 still booked x 0.25
  assert.equal(d.expectedDemand.historicUnmetPerDay, 0.1);
  const weekday = now.getDay() >= 1 && now.getDay() <= 5;
  assert.equal(d.capacity.rosteredMinutes, weekday ? 480 : 0);
  assert.equal(d.followUps.needsReassignment.length, 1);
  assert.equal(d.followUps.failedReminders.length, 1);
  assert.equal(d.followUps.failedReminders[0].appointment._id, String(upcoming._id));
  if (addMinutes(pastToday, 15) < now) assert.equal(d.followUps.noShowSuggestions.length, 1);
  if (sameDay) assert.ok(d.upcoming.some((a) => a._id === String(upcoming._id)));
  assert.equal(d.followUps.total, d.followUps.needsReassignment.length + d.followUps.noShowSuggestions.length + d.followUps.failedReminders.length);
  assert.ok(Array.isArray(d.byHour));
  if (weekday) assert.equal(d.byHour.find((h) => h.hour === 8).capacitySlots, 4);
});

test("operational dashboard: scope, defaults and empty days", async () => {
  const recB = await loginAs("receptionB");
  assert.equal((await recB.get(`${API}/dashboard/operational?clinicId=${fx.clinicA._id}`)).status, 403);
  const prov = await loginAs("provider");
  assert.equal((await prov.get(`${API}/dashboard/operational?clinicId=${fx.clinicA._id}`)).status, 403);
  const mgr = await loginAs("manager"); // single clinic -> defaults to clinic A
  const def = await mgr.get(`${API}/dashboard/operational`);
  assert.equal(def.status, 200);
  assert.equal(def.body.data.clinic.code, "CL-A");
  const admin = await loginAs("admin");
  const empty = await admin.get(`${API}/dashboard/operational?date=2020-01-04`);
  assert.equal(empty.status, 200);
  assert.equal(empty.body.data.counts.total, 0);
  assert.equal(empty.body.data.capacity.rosteredMinutes, 0);
  assert.deepEqual(empty.body.data.byHour, []);
  assert.equal(empty.body.data.clinic, null);
});

test("performance: KPIs on ~20k appointments stay under 1 s", async (t) => {
  const clinicC = await M.Clinic.create({ code: "CL-PERF", name: "Perf clinic" });
  const statuses = ["attended", "attended", "attended", "no_show", "cancelled", "late_cancelled", "booked"];
  const base = addDays(dayStart(now0), -80);
  const docs = [];
  for (let i = 0; i < 20000; i += 1) {
    const startAt = addMinutes(addDays(base, i % 75), 8 * 60 + (i % 32) * 15);
    docs.push({
      clinicId: clinicC._id, providerId: fx.prov1._id, serviceId: fx.svcGP._id, patientId: fx.pt1._id,
      startAt, endAt: addMinutes(startAt, 15), status: statuses[i % statuses.length],
      bookedAt: addDays(startAt, -(i % 40)), reminderCoverage: i % 2 === 0,
    });
  }
  await M.Appointment.insertMany(docs, { ordered: false });
  const agent = await loginAs("admin");
  await agent.get(`${API}/analytics/kpis?clinicId=${clinicC._id}`); // warm-up (connection pool, plan cache)
  const t0 = Date.now();
  const res = await agent.get(`${API}/analytics/kpis?clinicId=${clinicC._id}`);
  const ms = Date.now() - t0;
  t.diagnostic(`GET /analytics/kpis on ${res.body.data.totals.appointments} appointments: ${ms} ms`);
  assert.equal(res.status, 200);
  assert.ok(res.body.data.totals.appointments > 15000);
  assert.ok(ms < 1000, `kpis took ${ms} ms`);
});
