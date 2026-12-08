// Slot engine tests (owner B2): validateSlot reasons, free slots, capacity, availability routes.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, loginAs, fx } from "./helpers.js";
import * as M from "../src/models/index.js";
import { validateSlot, getFreeSlots, capacityForDay, hasOverlap, computeEndAt } from "../src/services/slots.js";
import { addDays, addMinutes, dayStart, toYMD } from "../src/utils/time.js";

before(() => setup("slots"));
after(teardown);

function setTime(d, hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const out = new Date(d);
  out.setHours(h, m, 0, 0);
  return out;
}
// n-th Monday-Friday strictly after today (distinct n -> distinct days).
function nextWeekday(n, hhmm = "10:00") {
  let d = dayStart(new Date());
  let k = 0;
  while (k < n) {
    d = addDays(d, 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) k += 1;
  }
  return setTime(d, hhmm);
}
function nextSaturday(hhmm = "10:00") {
  let d = addDays(dayStart(new Date()), 1);
  while (d.getDay() !== 6) d = addDays(d, 1);
  return setTime(d, hhmm);
}
const hm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const base = () => ({ clinicId: fx.clinicA._id, providerId: fx.prov1._id, serviceId: fx.svcGP._id });

async function rejectsWith(promise, reason, re) {
  await assert.rejects(promise, (e) => {
    assert.equal(e.status, 422);
    assert.equal(e.code, "INVALID_SLOT");
    assert.equal(e.reason, reason, `expected reason ${reason}, got ${e.reason}: ${e.message}`);
    if (re) assert.match(e.message, re);
    return true;
  });
}

test("valid slot resolves with endAt = start + service duration", async () => {
  const startAt = nextWeekday(2, "10:00");
  const r = await validateSlot({ ...base(), startAt });
  assert.equal(r.endAt.getTime(), startAt.getTime() + 15 * 60000);
  assert.equal((await computeEndAt(fx.svcPH._id, startAt)).getTime(), startAt.getTime() + 30 * 60000);
});

test("invalid slot: past", async () => {
  await rejectsWith(validateSlot({ ...base(), startAt: setTime(addDays(new Date(), -1), "10:00") }), "past", /past/);
});

test("invalid slot: weekend (clinic closed)", async () => {
  await rejectsWith(validateSlot({ ...base(), startAt: nextSaturday("10:00") }), "closed", /closed on Saturdays/);
});

test("invalid slot: outside clinic opening hours", async () => {
  await rejectsWith(validateSlot({ ...base(), startAt: nextWeekday(2, "17:00") }), "closed", /opening hours/);
});

test("invalid slot: lunch break", async () => {
  await rejectsWith(validateSlot({ ...base(), startAt: nextWeekday(2, "12:00") }), "in_break", /Lunch 12:00-13:00/);
  await rejectsWith(validateSlot({ ...base(), startAt: nextWeekday(2, "11:50") }), "in_break");
});

test("invalid slot: off the 5-minute grid", async () => {
  await rejectsWith(validateSlot({ ...base(), startAt: nextWeekday(2, "10:03") }), "grid", /5-minute/);
});

test("invalid slot: endAt does not match service duration", async () => {
  const startAt = nextWeekday(2, "10:00");
  await rejectsWith(validateSlot({ ...base(), startAt, endAt: addMinutes(startAt, 20) }), "duration", /15 minutes/);
});

test("invalid slot: beyond booking horizon", async () => {
  let d = setTime(addDays(new Date(), 70), "10:00");
  while (d.getDay() === 0 || d.getDay() === 6) d = addDays(d, 1);
  await rejectsWith(validateSlot({ ...base(), startAt: d }), "horizon", /56 days/);
});

test("invalid slot: provider not at clinic / service not offered", async () => {
  const startAt = nextWeekday(2, "10:00");
  await rejectsWith(validateSlot({ ...base(), providerId: fx.prov2._id, startAt }), "provider", /does not work at/);
  await rejectsWith(validateSlot({ clinicId: fx.clinicB._id, providerId: fx.prov2._id, serviceId: fx.svcPH._id, startAt }), "service", /not offered at Clinic B/);
});

test("invalid slot: provider exception (leave)", async () => {
  const day = dayStart(nextWeekday(3));
  await M.RosterException.create({ providerId: fx.prov1._id, type: "leave", startAt: day, endAt: addDays(day, 1), reason: "Annual leave" });
  await rejectsWith(validateSlot({ ...base(), startAt: setTime(day, "10:00") }), "exception", new RegExp(`on leave ${toYMD(day)}`));
  const slots = await getFreeSlots({ clinicId: fx.clinicA._id, serviceId: fx.svcGP._id, date: toYMD(day) });
  assert.equal(slots.length, 0);
});

