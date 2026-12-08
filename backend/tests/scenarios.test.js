import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, loginAs, fx } from "./helpers.js";
import * as M from "../src/models/index.js";
import { addDays, addMinutes, dayStart, toYMD } from "../src/utils/time.js";

const LABEL = "Estimate - not a verified clinical improvement.";
let from;
let to;

// Past appointments at clinic A: 20 with a reminder (2 no-shows), 20 without (6 no-shows), 4 cancelled.
before(async () => {
  await setup("scenarios");
  const today = dayStart(new Date());
  from = toYMD(addDays(today, -30));
  to = toYMD(addDays(today, -1));
  const docs = [];
  let n = 0;
  for (let i = 0; i < 44; i += 1) {
    let day = addDays(today, -2 - Math.floor(i / 4));
    while (day.getDay() === 0 || day.getDay() === 6) day = addDays(day, -1);
    const startAt = addMinutes(day, 9 * 60 + (i % 4) * 30);
    const withReminder = i < 20;
    let status = "attended";
    if (i >= 40) status = "cancelled";
    else if (withReminder && i < 2) status = "no_show";
    else if (!withReminder && i < 26) status = "no_show";
    n += 1;
    docs.push({
      refCode: `AP-${String(n).padStart(6, "0")}`, clinicId: fx.clinicA._id, providerId: fx.prov1._id, serviceId: fx.svcGP._id,
      patientId: fx.pt1._id, startAt, endAt: addMinutes(startAt, 15), status, bookedAt: addDays(startAt, -5),
      reminderCoverage: withReminder, ...(status === "cancelled" ? { cancelledAt: addDays(startAt, -2), cancelReasonCode: "ILLNESS" } : {}),
    });
  }
  await M.Appointment.insertMany(docs);
  await M.UnmetRequest.create({ clinicId: fx.clinicA._id, serviceId: fx.svcGP._id, requestedDate: addDays(today, -3), reason: "no_slot" });
});
after(teardown);

const body = (assumptions, extra = {}) => ({ clinicId: String(fx.clinicA._id), baselineFrom: from, baselineTo: to, assumptions, ...extra });

test("receptionist and provider cannot use scenarios (403)", async () => {
  const rec = await loginAs("reception");
  assert.equal((await rec.get("/api/v1/scenarios")).status, 403);
  const res = await rec.post("/api/v1/scenarios/preview").send(body({ reminderCoveragePct: 50 }));
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, "FORBIDDEN");
  const prov = await loginAs("provider");
  assert.equal((await prov.post("/api/v1/scenarios/preview").send(body({}))).status, 403);
});

test("higher reminder coverage lowers expected no-shows; result is labelled", async () => {
  const agent = await loginAs("manager");
  const low = await agent.post("/api/v1/scenarios/preview").send(body({ reminderCoveragePct: 0 }));
  const high = await agent.post("/api/v1/scenarios/preview").send(body({ reminderCoveragePct: 90 }));
  assert.equal(low.status, 200, JSON.stringify(low.body));
  assert.equal(high.status, 200);
  assert.equal(high.body.data.label, LABEL);
  assert.deepEqual(low.body.data.baseline, high.body.data.baseline);
  const b = high.body.data.baseline;
  // Measured inputs: with reminder 2/20 = 10%, without 6/20 = 30%; baseline coverage 50%.
  assert.equal(b.noShowRateWithReminder, 0.1);
  assert.equal(b.noShowRateWithoutReminder, 0.3);
  assert.equal(b.reminderCoveragePct, 50);
  assert.equal(b.expectedNoShowRate, 0.2);
  assert.equal(b.demand, 41); // 40 kept or missed + 1 unmet request (cancellations excluded)
  assert.ok(b.availableMinutes > 0);
  assert.equal(low.body.data.results.expectedNoShowRate, 0.3);
  assert.equal(high.body.data.results.expectedNoShowRate, 0.12);
  assert.ok(high.body.data.results.expectedNoShows < low.body.data.results.expectedNoShows);
  assert.ok(high.body.data.results.expectedAttended > low.body.data.results.expectedAttended);
  assert.ok(high.body.data.deltas.expectedNoShowRate.absolute < 0);
  assert.equal(high.body.data.simulationOnly, false);
});

