import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, loginAs, fx } from "./helpers.js";
import { AuditEvent, Policy } from "../src/models/index.js";

let admin, manager, reception, provider;
before(async () => {
  await setup("masterdata");
  [admin, manager, reception, provider] = await Promise.all(["admin", "manager", "reception", "provider"].map(loginAs));
});
after(teardown);

const A = () => String(fx.clinicA._id);
const B = () => String(fx.clinicB._id);
const hours = [1, 2, 3].map((weekday) => ({ weekday, open: "09:00", close: "16:00" }));

// ---------- clinics ----------
test("clinic list is scoped: admin sees all, others only their clinics", async () => {
  const all = await admin.get("/api/v1/clinics");
  assert.equal(all.status, 200);
  assert.equal(all.body.total, 2);
  const mine = await reception.get("/api/v1/clinics");
  assert.deepEqual(mine.body.data.map((c) => c.code), ["CL-A"]);
  assert.equal(mine.body.data[0].services.length, 2);
  assert.equal(mine.body.data[0].openingHours.length, 5);
  const own = await provider.get(`/api/v1/clinics/${A()}`);
  assert.equal(own.status, 200);
  const other = await reception.get(`/api/v1/clinics/${B()}`);
  assert.equal(other.status, 403);
  assert.ok(await AuditEvent.exists({ action: "access.denied", actorEmail: "reception@test.lc", entityType: "Clinic" }));
});

test("admin creates a clinic; validation 400; duplicate code 409", async () => {
  const body = { code: "cl-new", name: "New Clinic", address: "1 Test Road", openingHours: hours, serviceIds: [String(fx.svcGP._id)] };
  const res = await admin.post("/api/v1/clinics").send(body);
  assert.equal(res.status, 201);
  assert.equal(res.body.data.code, "CL-NEW");
  assert.equal(res.body.data.services[0].code, "SV-GP");
  assert.ok(await AuditEvent.exists({ action: "clinic.create", entityId: res.body.data._id }));

  const dup = await admin.post("/api/v1/clinics").send(body);
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, "DUPLICATE");

  const bad = await admin.post("/api/v1/clinics").send({
    code: "CL-BAD",
    name: "Bad",
    openingHours: [{ weekday: 7, open: "09:00", close: "10:00" }, { weekday: 1, open: "17:00", close: "09:00" }, { weekday: 2, open: "9am", close: "10:00" }],
  });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.error.fields["openingHours.0.weekday"]);
  assert.ok(bad.body.error.fields["openingHours.1.close"]);
  assert.ok(bad.body.error.fields["openingHours.2.open"]);

  const twice = await admin.post("/api/v1/clinics").send({ code: "CL-TW", name: "Twice", openingHours: [hours[0], hours[0]] });
  assert.equal(twice.status, 400);

  const mgr = await manager.post("/api/v1/clinics").send({ code: "CL-MGR", name: "Nope" });
  assert.equal(mgr.status, 403);
});

test("clinic manager edits own clinic (limited fields) but not another clinic", async () => {
  const ok = await manager.patch(`/api/v1/clinics/${A()}`).send({ name: "Clinic A Central", openingHours: hours, phone: "+880 1700 111111" });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.name, "Clinic A Central");
  assert.equal(ok.body.data.openingHours.length, 3);
  const audit = await AuditEvent.findOne({ action: "clinic.update", entityId: A() }).lean();
  assert.ok(audit.details.changed.includes("name"));
  assert.equal(String(audit.clinicId), A());

  // Resending the unchanged code is fine; changing it is admin-only.
  assert.equal((await manager.patch(`/api/v1/clinics/${A()}`).send({ code: "CL-A", name: "Clinic A" })).status, 200);
  assert.equal((await manager.patch(`/api/v1/clinics/${A()}`).send({ code: "CL-Z" })).status, 403);

  // Other clinic: 403 even with an invalid body (scope checked first) + audit row.
  const other = await manager.patch(`/api/v1/clinics/${B()}`).send({ name: "Hijack", openingHours: "bad" });
  assert.equal(other.status, 403);
  assert.ok(await AuditEvent.exists({ action: "access.denied", actorEmail: "manager@test.lc", entityId: B() }));

  const recep = await reception.patch(`/api/v1/clinics/${A()}`).send({ name: "Nope" });
  assert.equal(recep.status, 403);

  const bad = await manager.patch(`/api/v1/clinics/${A()}`).send({ openingHours: [{ weekday: 1, open: "18:00", close: "08:00" }] });
  assert.equal(bad.status, 400);

  const adm = await admin.patch(`/api/v1/clinics/${B()}`).send({ isActive: true, address: "2 Test Road" });
  assert.equal(adm.status, 200);
  assert.equal(adm.body.data.address, "2 Test Road");
});

