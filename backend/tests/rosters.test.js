// Rosters, exceptions, providers and conflict flagging tests (owner B2).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, loginAs, fx } from "./helpers.js";
import * as M from "../src/models/index.js";
import { addDays, addMinutes, dayStart, toYMD } from "../src/utils/time.js";

before(() => setup("rosters"));
after(teardown);

function setTime(d, hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const out = new Date(d);
  out.setHours(h, m, 0, 0);
  return out;
}
function nextWeekday(n) {
  let d = dayStart(new Date());
  let k = 0;
  while (k < n) {
    d = addDays(d, 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) k += 1;
  }
  return d;
}
async function book(day, hhmm, providerId = fx.prov1._id, clinicId = fx.clinicA._id) {
  const startAt = setTime(day, hhmm);
  return M.Appointment.create({
    clinicId, providerId, serviceId: fx.svcGP._id, patientId: fx.pt1._id, startAt, endAt: addMinutes(startAt, 15), status: "booked",
  });
}
const id = (v) => String(v._id || v);
const rosterBody = (extra = {}) => ({
  providerId: id(fx.prov1), clinicId: id(fx.clinicA), weekday: 6, start: "09:00", end: "13:00",
  breaks: [{ start: "11:00", end: "11:15", label: "Tea" }], ...extra,
});

test("receptionist cannot create or edit rosters (403 + audit)", async () => {
  const rec = await loginAs("reception");
  const res = await rec.post("/api/v1/rosters").send(rosterBody());
  assert.equal(res.status, 403);
  const r = await M.RosterTemplate.findOne({ providerId: fx.prov1._id, weekday: 1 });
  const patch = await rec.patch(`/api/v1/rosters/${r._id}`).send({ end: "16:00" });
  assert.equal(patch.status, 403);
  const exc = await rec.post("/api/v1/rosters/exceptions").send({ providerId: id(fx.prov1), startAt: toYMD(nextWeekday(8)), endAt: toYMD(nextWeekday(8)) });
  assert.equal(exc.status, 403);
  assert.ok(await M.AuditEvent.exists({ action: "access.denied", actorUserId: fx.users.reception._id }));
  // Read access for front desk stays scoped.
  const list = await rec.get("/api/v1/rosters").query({ clinicId: id(fx.clinicA) });
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 5);
  assert.equal(list.body.data[0].clinic.name, "Clinic A");
  assert.equal((await rec.get("/api/v1/rosters").query({ clinicId: id(fx.clinicB) })).status, 403);
});

test("roster validation: HH:MM, start < end, breaks inside block, effective dates", async () => {
  const mgr = await loginAs("manager");
  const cases = [
    [{ start: "8:00" }, "start"],
    [{ start: "13:00", end: "09:00" }, "end"],
    [{ breaks: [{ start: "08:00", end: "09:30" }] }, "breaks.0.start"],
    [{ breaks: [{ start: "10:00", end: "10:00" }] }, "breaks.0.end"],
    [{ effectiveFrom: "2026-12-10", effectiveTo: "2026-12-01" }, "effectiveTo"],
    [{ start: "09:02" }, "start"],
  ];
  for (const [extra, field] of cases) {
    const res = await mgr.post("/api/v1/rosters").send(rosterBody(extra));
    assert.equal(res.status, 400, JSON.stringify(extra));
    assert.ok(res.body.error.fields[field], `expected field ${field} in ${JSON.stringify(res.body.error.fields)}`);
  }
});

test("manager creates, overlaps 409, other clinic 403, soft delete", async () => {
  const mgr = await loginAs("manager");
  const res = await mgr.post("/api/v1/rosters").send(rosterBody({ effectiveFrom: toYMD(new Date()) }));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.weekday, 6);
  assert.equal(res.body.data.effectiveFromDate, toYMD(new Date()));
  assert.equal(res.body.conflicts.flagged, 0);
  assert.ok(await M.AuditEvent.exists({ action: "roster.create", entityId: res.body.data._id }));

  const dup = await mgr.post("/api/v1/rosters").send(rosterBody({ start: "12:00", end: "14:00", breaks: [] }));
  assert.equal(dup.status, 409);

  const other = await mgr.post("/api/v1/rosters").send(rosterBody({ providerId: id(fx.prov2), clinicId: id(fx.clinicB) }));
  assert.equal(other.status, 403);

  const del = await mgr.delete(`/api/v1/rosters/${res.body.data._id}`);
  assert.equal(del.status, 200);
  assert.equal(del.body.data.isActive, false);
  assert.ok(await M.RosterTemplate.exists({ _id: res.body.data._id, isActive: false }));
  assert.ok(await M.AuditEvent.exists({ action: "roster.delete", entityId: res.body.data._id }));
});

