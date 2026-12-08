// Shared test harness (node:test + supertest). Uses the LOCAL replica set on 27018, never Atlas.
// Usage:
//   import { setup, teardown, loginAs, fx } from "./helpers.js";
//   before(() => setup("my_module"));  after(teardown);
//   const agent = await loginAs("reception");  await agent.get("/api/v1/patients").expect(200);
import mongoose from "mongoose";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../src/app.js";
import * as M from "../src/models/index.js";
import { addDays, dayStart } from "../src/utils/time.js";
import { notificationsIdle } from "../src/services/notifications.js";

export const TEST_MONGO_BASE = process.env.TEST_MONGO_BASE || "mongodb://127.0.0.1:27018";
export const PASSWORD = "Passw0rd!";
export let app;
export const fx = {}; // fixtures filled by setup()

// A date `days` ahead at local HH:MM, skipping to the next weekday (Mon-Fri) if needed.
export function futureAt(days, hhmm = "10:00") {
  let d = addDays(dayStart(new Date()), days);
  while (d.getDay() === 0 || d.getDay() === 6) d = addDays(d, 1);
  const [h, m] = hhmm.split(":").map(Number);
  d.setHours(h, m, 0, 0);
  return d;
}

export async function setup(dbSuffix) {
  if (!dbSuffix) throw new Error("setup(dbSuffix) needs a unique name per test file");
  // Optional TEST_DB_TAG namespaces the DB so parallel runs by different agents never drop each other's DB.
  const tag = process.env.TEST_DB_TAG ? `${process.env.TEST_DB_TAG}_` : "";
  await mongoose.connect(`${TEST_MONGO_BASE}/lifecare_test_${tag}${dbSuffix}`, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.db.dropDatabase();
  for (const model of Object.values(M)) {
    if (model && typeof model.syncIndexes === "function") await model.syncIndexes();
  }
  app = createApp();

  const [svcGP, svcPH] = await M.Service.create([
    { code: "SV-GP", name: "GP consultation", durationMin: 15 },
    { code: "SV-PH", name: "Physiotherapy", durationMin: 30 },
  ]);
  const weekdays = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, open: "08:00", close: "17:00" }));
  const [clinicA, clinicB] = await M.Clinic.create([
    { code: "CL-A", name: "Clinic A", openingHours: weekdays, serviceIds: [svcGP._id, svcPH._id] },
    { code: "CL-B", name: "Clinic B", openingHours: weekdays, serviceIds: [svcGP._id] },
  ]);
  const [prov1, prov2] = await M.Provider.create([
    { code: "PR-01", displayName: "Dr Test One", specialty: "General practice", clinicIds: [clinicA._id], serviceIds: [svcGP._id, svcPH._id] },
    { code: "PR-02", displayName: "Dr Test Two", specialty: "General practice", clinicIds: [clinicB._id], serviceIds: [svcGP._id] },
  ]);
  const effectiveFrom = addDays(dayStart(new Date()), -60);
  const rosters = [];
  for (const [p, c] of [[prov1, clinicA], [prov2, clinicB]]) {
    for (const weekday of [1, 2, 3, 4, 5]) {
      rosters.push({ providerId: p._id, clinicId: c._id, weekday, start: "08:00", end: "17:00", breaks: [{ start: "12:00", end: "13:00", label: "Lunch" }], effectiveFrom });
    }
  }
  await M.RosterTemplate.create(rosters);
  await M.Policy.create({ clinicId: null });
  await M.CancellationReason.create([{ code: "PATIENT_REQUEST", label: "Patient request" }, { code: "ILLNESS", label: "Unwell" }]);

  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const users = await M.User.create([
    { name: "Ada Admin", email: "admin@test.lc", role: "Admin", passwordHash },
    { name: "Mia Manager", email: "manager@test.lc", role: "ClinicManager", clinicIds: [clinicA._id], passwordHash },
    { name: "Rae Reception", email: "reception@test.lc", role: "Receptionist", clinicIds: [clinicA._id], passwordHash },
    { name: "Ben Reception", email: "reception.b@test.lc", role: "Receptionist", clinicIds: [clinicB._id], passwordHash },
    { name: "Dr Test One", email: "provider@test.lc", role: "Provider", clinicIds: [clinicA._id], providerId: prov1._id, passwordHash },
  ]);
  await M.Provider.updateOne({ _id: prov1._id }, { userId: users[4]._id });
  const [pt1, pt2] = await M.Patient.create([
    { refCode: "PT-0001", alias: "J. Rivers", simEmail: "pt0001@example.test", homeClinicId: clinicA._id },
    { refCode: "PT-0002", alias: "M. Chen", simEmail: "pt0002@example.test", homeClinicId: clinicB._id },
  ]);

  Object.assign(fx, {
    svcGP, svcPH, clinicA, clinicB, prov1, prov2, pt1, pt2,
    users: { admin: users[0], manager: users[1], reception: users[2], receptionB: users[3], provider: users[4] },
  });
  return fx;
}

const EMAILS = {
  admin: "admin@test.lc",
  manager: "manager@test.lc",
  reception: "reception@test.lc",
  receptionB: "reception.b@test.lc",
  provider: "provider@test.lc",
};

// Returns a supertest agent holding the auth cookie for that role.
export async function loginAs(role) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ email: EMAILS[role], password: PASSWORD });
  if (res.status !== 200) throw new Error(`login as ${role} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}

export async function teardown() {
  // Notifications run in the background after responses: let them finish before the DB goes away.
  await notificationsIdle().catch(() => {});
  await mongoose.connection.db?.dropDatabase().catch(() => {});
  await mongoose.disconnect();
}