// ---------- services ----------
test("services: list for staff, create/patch for management with duration rules", async () => {
  const list = await provider.get("/api/v1/services").query({ active: "true" });
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 2);
  const atB = await reception.get("/api/v1/services").query({ clinicId: B() });
  assert.deepEqual(atB.body.data.map((s) => s.code), ["SV-GP"]);

  const created = await manager.post("/api/v1/services").send({ code: "sv-dn", name: "Dental check", durationMin: 20, color: "#1565C0" });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.code, "SV-DN");
  assert.ok(await AuditEvent.exists({ action: "service.create", entityId: created.body.data._id }));

  for (const durationMin of [3, 245, 22, "abc"]) {
    const bad = await admin.post("/api/v1/services").send({ code: "SV-X", name: "Bad", durationMin });
    assert.equal(bad.status, 400, `duration ${durationMin}`);
    assert.ok(bad.body.error.fields.durationMin);
  }
  const dup = await admin.post("/api/v1/services").send({ code: "SV-GP", name: "Again", durationMin: 15 });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, "DUPLICATE");

  const rec = await reception.post("/api/v1/services").send({ code: "SV-R", name: "Nope", durationMin: 15 });
  assert.equal(rec.status, 403);

  const upd = await admin.patch(`/api/v1/services/${created.body.data._id}`).send({ durationMin: 25, isActive: false });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.data.durationMin, 25);
  assert.equal(upd.body.data.isActive, false);
  const audit = await AuditEvent.findOne({ action: "service.update", entityId: created.body.data._id }).lean();
  assert.equal(audit.details.before.durationMin, 20);
  assert.equal(audit.details.after.durationMin, 25);
  const badPatch = await admin.patch(`/api/v1/services/${created.body.data._id}`).send({ durationMin: 7 });
  assert.equal(badPatch.status, 400);
  const active = await reception.get("/api/v1/services").query({ active: "true" });
  assert.ok(!active.body.data.some((s) => s.code === "SV-DN"));
});

// ---------- cancellation reasons ----------
test("cancellation reasons: staff read (active first), admin writes", async () => {
  const created = await admin.post("/api/v1/cancellation-reasons").send({ code: "clinic_closed", label: "Clinic closed" });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.code, "CLINIC_CLOSED");
  const dup = await admin.post("/api/v1/cancellation-reasons").send({ code: "ILLNESS", label: "Again" });
  assert.equal(dup.status, 409);
  const bad = await admin.post("/api/v1/cancellation-reasons").send({ code: "", label: "" });
  assert.equal(bad.status, 400);
  const mgr = await manager.post("/api/v1/cancellation-reasons").send({ code: "MGR", label: "Manager reason" });
  assert.equal(mgr.status, 403);

  const off = await admin.patch(`/api/v1/cancellation-reasons/${created.body.data._id}`).send({ isActive: false, label: "Clinic closed (old)" });
  assert.equal(off.status, 200);
  assert.equal(off.body.data.isActive, false);
  const codeChange = await admin.patch(`/api/v1/cancellation-reasons/${created.body.data._id}`).send({ code: "OTHER" });
  assert.equal(codeChange.status, 400);
  assert.ok(await AuditEvent.exists({ action: "cancellation_reason.update", entityId: created.body.data._id }));

  const list = await provider.get("/api/v1/cancellation-reasons");
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 3);
  assert.equal(list.body.data[list.body.data.length - 1].code, "CLINIC_CLOSED"); // inactive last
  assert.ok(list.body.data.slice(0, 2).every((r) => r.isActive));
});

// ---------- policies ----------
test("policies: GET for management (scoped), 403 for receptionist", async () => {
  const res = await admin.get("/api/v1/policies");
  assert.equal(res.status, 200);
  assert.equal(res.body.data.global.lateCancelWindowHours, 24);
  assert.ok(res.body.data.clinics.length >= 2);
  const mgr = await manager.get("/api/v1/policies");
  assert.deepEqual(mgr.body.data.clinics.map((c) => c.clinic.code), ["CL-A"]);
  assert.equal((await reception.get("/api/v1/policies")).status, 403);
});

test("global policy update validates and is audited", async () => {
  const bad = await admin.put("/api/v1/policies/global").send({
    lateCancelWindowHours: 200, reminderOffsetsHours: [24, 24], bookingHorizonDays: 0, noShowGraceMinutes: -1, defaultReminderChannel: "pigeon",
  });
  assert.equal(bad.status, 400);
  for (const f of ["lateCancelWindowHours", "reminderOffsetsHours", "bookingHorizonDays", "noShowGraceMinutes", "defaultReminderChannel"]) {
    assert.ok(bad.body.error.fields[f], `field ${f}`);
  }
  assert.equal((await admin.put("/api/v1/policies/global").send({ reminderOffsetsHours: [72, 48, 24, 12] })).status, 400);
  assert.equal((await admin.put("/api/v1/policies/global").send({ reminderOffsetsHours: [] })).status, 400);
  assert.equal((await manager.put("/api/v1/policies/global").send({ bookingHorizonDays: 30 })).status, 403);

  const ok = await admin.put("/api/v1/policies/global").send({ lateCancelWindowHours: 12, reminderOffsetsHours: [24, 72] });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.lateCancelWindowHours, 12);
  assert.deepEqual(ok.body.data.reminderOffsetsHours, [72, 24]);
  assert.equal(ok.body.data.bookingHorizonDays, 56); // untouched
  const audit = await AuditEvent.findOne({ action: "policy.update", "details.scope": "global" }).lean();
  assert.equal(audit.details.before.lateCancelWindowHours, 24);
  assert.equal(audit.details.after.lateCancelWindowHours, 12);
});