test("free slots exclude booked times, breaks; cancelled appointments free the time", async () => {
  const day = dayStart(nextWeekday(4));
  const mk = (hhmm, status) => ({
    clinicId: fx.clinicA._id, providerId: fx.prov1._id, serviceId: fx.svcGP._id, patientId: fx.pt1._id,
    startAt: setTime(day, hhmm), endAt: addMinutes(setTime(day, hhmm), 15), status,
  });
  await M.Appointment.create([mk("10:00", "booked"), mk("11:00", "cancelled")]);
  const slots = await getFreeSlots({ clinicId: fx.clinicA._id, serviceId: fx.svcGP._id, date: toYMD(day), providerId: fx.prov1._id });
  const times = slots.map((s) => hm(s.startAt));
  assert.ok(!times.includes("10:00"), "booked time excluded");
  assert.ok(times.includes("10:15"));
  assert.ok(times.includes("11:00"), "cancelled appointment frees the slot");
  assert.ok(!times.includes("12:00") && !times.includes("12:45"), "lunch excluded");
  assert.equal(times[0], "08:00");
  assert.equal(times.at(-1), "16:45");
  assert.equal(slots.length, 8 * 4 - 1);
  assert.ok(slots.every((s) => s.providerName === "Dr Test One"));
  // Every listed slot passes validateSlot.
  for (const s of [slots[0], slots[5], slots.at(-1)]) await validateSlot({ ...base(), startAt: s.startAt, endAt: s.endAt });
  assert.equal(await hasOverlap({ providerId: fx.prov1._id, startAt: setTime(day, "10:05"), endAt: setTime(day, "10:20") }), true);
  assert.equal(await hasOverlap({ providerId: fx.prov1._id, startAt: setTime(day, "10:15"), endAt: setTime(day, "10:30") }), false);
  assert.equal(await hasOverlap({ providerId: fx.prov1._id, startAt: setTime(day, "11:00"), endAt: setTime(day, "11:15") }), false);

  const physio = await getFreeSlots({ clinicId: fx.clinicA._id, serviceId: fx.svcPH._id, date: toYMD(day) });
  assert.equal(physio.length, 8 * 2 - 1); // 30-min steps; 10:00-10:30 blocked by the 10:00 booking

  const cap = await capacityForDay({ clinicId: fx.clinicA._id, date: toYMD(day) });
  assert.equal(cap.length, 1);
  assert.equal(cap[0].providerId, String(fx.prov1._id));
  assert.equal(cap[0].rosteredMinutes, 480);
  assert.equal(cap[0].bookedMinutes, 15);
  assert.equal(cap[0].freeMinutes, 465);
  assert.equal(cap[0].freeSlots, 31);
});

test("blocked time exception removes only that window", async () => {
  const day = dayStart(nextWeekday(5));
  await M.RosterException.create({ providerId: fx.prov1._id, clinicId: fx.clinicA._id, type: "blocked", startAt: setTime(day, "14:00"), endAt: setTime(day, "15:00"), reason: "Training" });
  const times = (await getFreeSlots({ clinicId: fx.clinicA._id, serviceId: fx.svcGP._id, date: toYMD(day) })).map((s) => hm(s.startAt));
  assert.equal(times.length, 32 - 4);
  assert.ok(!times.includes("14:00") && !times.includes("14:45"));
  assert.ok(times.includes("15:00"));
  await rejectsWith(validateSlot({ ...base(), startAt: setTime(day, "14:30") }), "exception", /blocked time/);
  const cap = await capacityForDay({ clinicId: fx.clinicA._id, date: toYMD(day) });
  assert.equal(cap[0].rosteredMinutes, 420);
});

test("routes: GET /availability/slots and /capacity are clinic scoped", async () => {
  const day = toYMD(nextWeekday(4));
  const rec = await loginAs("reception");
  const ok = await rec.get("/api/v1/availability/slots").query({ clinicId: String(fx.clinicA._id), serviceId: String(fx.svcGP._id), date: day });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.length, 31);
  assert.equal(typeof ok.body.data[0].startAt, "string");
  assert.equal(ok.body.meta.message, undefined);

  const sat = await rec.get("/api/v1/availability/slots").query({ clinicId: String(fx.clinicA._id), serviceId: String(fx.svcGP._id), date: toYMD(nextSaturday()) });
  assert.equal(sat.status, 200);
  assert.equal(sat.body.data.length, 0);
  assert.match(sat.body.meta.message, /closed/);

  const leave = await rec.get("/api/v1/availability/slots").query({ clinicId: String(fx.clinicA._id), serviceId: String(fx.svcGP._id), date: toYMD(nextWeekday(3)) });
  assert.match(leave.body.meta.message, /No free slots on this date/);

  const bad = await rec.get("/api/v1/availability/slots").query({ clinicId: String(fx.clinicA._id), date: day });
  assert.equal(bad.status, 400);

  const other = await (await loginAs("receptionB")).get("/api/v1/availability/slots").query({ clinicId: String(fx.clinicA._id), serviceId: String(fx.svcGP._id), date: day });
  assert.equal(other.status, 403);

  const cap = await rec.get("/api/v1/availability/capacity").query({ clinicId: String(fx.clinicA._id), date: day });
  assert.equal(cap.status, 200);
  assert.equal(cap.body.data[0].freeSlots, 31);
  assert.equal(cap.body.meta.slotMinutes, 15);
});