test("appointment length, reserved slots and overbooking change capacity; overbooking is simulation only", async () => {
  const agent = await loginAs("manager");
  const base = await agent.post("/api/v1/scenarios/preview").send(body({}));
  const longer = await agent.post("/api/v1/scenarios/preview").send(body({ appointmentLengthByService: { [String(fx.svcGP._id)]: 30 }, reservedSlotsPct: 20 }));
  assert.equal(longer.status, 200);
  assert.ok(longer.body.data.results.availableSlots < base.body.data.results.availableSlots);
  assert.ok(longer.body.data.results.bookableSlots < longer.body.data.results.availableSlots);
  const over = await agent.post("/api/v1/scenarios/preview").send(body({ overbookingPct: 10 }));
  assert.equal(over.status, 200);
  assert.equal(over.body.data.simulationOnly, true);
  assert.match(JSON.stringify(over.body), /Simulation only/);
  assert.ok(over.body.data.results.bookableSlots > base.body.data.results.bookableSlots);
});

test("input validation and clinic scope", async () => {
  const agent = await loginAs("manager");
  const bad = await agent.post("/api/v1/scenarios/preview").send(body({ reservedSlotsPct: 80, overbookingPct: 50 }));
  assert.equal(bad.status, 400);
  assert.ok(bad.body.error.fields["assumptions.reservedSlotsPct"]);
  const badLen = await agent.post("/api/v1/scenarios/preview").send(body({ appointmentLengthByService: { [String(fx.svcGP._id)]: 12 } }));
  assert.equal(badLen.status, 400);
  const other = await agent.post("/api/v1/scenarios/preview").send(body({}, { clinicId: String(fx.clinicB._id) }));
  assert.equal(other.status, 403);
  const denied = await M.AuditEvent.findOne({ action: "access.denied", clinicId: fx.clinicB._id, actorUserId: fx.users.manager._id });
  assert.ok(denied);
});

test("save, list and read a scenario (audited)", async () => {
  const agent = await loginAs("manager");
  const preview = await agent.post("/api/v1/scenarios/preview").send(body({ reminderCoveragePct: 85, reservedSlotsPct: 5 }));
  const saved = await agent.post("/api/v1/scenarios").send({ ...body({ reminderCoveragePct: 85, reservedSlotsPct: 5 }), name: "Reminder push 85%" });
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  const s = saved.body.data;
  assert.equal(s.name, "Reminder push 85%");
  assert.equal(s.label, LABEL);
  assert.equal(s.clinicId, String(fx.clinicA._id));
  assert.equal(s.clinic.code, "CL-A");
  assert.equal(s.createdBy.name, "Mia Manager");
  assert.deepEqual(s.baseline, preview.body.data.baseline);
  assert.deepEqual(s.results, preview.body.data.results);
  assert.equal(s.assumptions.reminderCoveragePct, 85);
  assert.equal(s.baselineFrom, from);
  assert.equal(s.baselineTo, to);

  const list = await agent.get("/api/v1/scenarios");
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 1);
  assert.equal(list.body.data[0]._id, s._id);
  const one = await agent.get(`/api/v1/scenarios/${s._id}`);
  assert.equal(one.status, 200);
  assert.deepEqual(one.body.data.results, s.results);

  const audit = await M.AuditEvent.findOne({ action: "scenario.create", entityId: s._id });
  assert.ok(audit);
  assert.equal(audit.outcome, "success");

  const missingName = await agent.post("/api/v1/scenarios").send(body({}));
  assert.equal(missingName.status, 400);
  assert.equal((await agent.get("/api/v1/scenarios/000000000000000000000000")).status, 404);

  const admin = await loginAs("admin");
  assert.equal((await admin.get("/api/v1/scenarios")).body.total, 1);
});

test("baseline utilisation equals the analytics KPI for the same scope and period", async () => {
  const agent = await loginAs("manager");
  const kpi = await agent.get("/api/v1/analytics/kpis").query({ clinicId: String(fx.clinicA._id), from, to });
  assert.equal(kpi.status, 200);
  const prev = await agent.post("/api/v1/scenarios/preview").send(body({ reservedSlotsPct: 30 }));
  assert.equal(prev.status, 200);
  assert.equal(prev.body.data.baseline.utilisation, kpi.body.data.utilisation.value);
  assert.equal(prev.body.data.baseline.noShowRate ?? prev.body.data.baseline.expectedNoShowRate, kpi.body.data.noShowRate.value);
  const d = prev.body.data.deltas.utilisation.absolute;
  const modelled = prev.body.data.results.modelledUtilisation - prev.body.data.baseline.modelledUtilisation;
  assert.ok(Math.abs(d - modelled) < 0.0002);
});