test("clinic override is sparse: global changes still flow through", async () => {
  const put = await manager.put(`/api/v1/policies/clinic/${A()}`).send({ lateCancelWindowHours: 6 });
  assert.equal(put.status, 200);
  assert.deepEqual(put.body.data.overrides, { lateCancelWindowHours: 6 });
  const stored = await Policy.findOne({ clinicId: fx.clinicA._id }).lean();
  assert.equal(stored.bookingHorizonDays, undefined);
  assert.equal(stored.reminderOffsetsHours, undefined);
  assert.ok(await AuditEvent.exists({ action: "policy.update", "details.scope": "clinic", clinicId: fx.clinicA._id }));

  await admin.put("/api/v1/policies/global").send({ bookingHorizonDays: 90 });
  const eff = await reception.get("/api/v1/policies/effective").query({ clinicId: A() });
  assert.equal(eff.status, 200);
  assert.equal(eff.body.data.lateCancelWindowHours, 6);
  assert.equal(eff.body.data.bookingHorizonDays, 90);
  assert.equal(eff.body.data.slotGranularityMin, 5);

  const effB = await admin.get("/api/v1/policies/effective").query({ clinicId: B() });
  assert.equal(effB.body.data.lateCancelWindowHours, 12);

  // Receptionist of A cannot read B's effective policy; manager of A cannot edit B.
  assert.equal((await reception.get("/api/v1/policies/effective").query({ clinicId: B() })).status, 403);
  assert.equal((await manager.put(`/api/v1/policies/clinic/${B()}`).send({ lateCancelWindowHours: "oops" })).status, 403);
  assert.equal((await reception.put(`/api/v1/policies/clinic/${A()}`).send({ lateCancelWindowHours: 1 })).status, 403);
  assert.equal((await manager.put(`/api/v1/policies/clinic/${A()}`).send({ noShowGraceMinutes: 500 })).status, 400);

  // Omitted fields inherit; an empty body removes the override entirely.
  const replaced = await manager.put(`/api/v1/policies/clinic/${A()}`).send({ noShowGraceMinutes: 30, lateCancelWindowHours: null });
  assert.deepEqual(replaced.body.data.overrides, { noShowGraceMinutes: 30 });
  assert.equal(replaced.body.data.effective.lateCancelWindowHours, 12);
  const cleared = await admin.put(`/api/v1/policies/clinic/${A()}`).send({});
  assert.equal(cleared.status, 200);
  assert.deepEqual(cleared.body.data.overrides, {});
  assert.equal(await Policy.countDocuments({ clinicId: fx.clinicA._id }), 0);

  const list = await admin.get("/api/v1/policies");
  const entry = list.body.data.clinics.find((c) => c.clinicId === A());
  assert.equal(entry.effective.bookingHorizonDays, 90);
});

test("blank values never coerce to 0", async () => {
  const before = (await admin.get("/api/v1/policies")).body.data.global;
  const res = await admin.put("/api/v1/policies/global").send({ lateCancelWindowHours: null, noShowGraceMinutes: "" });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.lateCancelWindowHours, before.lateCancelWindowHours);
  assert.equal(res.body.data.noShowGraceMinutes, before.noShowGraceMinutes);
  const clinic = await admin.post("/api/v1/clinics").send({ code: "CL-NULL", name: "Null day", openingHours: [{ weekday: null, open: "09:00", close: "10:00" }] });
  assert.equal(clinic.status, 400);
  assert.ok(clinic.body.error.fields["openingHours.0.weekday"]);
});

test("GET /policies creates the global doc with defaults when missing, without writing on later reads", async () => {
  await Policy.deleteMany({});
  const first = await admin.get("/api/v1/policies");
  assert.equal(first.status, 200);
  assert.equal(first.body.data.global.lateCancelWindowHours, 24);
  assert.deepEqual(first.body.data.global.reminderOffsetsHours, [48, 24]);
  assert.equal(await Policy.countDocuments({ clinicId: null }), 1);
  await new Promise((r) => setTimeout(r, 20));
  const second = await admin.get("/api/v1/policies");
  assert.equal(second.body.data.global.updatedAt, first.body.data.global.updatedAt);
});
