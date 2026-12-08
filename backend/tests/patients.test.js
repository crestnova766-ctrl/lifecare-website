import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, loginAs, fx } from "./helpers.js";
import { Patient, AuditEvent } from "../src/models/index.js";
import { addDays, dayStart } from "../src/utils/time.js";

before(() => setup("patients"));
after(teardown);

function weekdayAt(hhmm) {
  let d = addDays(dayStart(new Date()), 3);
  while (d.getDay() === 0 || d.getDay() === 6) d = addDays(d, 1);
  const [h, m] = hhmm.split(":").map(Number);
  d.setHours(h, m, 0, 0);
  return d;
}

test("create patient with an auto reference (next PT-####) + audit", async () => {
  const agent = await loginAs("reception");
  const res = await agent.post("/api/v1/patients").send({ alias: "K. Osei", simEmail: "kosei@example.test", preferredChannel: "sms_sim", homeClinicId: String(fx.clinicA._id) });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.refCode, "PT-0003");
  assert.equal(res.body.data.alias, "K. Osei");
  assert.equal(res.body.data.homeClinic.code, "CL-A");
  assert.ok(await AuditEvent.exists({ action: "patient.create", entityId: res.body.data._id }));
});

test("explicit refCode; duplicate -> 409; numbering continues after the highest code", async () => {
  const agent = await loginAs("manager");
  const res = await agent.post("/api/v1/patients").send({ refCode: "PT-0100", alias: "L. Park" });
  assert.equal(res.status, 201);
  const dup = await agent.post("/api/v1/patients").send({ refCode: "PT-0100", alias: "Someone else" });
  assert.equal(dup.status, 409);
  const next = await agent.post("/api/v1/patients").send({ alias: "N. Diaz", simEmail: "" });
  assert.equal(next.status, 201);
  assert.equal(next.body.data.refCode, "PT-0101");
  assert.equal(next.body.data.simEmail, "");
});

test("validation -> 400 with field errors; unknown keys are stripped", async () => {
  const agent = await loginAs("reception");
  const noAlias = await agent.post("/api/v1/patients").send({ simEmail: "x@example.test" });
  assert.equal(noAlias.status, 400);
  assert.ok(noAlias.body.error.fields.alias);
  const badEmail = await agent.post("/api/v1/patients").send({ alias: "A", simEmail: "not-an-email" });
  assert.equal(badEmail.status, 400);
  assert.ok(badEmail.body.error.fields.simEmail);
  const badRef = await agent.post("/api/v1/patients").send({ alias: "A", refCode: "X-1" });
  assert.equal(badRef.status, 400);
  const extra = await agent.post("/api/v1/patients").send({ alias: "S. Extra", diagnosis: "should not be stored" });
  assert.equal(extra.status, 201);
  const stored = await Patient.findById(extra.body.data._id).lean();
  assert.equal(stored.diagnosis, undefined);
});

test("Provider cannot use the patients API (403)", async () => {
  const prov = await loginAs("provider");
  assert.equal((await prov.get("/api/v1/patients")).status, 403);
  assert.equal((await prov.post("/api/v1/patients").send({ alias: "Nope" })).status, 403);
  assert.equal((await prov.get(`/api/v1/patients/${fx.pt1._id}`)).status, 403);
});

test("search by alias or refCode (regex-safe) with paging", async () => {
  const agent = await loginAs("reception");
  const byAlias = await agent.get("/api/v1/patients?q=rivers");
  assert.equal(byAlias.status, 200);
  assert.equal(byAlias.body.total, 1);
  assert.equal(byAlias.body.data[0].refCode, "PT-0001");
  const byRef = await agent.get("/api/v1/patients?q=PT-0002");
  assert.equal(byRef.body.data[0].alias, "M. Chen");
  const weird = await agent.get(`/api/v1/patients?q=${encodeURIComponent("(.*")}`);
  assert.equal(weird.status, 200);
  assert.equal(weird.body.total, 0);
  const page = await agent.get("/api/v1/patients?limit=2&page=1");
  assert.equal(page.body.data.length, 2);
  assert.ok(page.body.total >= 3);
});

test("detail shows appointment history only from the caller's clinics; PATCH updates + audits", async () => {
  const admin = await loginAs("admin");
  await admin.post("/api/v1/appointments").send({
    clinicId: String(fx.clinicA._id), providerId: String(fx.prov1._id), serviceId: String(fx.svcGP._id),
    patientId: String(fx.pt1._id), startAt: weekdayAt("09:00").toISOString(),
  }).expect(201);
  await admin.post("/api/v1/appointments").send({
    clinicId: String(fx.clinicB._id), providerId: String(fx.prov2._id), serviceId: String(fx.svcGP._id),
    patientId: String(fx.pt1._id), startAt: weekdayAt("09:00").toISOString(),
  }).expect(201);

  const a = await (await loginAs("reception")).get(`/api/v1/patients/${fx.pt1._id}`);
  assert.equal(a.status, 200);
  assert.equal(a.body.data.refCode, "PT-0001");
  assert.equal(a.body.data.appointments.length, 1);
  assert.equal(a.body.data.appointments[0].clinic.code, "CL-A");
  const b = await (await loginAs("receptionB")).get(`/api/v1/patients/${fx.pt1._id}`);
  assert.equal(b.body.data.appointments.length, 1);
  assert.equal(b.body.data.appointments[0].clinic.code, "CL-B");
  assert.equal((await admin.get(`/api/v1/patients/${fx.pt1._id}`)).body.data.appointments.length, 2);
  assert.equal((await admin.get("/api/v1/patients/0123456789abcdef01234567")).status, 404);

  const agent = await loginAs("reception");
  const upd = await agent.patch(`/api/v1/patients/${fx.pt2._id}`).send({ alias: "M. Chen-Li", reminderOptIn: false, refCode: "PT-9999", _id: "ignored" });
  assert.equal(upd.status, 200, JSON.stringify(upd.body));
  assert.equal(upd.body.data.alias, "M. Chen-Li");
  assert.equal(upd.body.data.reminderOptIn, false);
  assert.equal(upd.body.data.refCode, "PT-0002", "refCode is not editable");
  assert.ok(await AuditEvent.exists({ action: "patient.update", entityId: String(fx.pt2._id) }));
  const bad = await agent.patch(`/api/v1/patients/${fx.pt2._id}`).send({ alias: "" });
  assert.equal(bad.status, 400);
});