test("scenario 2: shortening a roster flags future appointments and never cancels them", async () => {
  const day = nextWeekday(3);
  const late = await book(day, "14:00");
  const early = await book(day, "09:00");
  const roster = await M.RosterTemplate.findOne({ providerId: fx.prov1._id, weekday: day.getDay() });
  const mgr = await loginAs("manager");
  const res = await mgr.patch(`/api/v1/rosters/${roster._id}`).send({ end: "12:00", breaks: [] });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.ok(res.body.conflicts.appointmentIds.includes(String(late._id)));
  assert.ok(!res.body.conflicts.appointmentIds.includes(String(early._id)));
  assert.equal(res.body.conflicts.flagged, 1);

  const flagged = await M.Appointment.findById(late._id).lean();
  assert.equal(flagged.status, "booked");
  assert.equal(flagged.needsReassignment, true);
  assert.match(flagged.reassignmentReason, /outside Dr Test One's rostered hours/);
  const ev = await M.AppointmentEvent.findOne({ appointmentId: late._id, reason: "flagged_for_reassignment" }).lean();
  assert.ok(ev);
  assert.equal(ev.fromStatus, "booked");
  assert.equal(ev.toStatus, "booked");
  assert.ok(await M.AuditEvent.exists({ action: "appointment.flag_reassignment", entityId: String(late._id) }));
  assert.equal((await M.Appointment.findById(early._id).lean()).needsReassignment, false);
  assert.equal(await M.Appointment.countDocuments(), 2);

  // Editing again does not double-flag; restoring the roster clears the flag.
  const again = await mgr.patch(`/api/v1/rosters/${roster._id}`).send({ end: "12:30" });
  assert.equal(again.body.conflicts.flagged, 0);
  const restore = await mgr.patch(`/api/v1/rosters/${roster._id}`).send({ end: "17:00", breaks: [{ start: "12:00", end: "13:00", label: "Lunch" }] });
  assert.equal(restore.status, 200);
  assert.equal(restore.body.conflicts.cleared, 1);
  assert.equal((await M.Appointment.findById(late._id).lean()).needsReassignment, false);
});

test("provider adds own leave (flags appointments) but gets 403 for another provider", async () => {
  const day = nextWeekday(5);
  const appt = await book(day, "10:00");
  const prov = await loginAs("provider");
  const res = await prov.post("/api/v1/rosters/exceptions").send({
    providerId: id(fx.prov1), type: "leave", startAt: toYMD(day), endAt: toYMD(day), reason: "Conference",
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(new Date(res.body.data.endAt).getTime(), addDays(day, 1).getTime());
  assert.equal(res.body.data.clinicId, null);
  assert.deepEqual(res.body.conflicts.appointmentIds, [String(appt._id)]);
  const flagged = await M.Appointment.findById(appt._id).lean();
  assert.equal(flagged.status, "booked");
  assert.equal(flagged.reassignmentReason, `Dr Test One on leave ${toYMD(day)} (Conference)`);
  assert.ok(await M.AuditEvent.exists({ action: "roster_exception.create", entityId: res.body.data._id }));

  const forbidden = await prov.post("/api/v1/rosters/exceptions").send({ providerId: id(fx.prov2), startAt: toYMD(day), endAt: toYMD(day) });
  assert.equal(forbidden.status, 403);
  const otherRoster = await M.RosterTemplate.findOne({ providerId: fx.prov2._id });
  assert.equal((await prov.patch(`/api/v1/rosters/${otherRoster._id}`).send({ end: "16:00" })).status, 403);
  assert.equal((await prov.get("/api/v1/rosters").query({ providerId: id(fx.prov2) })).status, 403);

  const own = await prov.get("/api/v1/rosters");
  assert.equal(own.status, 200);
  assert.ok(own.body.data.every((r) => r.providerId === id(fx.prov1)));
  const list = await prov.get("/api/v1/rosters/exceptions").query({ from: toYMD(new Date()) });
  assert.equal(list.status, 200);
  assert.ok(list.body.data.some((x) => x._id === res.body.data._id));

  const del = await prov.delete(`/api/v1/rosters/exceptions/${res.body.data._id}`);
  assert.equal(del.status, 200);
  assert.equal(del.body.conflicts.cleared, 1);
  assert.equal((await M.Appointment.findById(appt._id).lean()).needsReassignment, false);
  assert.ok(await M.AuditEvent.exists({ action: "roster_exception.delete", entityId: res.body.data._id }));
});

test("blocked time starting mid-appointment flags it; delete clears it", async () => {
  const day = nextWeekday(6);
  const appt = await book(day, "10:00");
  const mgr = await loginAs("manager");
  const res = await mgr.post("/api/v1/rosters/exceptions").send({
    providerId: id(fx.prov1), clinicId: id(fx.clinicA), type: "blocked",
    startAt: setTime(day, "10:10").toISOString(), endAt: setTime(day, "11:00").toISOString(), reason: "Staff meeting",
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body.conflicts.appointmentIds, [String(appt._id)]);
  assert.match((await M.Appointment.findById(appt._id).lean()).reassignmentReason, /blocked time .*Staff meeting/);
  const del = await mgr.delete(`/api/v1/rosters/exceptions/${res.body.data._id}`);
  assert.equal(del.body.conflicts.cleared, 1);
});

test("PATCH without breaks keeps existing breaks", async () => {
  const roster = await M.RosterTemplate.findOne({ providerId: fx.prov1._id, weekday: 2 });
  const mgr = await loginAs("manager");
  const res = await mgr.patch(`/api/v1/rosters/${roster._id}`).send({ end: "16:30" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.end, "16:30");
  assert.equal(res.body.data.breaks.length, 1);
  assert.equal(res.body.data.breaks[0].label, "Lunch");
  await mgr.patch(`/api/v1/rosters/${roster._id}`).send({ end: "17:00" });
});

test("providers: list scoped by clinic, management create/update with audit", async () => {
  const rec = await loginAs("reception");
  const list = await rec.get("/api/v1/providers");
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.data.map((p) => p.code), ["PR-01"]);
  assert.equal(list.body.data[0].clinics[0].code, "CL-A");
  assert.equal((await rec.get(`/api/v1/providers/${fx.prov2._id}`)).status, 403);
  assert.equal((await rec.post("/api/v1/providers").send({ code: "PR-09", displayName: "Dr Nine", clinicIds: [id(fx.clinicA)] })).status, 403);

  const admin = await loginAs("admin");
  const all = await admin.get("/api/v1/providers").query({ serviceId: id(fx.svcPH), active: "true" });
  assert.deepEqual(all.body.data.map((p) => p.code), ["PR-01"]);

  const mgr = await loginAs("manager");
  assert.equal((await mgr.post("/api/v1/providers").send({ code: "PR-08", displayName: "Dr Eight", clinicIds: [id(fx.clinicB)] })).status, 403);
  const created = await mgr.post("/api/v1/providers").send({ code: "pr-07", displayName: "Dr Seven", clinicIds: [id(fx.clinicA)], serviceIds: [id(fx.svcGP)] });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.data.code, "PR-07");
  assert.ok(await M.AuditEvent.exists({ action: "provider.create", entityId: created.body.data._id }));
  const upd = await mgr.patch(`/api/v1/providers/${created.body.data._id}`).send({ displayName: "Dr Seven Updated", isActive: false });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.data.isActive, false);
  assert.ok(await M.AuditEvent.exists({ action: "provider.update", entityId: created.body.data._id }));
  const dupe = await mgr.post("/api/v1/providers").send({ code: "PR-07", displayName: "Dupe", clinicIds: [id(fx.clinicA)] });
  assert.equal(dupe.status, 409);
});
