// LifeCare repeatable seed (owner B6). FICTIONAL DATA ONLY: no real patients, no clinical fields.
//
// Run:   cd backend && npm run seed                      (uses MONGO_URI from backend/.env)
//        SEED_MONGO_URI=mongodb://127.0.0.1:27018/lifecare_seedtest node seed/seed.js   (local test)
//        node seed/seed.js --dry-run                     (generate + print stats, no database)
//
// SAFETY: refuses to run unless the connected database is "lifecare" or starts with "lifecare_".
// It clears ONLY the LifeCare collections (the models in src/models/index.js) and never touches other
// databases on the same cluster (for example the legacy "weHeal" database).
//
// Repeatable: a fixed-seed PRNG (mulberry32) drives every random choice, so the shape of the data is the same
// on every run. Dates are relative to the moment the seed runs ("today" = local day of the server, Asia/Dhaka).
//
// What it builds:
//   3 clinics, 5 services, 9 providers (some at two clinics), weekly roster templates with lunch breaks,
//   leave/blocked exceptions (one upcoming leave conflicts with booked appointments -> flagged for reassignment),
//   global policy + one clinic override, 6 cancellation reasons, 600 fictional patients, 6 demo staff accounts,
//   ~12 months of appointment history + today + the next 3 weeks generated from the rosters (no overlaps, only
//   valid roster times, aligned to service durations), status events, simulated reminders, slot locks for every
//   active appointment from today on, unmet requests for the last 3 months, and a few audit events.
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { env } from "../src/config/env.js";
import { connectDB, disconnectDB } from "../src/db/connect.js";
import * as M from "../src/models/index.js";
import { addDays, addMinutes, dayStart, parseHHMM, ticksBetween, toYMD, MS_MIN } from "../src/utils/time.js";

const DRY_RUN = process.argv.includes("--dry-run");
const DEMO_PASSWORD = "LifeCare@2026";
const BATCH = 2000;
const RNG_SEED = 20261120;
const HISTORY_DAYS = 365;
const FUTURE_DAYS = 21;
const MS_HOUR = 60 * MS_MIN;
const MS_DAY = 24 * MS_HOUR;

// ---------------------------------------------------------------------------------------------------------
// Deterministic random numbers
// ---------------------------------------------------------------------------------------------------------
function mulberry32(a) {
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(RNG_SEED);
const rand = (min, max) => min + rng() * (max - min);
const randInt = (min, max) => Math.floor(rand(min, max + 1));
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const chance = (p) => rng() < p;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function weightedPick(items, weightOf) {
  const total = items.reduce((s, it) => s + weightOf(it), 0);
  let r = rng() * total;
  for (const it of items) { r -= weightOf(it); if (r <= 0) return it; }
  return items[items.length - 1];
}
const oid = () => new mongoose.Types.ObjectId();
const pad = (n, w = 2) => String(n).padStart(w, "0");

// ---------------------------------------------------------------------------------------------------------
// Reference data (all names fictional)
// ---------------------------------------------------------------------------------------------------------
const SERVICES = [
  { code: "SV-GP", name: "GP consultation", durationMin: 15, color: "#2E7D32", weight: 5 },
  { code: "SV-PH", name: "Physiotherapy", durationMin: 30, color: "#00897B", weight: 3 },
  { code: "SV-VX", name: "Vaccination", durationMin: 10, color: "#7CB342", weight: 3 },
  { code: "SV-CC", name: "Chronic care review", durationMin: 30, color: "#0277BD", weight: 2.5 },
  { code: "SV-MH", name: "Mental health check-in", durationMin: 45, color: "#5C6BC0", weight: 1 },
];

// coverage = share of eligible appointments that got a (simulated) reminder in the current month; older months
// trend lower, so the no-show rate improves over the year as coverage grows.
const CLINICS = [
  { code: "CL-HV", name: "Hillview Clinic", address: "12 Hillview Road, Northside (fictional)", phone: "+880-1000-900001",
    days: [1, 2, 3, 4, 5, 6], open: "09:00", close: "17:00", services: ["SV-GP", "SV-PH", "SV-VX", "SV-CC", "SV-MH"],
    coverage: 0.8, demand: 1.0, delayMax: 20 },
  { code: "CL-NG", name: "Northgate Clinic", address: "4 Northgate Avenue, Central (fictional)", phone: "+880-1000-900002",
    days: [1, 2, 3, 4, 5], open: "08:00", close: "17:00", services: ["SV-GP", "SV-PH", "SV-CC", "SV-MH"],
    coverage: 0.66, demand: 1.05, delayMax: 22 },
  { code: "CL-RS", name: "Riverside Clinic", address: "88 Riverside Lane, Southbank (fictional)", phone: "+880-1000-900003",
    days: [1, 2, 3, 4, 5], open: "08:30", close: "18:00", services: ["SV-GP", "SV-PH", "SV-VX", "SV-CC"],
    coverage: 0.52, demand: 0.92, delayMax: 32 },
];

const PROVIDERS = [
  { code: "PR-01", displayName: "Dr Amelia Hart", specialty: "General practice", clinics: ["CL-HV", "CL-NG"], services: ["SV-GP", "SV-CC"] },
  { code: "PR-02", displayName: "Dr Ravi Menon", specialty: "General practice", clinics: ["CL-NG", "CL-RS"], services: ["SV-GP", "SV-CC"] },
  { code: "PR-03", displayName: "Liam Okafor", specialty: "Physiotherapy", clinics: ["CL-RS", "CL-HV"], services: ["SV-PH"] },
  { code: "PR-04", displayName: "Priya Das", specialty: "Nursing (vaccinations)", clinics: ["CL-HV"], services: ["SV-VX", "SV-GP"] },
  { code: "PR-05", displayName: "Dr Sofia Alvarez", specialty: "Chronic care", clinics: ["CL-HV"], services: ["SV-CC", "SV-GP"] },
  { code: "PR-06", displayName: "Grace Mwangi", specialty: "Mental health practitioner", clinics: ["CL-NG", "CL-HV"], services: ["SV-MH"] },
  { code: "PR-07", displayName: "Dr Henrik Larsen", specialty: "General practice", clinics: ["CL-RS"], services: ["SV-GP", "SV-VX"] },
  { code: "PR-08", displayName: "Mei Tanaka", specialty: "Physiotherapy", clinics: ["CL-NG"], services: ["SV-PH"] },
  { code: "PR-09", displayName: "Omar Siddiqui", specialty: "Nurse practitioner", clinics: ["CL-RS"], services: ["SV-VX", "SV-CC", "SV-GP"] },
];

// Weekly roster templates: one clinic per provider per weekday, always inside the clinic's opening hours.
const L = (start, end) => [{ start, end, label: "Lunch" }];
const ROSTERS = [
  { p: "PR-01", c: "CL-HV", days: [1, 3], start: "09:00", end: "17:00", breaks: L("12:30", "13:15") },
  { p: "PR-01", c: "CL-NG", days: [4], start: "08:00", end: "13:00", breaks: [] },
  { p: "PR-02", c: "CL-NG", days: [1, 2], start: "08:00", end: "16:00", breaks: L("12:00", "12:45") },
  { p: "PR-02", c: "CL-RS", days: [4], start: "08:30", end: "13:30", breaks: [] },
  { p: "PR-03", c: "CL-RS", days: [2, 3], start: "09:00", end: "17:00", breaks: L("13:00", "13:45") },
  { p: "PR-03", c: "CL-HV", days: [5], start: "09:00", end: "13:00", breaks: [] },
  { p: "PR-04", c: "CL-HV", days: [2, 4, 6], start: "09:00", end: "13:00", breaks: [] },
  { p: "PR-05", c: "CL-HV", days: [1, 4], start: "13:00", end: "17:00", breaks: [] },
  { p: "PR-05", c: "CL-HV", days: [5], start: "09:00", end: "17:00", breaks: L("12:30", "13:15") },
  { p: "PR-06", c: "CL-NG", days: [3], start: "09:00", end: "16:00", breaks: L("12:30", "13:00") },
  { p: "PR-06", c: "CL-NG", days: [5], start: "09:00", end: "13:00", breaks: [] },
  { p: "PR-06", c: "CL-HV", days: [6], start: "09:00", end: "13:00", breaks: [] },
  { p: "PR-07", c: "CL-RS", days: [1, 5], start: "08:30", end: "16:30", breaks: L("12:30", "13:15") },
  { p: "PR-07", c: "CL-RS", days: [3], start: "08:30", end: "12:30", breaks: [] },
  { p: "PR-08", c: "CL-NG", days: [1, 2, 5], start: "08:00", end: "14:00", breaks: L("11:30", "12:00") },
  { p: "PR-09", c: "CL-RS", days: [1, 4], start: "10:00", end: "18:00", breaks: L("13:30", "14:15") },
  { p: "PR-09", c: "CL-RS", days: [3], start: "13:00", end: "18:00", breaks: [] },
];

const CANCELLATION_REASONS = [
  { code: "PATIENT_REQUEST", label: "Patient request" },
  { code: "ILLNESS", label: "Patient unwell" },
  { code: "TRANSPORT", label: "Transport problem" },
  { code: "WORK_FAMILY", label: "Work or family commitment" },
  { code: "CLINIC_CHANGE", label: "Clinic-initiated change" },
  { code: "OTHER", label: "Other" },
];
const CANCEL_WEIGHTS = { PATIENT_REQUEST: 4, ILLNESS: 3, TRANSPORT: 1.5, WORK_FAMILY: 2, CLINIC_CHANGE: 0.7, OTHER: 0.8 };

const GLOBAL_POLICY = { lateCancelWindowHours: 24, reminderOffsetsHours: [48, 24], bookingHorizonDays: 56, noShowGraceMinutes: 15, slotGranularityMin: 5, defaultReminderChannel: "email_sim" };
// Riverside override (sparse: only the overridden fields, as the policies API stores them).
const RS_OVERRIDE = { lateCancelWindowHours: 48, reminderOffsetsHours: [72, 24], defaultReminderChannel: "sms_sim" };

const SURNAMES = ["Rivers", "Chen", "Kowalski", "Patel", "Moreau", "Okoro", "Nguyen", "Silva", "Brennan", "Haddad",
  "Larsen", "Mensah", "Rahman", "Hossain", "Islam", "Akter", "Ahmed", "Chowdhury", "Sarkar", "Roy", "Begum", "Karim",
  "Uddin", "Hassan", "Khan", "Sultana", "Mitra", "Bose", "Sen", "Dutta", "Ferreira", "Novak", "Ivanova", "Tanaka",
  "Kim", "Park", "Lopez", "Garcia", "Murphy", "Walsh", "Fischer", "Weber", "Rossi", "Costa", "Haugen", "Lindqvist",
  "Abebe", "Otieno", "Adeyemi", "Mahmud", "Kabir", "Jahan", "Alam", "Talukder", "Quinn", "Ortega", "Varga", "Dubois",
  "Svensson", "Moreno"];
const INITIALS = "ABCDEFGHIJKLMNOPRSTVWY";

// Demand shape: winter months busier, Mondays peak.
const MONTH_FACTOR = [1.2, 1.12, 1.0, 0.95, 0.9, 0.85, 0.85, 0.9, 0.95, 1.0, 1.05, 1.15]; // Jan..Dec
const WEEKDAY_FACTOR = [0, 1.15, 1.0, 0.97, 0.95, 0.9, 0.88]; // Sun..Sat
const BASE_FILL = 0.74;

// Booking lead time distribution (days): same day .. 45 days.
const LEAD_BUCKETS = [[0, 0, 0.1], [1, 7, 0.35], [8, 14, 0.2], [15, 30, 0.25], [31, 45, 0.1]];
function sampleLeadDays() {
  const b = weightedPick(LEAD_BUCKETS, (x) => x[2]);
  return randInt(b[0], b[1]);
}
function sampleLeadAtLeast(minDays) {
  for (let i = 0; i < 60; i += 1) { const d = sampleLeadDays(); if (d >= minDays) return d; }
  return minDays;
}
function probLeadAtLeast(d) {
  let p = 0;
  for (const [lo, hi, w] of LEAD_BUCKETS) {
    const n = hi - lo + 1;
    const k = Math.max(0, Math.min(n, hi - Math.max(lo, d) + 1));
    p += (w * k) / n;
  }
  return p;
}
// No-show multiplier by lead time band (long lead times -> more no-shows).
function leadFactor(days) {
  if (days <= 0) return 0.5;
  if (days <= 7) return 0.85;
  if (days <= 14) return 1.0;
  if (days <= 30) return 1.3;
  return 1.6;
}

// ---------------------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------------------
// Subtract [s,e) minute ranges from a list of [s,e) ranges.
function subtractRanges(ranges, cuts) {
  let out = ranges.slice();
  for (const [cs, ce] of cuts) {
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
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function reminderMessage(serviceName, clinicName, startAt) {
  const d = new Date(startAt);
  const when = `${WD[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()} at ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `Reminder: your ${serviceName} appointment at ${clinicName} on ${when}. Reply to reschedule.`;
}
function monthsBetween(a, b) {
  return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
}
const maxDate = (...ds) => new Date(Math.max(...ds.map((d) => new Date(d).getTime())));
const minDate = (...ds) => new Date(Math.min(...ds.map((d) => new Date(d).getTime())));
const randDateBetween = (a, b) => new Date(new Date(a).getTime() + rng() * (new Date(b).getTime() - new Date(a).getTime()));

// ---------------------------------------------------------------------------------------------------------
// Build everything in memory
// ---------------------------------------------------------------------------------------------------------
function build(now, passwordHash) {
  const today = dayStart(now);
  const historyStart = addDays(today, -HISTORY_DAYS);
  const rosterFrom = new Date(today.getFullYear(), today.getMonth() - 13, 1);
  const masterCreatedAt = addDays(rosterFrom, -3);

  // --- services, clinics, providers
  const services = SERVICES.map((s) => ({ _id: oid(), code: s.code, name: s.name, durationMin: s.durationMin, color: s.color, isActive: true, createdAt: masterCreatedAt, updatedAt: masterCreatedAt }));
  const svc = Object.fromEntries(services.map((s, i) => [s.code, { ...s, weight: SERVICES[i].weight }]));
  const clinics = CLINICS.map((c) => ({
    _id: oid(), code: c.code, name: c.name, address: c.address, phone: c.phone,
    openingHours: c.days.map((weekday) => ({ weekday, open: c.open, close: c.close })),
    serviceIds: c.services.map((code) => svc[code]._id), isActive: true, createdAt: masterCreatedAt, updatedAt: masterCreatedAt,
  }));
  const clinic = Object.fromEntries(clinics.map((c, i) => [c.code, { ...c, meta: CLINICS[i] }]));
  const providers = PROVIDERS.map((p) => ({
    _id: oid(), code: p.code, displayName: p.displayName, specialty: p.specialty,
    clinicIds: p.clinics.map((c) => clinic[c]._id), serviceIds: p.services.map((s) => svc[s]._id),
    isActive: true, createdAt: masterCreatedAt, updatedAt: masterCreatedAt,
  }));
  const provider = Object.fromEntries(providers.map((p, i) => [p.code, { ...p, meta: PROVIDERS[i] }]));

  // --- users (demo accounts)
  const HV = clinic["CL-HV"]._id; const NG = clinic["CL-NG"]._id; const RS = clinic["CL-RS"]._id;
  const demoProvider = provider["PR-05"]; // Dr Sofia Alvarez, Hillview
  const u = (email, name, role, clinicIds, jobTitle, extra = {}) => ({ _id: oid(), email, name, role, clinicIds, jobTitle, passwordHash, isActive: true, mustChangePassword: false, failedLoginCount: 0, phone: "+880-1000-8" + pad(Math.floor(rng() * 99999), 5), createdAt: masterCreatedAt, updatedAt: masterCreatedAt, ...extra });
  const users = [
    u("admin@lifecare.test", "Aisha Rahman", "Admin", [], "System administrator"),
    u("manager@lifecare.test", "Daniel Brooks", "ClinicManager", [HV, NG], "Clinic manager"),
    u("reception@lifecare.test", "Nadia Karim", "Receptionist", [HV], "Receptionist"),
    u("reception.ng@lifecare.test", "Tom Ellis", "Receptionist", [NG], "Receptionist"),
    u("provider@lifecare.test", demoProvider.displayName, "Provider", demoProvider.clinicIds, demoProvider.specialty, { providerId: demoProvider._id }),
    u("manager.rs@lifecare.test", "Leila Haddad", "ClinicManager", [RS], "Clinic manager"),
  ];
  const user = Object.fromEntries(users.map((x) => [x.email, x]));
  providers.find((p) => p.code === "PR-05").userId = user["provider@lifecare.test"]._id;
  const frontDeskFor = { [String(HV)]: user["reception@lifecare.test"], [String(NG)]: user["reception.ng@lifecare.test"], [String(RS)]: user["manager.rs@lifecare.test"] };
  const managerFor = { [String(HV)]: user["manager@lifecare.test"], [String(NG)]: user["manager@lifecare.test"], [String(RS)]: user["manager.rs@lifecare.test"] };

  // --- policies, reasons
  const policies = [{ _id: oid(), clinicId: null, ...GLOBAL_POLICY, updatedBy: user["admin@lifecare.test"]._id, createdAt: masterCreatedAt, updatedAt: masterCreatedAt }];
  const policyOverride = { _id: oid(), clinicId: RS, ...RS_OVERRIDE, updatedBy: user["manager.rs@lifecare.test"]._id, createdAt: addDays(today, -120), updatedAt: addDays(today, -120) };
  const policyFor = (clinicId) => (String(clinicId) === String(RS) ? { ...GLOBAL_POLICY, ...RS_OVERRIDE } : GLOBAL_POLICY);
  const cancellationReasons = CANCELLATION_REASONS.map((r) => ({ _id: oid(), ...r, isActive: true, createdAt: masterCreatedAt, updatedAt: masterCreatedAt }));

  // --- rosters
  const rosterTemplates = [];
  for (const r of ROSTERS) {
    const p = provider[r.p]; const c = clinic[r.c];
    const svcIds = p.meta.services.filter((s) => c.meta.services.includes(s)).map((s) => svc[s]._id);
    for (const weekday of r.days) {
      rosterTemplates.push({
        _id: oid(), providerId: p._id, clinicId: c._id, weekday, start: r.start, end: r.end, breaks: r.breaks,
        serviceIds: svcIds, slotCapacity: 1, effectiveFrom: rosterFrom, effectiveTo: null, isActive: true,
        updatedBy: managerFor[String(c._id)]._id, createdAt: rosterFrom, updatedAt: rosterFrom,
        _svcCodes: p.meta.services.filter((s) => c.meta.services.includes(s)), _p: p, _c: c,
      });
    }
  }
  const rostersByWeekday = Array.from({ length: 7 }, (_, wd) => rosterTemplates.filter((t) => t.weekday === wd));

  // --- roster exceptions (leave / blocked)
  const rosterExceptions = [];
  const nextWorkday = (provCode, fromDay, minDays) => {
    const p = provider[provCode];
    for (let i = minDays; i < minDays + 21; i += 1) {
      const d = addDays(fromDay, i);
      if (rosterTemplates.some((t) => t.providerId === p._id && t.weekday === d.getDay())) return d;
    }
    return addDays(fromDay, minDays);
  };
  const addException = (provCode, startAt, endAt, type, reason, createdAt, clinicId = null) => {
    const ex = { _id: oid(), providerId: provider[provCode]._id, clinicId, type, startAt, endAt, reason, createdBy: managerFor[String(provider[provCode].clinicIds[0])]._id, createdAt, updatedAt: createdAt };
    rosterExceptions.push(ex);
    return ex;
  };
  // History
  { const s = nextWorkday("PR-02", addDays(today, -125), 0); addException("PR-02", dayStart(s), addDays(dayStart(s), 5), "leave", "Annual leave", addDays(s, -30)); }
  { const s = nextWorkday("PR-05", addDays(today, -210), 0); addException("PR-05", dayStart(s), addDays(dayStart(s), 2), "leave", "Conference attendance", addDays(s, -40)); }
  { const s = nextWorkday("PR-07", addDays(today, -270), 0); addException("PR-07", dayStart(s), addDays(dayStart(s), 7), "leave", "Annual leave", addDays(s, -45)); }
  { const s = nextWorkday("PR-03", addDays(today, -60), 0); const blk = addMinutes(dayStart(s), parseHHMM("13:00")); addException("PR-03", blk, addMinutes(blk, 240), "blocked", "Team training", addDays(s, -14)); }
  { const s = nextWorkday("PR-09", addDays(today, -32), 0); addException("PR-09", dayStart(s), addDays(dayStart(s), 3), "leave", "Personal leave", addDays(s, -10)); }
  { const s = nextWorkday("PR-04", addDays(today, -10), 0); addException("PR-04", dayStart(s), addDays(dayStart(s), 1), "leave", "Sick leave", addDays(s, -1)); }
  // Future, known before bookings were made (no conflict: nothing gets booked on it)
  { const s = nextWorkday("PR-08", today, 15); addException("PR-08", dayStart(s), addDays(dayStart(s), 1), "leave", "Annual leave", addDays(today, -40)); }
  // Future, entered AFTER bookings were made -> conflicts; booked appointments are flagged for reassignment.
  const conflictDay = nextWorkday("PR-01", today, 3);
  const conflictCreatedAt = new Date(now.getTime() - 2 * MS_HOUR);
  const conflictEx = addException("PR-01", dayStart(conflictDay), addDays(dayStart(conflictDay), 1), "leave", "Annual leave (late notice)", conflictCreatedAt);
  conflictEx.createdBy = user["manager@lifecare.test"]._id;
  const blockingExceptions = rosterExceptions.filter((e) => e !== conflictEx);

  // --- patients
  const patients = [];
  const homeWeights = [[HV, 0.4], [NG, 0.3], [RS, 0.3]];
  for (let i = 1; i <= 600; i += 1) {
    const n = pad(i, 4);
    const home = weightedPick(homeWeights, (x) => x[1])[0];
    const createdAt = randDateBetween(addDays(rosterFrom, -60), addDays(today, -5));
    patients.push({
      _id: oid(), refCode: `PT-${n}`, alias: `${pick(INITIALS)}. ${pick(SURNAMES)}`,
      simEmail: `pt${n}@example.test`, simPhone: `+880-1000-${pad(i, 6)}`,
      preferredChannel: chance(0.55) ? "email_sim" : "sms_sim", reminderOptIn: chance(0.85),
      homeClinicId: home, isActive: true, createdBy: frontDeskFor[String(home)]._id, createdAt, updatedAt: createdAt,
    });
  }
  const patientsByClinic = new Map(clinics.map((c) => [String(c._id), patients.filter((p) => String(p.homeClinicId) === String(c._id))]));
  const patientDays = new Map(); // patientId -> Set(ymd) to avoid two visits the same day
  const choosePatient = (clinicId, ymd) => {
    const pool = patientsByClinic.get(String(clinicId));
    for (let i = 0; i < 6; i += 1) {
      const p = chance(0.85) ? pick(pool) : pick(patients);
      const set = patientDays.get(p._id) || new Set();
      if (!set.has(ymd)) { set.add(ymd); patientDays.set(p._id, set); return p; }
    }
    return pick(patients);
  };

  // --- reminder coverage per clinic and month (0.4 .. 0.9)
  const covCache = new Map();
  const coverageRate = (clinicMeta, date) => {
    const key = `${clinicMeta.code}:${date.getFullYear()}-${date.getMonth()}`;
    if (!covCache.has(key)) {
      const monthsAgo = monthsBetween(date, today);
      covCache.set(key, clamp(clinicMeta.coverage - 0.022 * Math.max(0, monthsAgo) + rand(-0.04, 0.04), 0.4, 0.9));
    }
    return covCache.get(key);
  };

  // --- appointments: walk every roster session, fill slots according to demand
  const appts = [];
  const totalDays = HISTORY_DAYS + FUTURE_DAYS;
  for (let d = 0; d <= totalDays; d += 1) {
    const day = addDays(historyStart, d);
    const daysAhead = Math.round((dayStart(day).getTime() - today.getTime()) / MS_DAY);
    const ymd = toYMD(day);
    const wd = day.getDay();
    for (const t of rostersByWeekday[wd]) {
      const c = t._c; const p = t._p;
      if (!c.meta.days.includes(wd)) continue;
      // Available minutes = roster minus breaks minus exceptions (except the late-notice leave: booked before it).
      let ranges = subtractRanges([[parseHHMM(t.start), parseHHMM(t.end)]], t.breaks.map((b) => [parseHHMM(b.start), parseHHMM(b.end)]));
      const dayS = dayStart(day).getTime(); const dayE = dayS + MS_DAY;
      for (const ex of blockingExceptions) {
        if (String(ex.providerId) !== String(p._id)) continue;
        if (ex.clinicId && String(ex.clinicId) !== String(c._id)) continue;
        const s = ex.startAt.getTime(); const e = ex.endAt.getTime();
        if (e <= dayS || s >= dayE) continue;
        ranges = subtractRanges(ranges, [[Math.max(0, (s - dayS) / MS_MIN), Math.min(1440, (e - dayS) / MS_MIN)]]);
      }
      if (!ranges.length) continue;
      let fill = BASE_FILL * MONTH_FACTOR[day.getMonth()] * WEEKDAY_FACTOR[wd] * c.meta.demand * rand(0.9, 1.1);
      fill = clamp(fill, 0.42, 0.93);
      if (daysAhead > 0) fill *= Math.sqrt(probLeadAtLeast(daysAhead)); // later days are less booked so far
      for (const [rs, re] of ranges) {
        let cur = rs;
        for (;;) {
          const code = weightedPick(t._svcCodes, (x) => svc[x].weight);
          const dur = svc[code].durationMin;
          if (cur + dur > re) break;
          if (chance(fill)) {
            const startAt = addMinutes(dayStart(day), cur);
            const endAt = addMinutes(startAt, dur);
            let leadDays = daysAhead > 0 ? sampleLeadAtLeast(daysAhead) : sampleLeadDays();
            let bookedAt;
            if (leadDays === 0) bookedAt = new Date(startAt.getTime() - randInt(20, 240) * MS_MIN);
            else bookedAt = addMinutes(dayStart(addDays(day, -leadDays)), randInt(8 * 60, 18 * 60));
            if (bookedAt >= startAt) bookedAt = new Date(startAt.getTime() - randInt(20, 90) * MS_MIN);
            if (bookedAt > new Date(now.getTime() - 3 * MS_HOUR)) bookedAt = new Date(now.getTime() - randInt(180, 720) * MS_MIN);
            leadDays = Math.max(0, Math.floor((startAt - bookedAt) / MS_DAY));
            const patient = choosePatient(c._id, ymd);
            appts.push({
              _id: oid(), clinicId: c._id, providerId: p._id, serviceId: svc[code]._id, patientId: patient._id,
              startAt, endAt, status: "booked", bookedAt, bookedBy: frontDeskFor[String(c._id)]._id,
              needsReassignment: false, reminderCoverage: false,
              _svc: svc[code], _c: c, _p: p, _patient: patient, _leadDays: leadDays,
            });
          }
          cur += dur;
        }
      }
    }
  }

  // --- outcomes
  const todayEnd = addDays(today, 1);
  const pickReason = () => weightedPick(CANCELLATION_REASONS, (r) => CANCEL_WEIGHTS[r.code]).code;
  for (const a of appts) {
    const pol = policyFor(a.clinicId);
    const windowMs = pol.lateCancelWindowHours * MS_HOUR;
    const lastOffset = Math.min(...pol.reminderOffsetsHours);
    // Historical reminder (one record at the shortest policy offset), decided before the outcome.
    if (a.startAt <= now) {
      const scheduledFor = new Date(a.startAt.getTime() - lastOffset * MS_HOUR);
      const eligible = a._patient.reminderOptIn && scheduledFor > a.bookedAt;
      if (eligible) {
        const rate = coverageRate(a._c.meta, a.startAt);
        if (chance(Math.min(0.97, rate / 0.8))) a._rem = { offsetHours: lastOffset, scheduledFor, status: "sent_simulated" };
        else if (chance(0.18)) a._rem = { offsetHours: lastOffset, scheduledFor, status: "failed" };
        a.reminderCoverage = a._rem?.status === "sent_simulated";
      }
    }
    const setCancel = (late, until = a.startAt) => {
      const latestNonLate = new Date(a.startAt.getTime() - windowMs);
      if (!late && latestNonLate > new Date(a.bookedAt.getTime() + 30 * MS_MIN) && latestNonLate <= until) {
        a.status = "cancelled";
        a.cancelledAt = randDateBetween(new Date(a.bookedAt.getTime() + 30 * MS_MIN), minDate(latestNonLate, until));
      } else if (!late && latestNonLate > new Date(a.bookedAt.getTime() + 30 * MS_MIN) && until < latestNonLate) {
        a.status = "cancelled";
        a.cancelledAt = randDateBetween(new Date(a.bookedAt.getTime() + 30 * MS_MIN), until);
      } else {
        const from = maxDate(new Date(a.bookedAt.getTime() + 10 * MS_MIN), latestNonLate);
        const to = minDate(new Date(a.startAt.getTime() - 15 * MS_MIN), until);
        if (from >= to) return false;
        a.status = "late_cancelled";
        a.cancelledAt = randDateBetween(from, to);
      }
      a.cancelReasonCode = pickReason();
      if (a.cancelReasonCode === "OTHER") a.cancelNote = "Patient asked to call back later";
      // A reminder planned after the cancellation is cancelled instead of sent.
      if (a._rem && a._rem.scheduledFor > a.cancelledAt) { a._rem.status = "cancelled"; a.reminderCoverage = false; }
      return true;
    };
    const attend = (cap = null) => {
      const late = chance(0.12);
      a.arrivedAt = addMinutes(a.startAt, late ? randInt(1, 10) : -randInt(0, 20));
      const delay = Math.round(Math.pow(rng(), 1.6) * a._c.meta.delayMax);
      a.seenAt = maxDate(addMinutes(a.startAt, delay), a.arrivedAt);
      a.completedAt = addMinutes(a.seenAt, a._svc.durationMin);
      if (cap && a.completedAt > cap) {
        a.status = "checked_in";
        if (a.seenAt > cap) a.seenAt = undefined;
        a.completedAt = undefined;
        if (a.arrivedAt > cap) a.arrivedAt = new Date(cap.getTime() - 60 * 1000);
        return;
      }
      a.status = "attended";
    };
    const noShowP = (a.reminderCoverage ? 0.06 : 0.12) * leadFactor(a._leadDays) * ([11, 0, 1].includes(a.startAt.getMonth()) ? 1.1 : 1);

    if (a.startAt < today) {
      // History
      const r = rng();
      if (r < 0.08) { if (!setCancel(false)) attend(); } else if (r < 0.12) { if (!setCancel(true)) attend(); } else if (chance(noShowP)) a.status = "no_show"; else attend();
    } else if (a.startAt < todayEnd) {
      // Today, relative to now
      if (a.endAt <= now) {
        const r = rng();
        if (r < 0.04) { if (!setCancel(false, now)) attend(now); } else if (r < 0.07) { if (!setCancel(true, now)) attend(now); } else if (r < 0.12) a.status = "booked"; // not yet marked (no-show follow-up)
        else if (chance(noShowP) && addMinutes(a.startAt, pol.noShowGraceMinutes) < now) a.status = "no_show";
        else attend(now);
      } else if (a.startAt <= now) {
        if (chance(0.85)) attend(now); // in progress -> checked_in
      } else {
        const r = rng();
        if (r < 0.03) setCancel(false, now); else if (r < 0.06) setCancel(true, now);
        else if (a.startAt.getTime() - now.getTime() <= 20 * MS_MIN && chance(0.4)) { a.status = "checked_in"; a.arrivedAt = new Date(now.getTime() - randInt(1, 10) * MS_MIN); }
      }
    } else {
      // Future: booked, a few cancelled already
      const r = rng();
      if (r < 0.05) setCancel(false, now); else if (r < 0.065) setCancel(true, now);
    }
  }

  // --- rescheduled pairs: A (rescheduled) -> B (later appointment, same clinic + service, same patient)
  const byClinicService = new Map();
  for (const a of appts) {
    const k = `${a.clinicId}:${a.serviceId}`;
    if (!byClinicService.has(k)) byClinicService.set(k, []);
    byClinicService.get(k).push(a);
  }
  const paired = new Set();
  const makePair = (A) => {
    const list = byClinicService.get(`${A.clinicId}:${A.serviceId}`);
    const lo = A.startAt.getTime() + 2 * MS_DAY; const hi = A.startAt.getTime() + 21 * MS_DAY;
    const candidates = list.filter((B) => !paired.has(B) && B !== A && B.startAt.getTime() >= lo && B.startAt.getTime() <= hi
      && ["attended", "no_show", "booked"].includes(B.status) && !(B.startAt >= today && B.startAt < todayEnd));
    if (!candidates.length) return false;
    const B = pick(candidates);
    const from = new Date(A.bookedAt.getTime() + MS_HOUR);
    const to = minDate(new Date(A.startAt.getTime() - 2 * MS_HOUR), new Date(now.getTime() - MS_HOUR));
    if (from >= to) return false;
    const at = randDateBetween(from, to);
    paired.add(A); paired.add(B);
    Object.assign(A, { status: "rescheduled", rescheduledToId: B._id, _rescheduledAt: at, arrivedAt: undefined, seenAt: undefined, completedAt: undefined });
    if (A._rem && A._rem.scheduledFor > at) { A._rem.status = "cancelled"; A.reminderCoverage = false; }
    Object.assign(B, { rescheduledFromId: A._id, patientId: A.patientId, _patient: A._patient, bookedAt: at, _leadDays: Math.floor((B.startAt - at) / MS_DAY) });
    if (B._rem && B._rem.scheduledFor <= at) { B._rem = undefined; B.reminderCoverage = false; }
    return true;
  };
  const pastCands = appts.filter((a) => a.startAt < today && ["attended", "no_show"].includes(a.status));
  let pairsHistory = 0;
  for (let i = 0; i < 140 && pastCands.length; i += 1) { const A = pick(pastCands); if (!paired.has(A) && makePair(A)) pairsHistory += 1; }
  const futureCands = appts.filter((a) => a.startAt >= todayEnd && a.status === "booked" && a.startAt < addDays(today, 10));
  let pairsFuture = 0;
  for (let i = 0; i < 20 && pairsFuture < 4 && futureCands.length; i += 1) { const A = pick(futureCands); if (!paired.has(A) && makePair(A)) pairsFuture += 1; }

  // --- late-notice leave: flag booked appointments on that day for reassignment (never deleted)
  const flagged = [];
  for (const a of appts) {
    if (String(a.providerId) !== String(conflictEx.providerId)) continue;
    if (a.startAt < conflictEx.startAt || a.startAt >= conflictEx.endAt) continue;
    if (!["booked", "checked_in"].includes(a.status)) continue;
    a.needsReassignment = true;
    a.reassignmentReason = `Provider on leave (${conflictEx.reason}) - reassign or reschedule`;
    flagged.push(a);
  }

  // --- refCodes (chronological)
  appts.sort((x, y) => x.startAt - y.startAt || String(x.providerId).localeCompare(String(y.providerId)));
  appts.forEach((a, i) => { a.refCode = `AP-${pad(i + 1, 6)}`; });

  // --- reminders, events, slot locks
  const reminders = [];
  const events = [];
  const slotLocks = [];
  const pushReminder = (a, r) => {
    const sentAt = r.status === "sent_simulated" ? addMinutes(r.scheduledFor, randInt(0, 3)) : undefined;
    reminders.push({
      _id: oid(), appointmentId: a._id, patientId: a.patientId, clinicId: a.clinicId,
      channel: a._patient.preferredChannel, offsetHours: r.offsetHours, scheduledFor: r.scheduledFor, status: r.status,
      ...(sentAt ? { sentAt } : {}),
      ...(r.status === "failed" ? { failureReason: "Simulated delivery failure (channel unavailable)" } : {}),
      ...(r.status === "cancelled" ? { failureReason: "Appointment no longer active" } : {}),
      message: reminderMessage(a._svc.name, a._c.name, a.startAt),
      attempts: r.status === "queued" || r.status === "cancelled" ? 0 : 1,
      createdAt: a.bookedAt, updatedAt: sentAt || (r.status === "queued" ? a.bookedAt : r.scheduledFor),
    });
  };
  for (const a of appts) {
    const fd = frontDeskFor[String(a.clinicId)];
    // Reminders
    if (a.startAt <= now) {
      if (a._rem) pushReminder(a, a._rem);
    } else if (a._patient.reminderOptIn) {
      const pol = policyFor(a.clinicId);
      let covered = false;
      for (const offsetHours of pol.reminderOffsetsHours) {
        const scheduledFor = new Date(a.startAt.getTime() - offsetHours * MS_HOUR);
        if (scheduledFor <= a.bookedAt) continue;
        let status;
        const endedAt = a.cancelledAt || a._rescheduledAt;
        if (endedAt && scheduledFor > endedAt) status = "cancelled";
        else if (scheduledFor <= now) status = chance(0.92) ? "sent_simulated" : "failed";
        else status = endedAt ? "cancelled" : "queued";
        if (status === "sent_simulated") covered = true;
        pushReminder(a, { offsetHours, scheduledFor, status });
      }
      a.reminderCoverage = covered;
    }
    // Events: booked, then the final status
    events.push({ _id: oid(), appointmentId: a._id, fromStatus: null, toStatus: "booked", actorUserId: fd._id, actorRole: fd.role,
      reason: a.rescheduledFromId ? "Rebooked from a rescheduled appointment" : undefined,
      meta: a.rescheduledFromId ? { rescheduledFromId: String(a.rescheduledFromId), source: "seed" } : { source: "seed" }, occurredAt: a.bookedAt });
    let last = a.bookedAt;
    const ev = (toStatus, occurredAt, reason, meta) => { events.push({ _id: oid(), appointmentId: a._id, fromStatus: "booked", toStatus, actorUserId: fd._id, actorRole: fd.role, reason, meta, occurredAt }); last = occurredAt; };
    if (a.status === "attended") ev("attended", a.completedAt, undefined, { arrivedAt: a.arrivedAt, seenAt: a.seenAt });
    else if (a.status === "checked_in") ev("checked_in", a.arrivedAt);
    else if (a.status === "no_show") ev("no_show", minDate(addMinutes(a.endAt, randInt(15, 90)), now), "Did not attend; recorded after the grace period");
    else if (a.status === "cancelled" || a.status === "late_cancelled") ev(a.status, a.cancelledAt, a.cancelReasonCode, a.status === "late_cancelled" ? { late: true } : undefined);
    else if (a.status === "rescheduled") ev("rescheduled", a._rescheduledAt, "Patient asked for another time", { rescheduledToId: String(a.rescheduledToId) });
    if (a.needsReassignment) {
      const mgr = user["manager@lifecare.test"];
      events.push({ _id: oid(), appointmentId: a._id, fromStatus: a.status, toStatus: a.status, actorUserId: mgr._id, actorRole: mgr.role, reason: "flagged_for_reassignment", meta: { exceptionId: String(conflictEx._id), message: a.reassignmentReason }, occurredAt: conflictEx.createdAt });
      last = maxDate(last, conflictEx.createdAt);
    }
    a.createdAt = a.bookedAt;
    a.updatedAt = last;
    // Slot locks: every active appointment from today on (double-booking guard for the booking transaction)
    if (a.startAt >= today && M.ACTIVE_STATUSES.includes(a.status)) {
      for (const tick of ticksBetween(a.startAt, a.endAt)) slotLocks.push({ _id: oid(), providerId: a.providerId, tick, appointmentId: a._id });
    }
  }

  // --- unmet requests (last 3 months)
  const unmetRequests = [];
  const UNMET_REASONS = [["no_slot", 0.6], ["provider_unavailable", 0.2], ["outside_hours", 0.1], ["other", 0.1]];
  const UNMET_NOTES = { no_slot: "No free slot within the requested week", provider_unavailable: "Requested provider fully booked or on leave", outside_hours: "Asked for an evening slot", other: "Patient will call back" };
  while (unmetRequests.length < 150) {
    const day = addDays(today, -randInt(1, 90));
    const wd = day.getDay();
    const cMeta = weightedPick(CLINICS, (c) => c.demand);
    if (!cMeta.days.includes(wd)) continue;
    if (!chance(clamp(0.55 * WEEKDAY_FACTOR[wd] * MONTH_FACTOR[day.getMonth()], 0, 1))) continue;
    const c = clinic[cMeta.code];
    const code = weightedPick(cMeta.services, (s) => svc[s].weight + (s === "SV-PH" ? 1.5 : 0));
    const reason = weightedPick(UNMET_REASONS, (x) => x[1])[0];
    const provs = providers.filter((p) => p.clinicIds.some((id) => id === c._id) && p.serviceIds.some((id) => id === svc[code]._id));
    const createdAt = addMinutes(dayStart(addDays(day, -randInt(0, 6))), randInt(8 * 60, 17 * 60));
    unmetRequests.push({
      _id: oid(), clinicId: c._id, serviceId: svc[code]._id, providerId: provs.length && chance(0.3) ? pick(provs)._id : undefined,
      requestedDate: day, reason, note: UNMET_NOTES[reason], createdBy: frontDeskFor[String(c._id)]._id,
      createdAt: minDate(createdAt, now), updatedAt: minDate(createdAt, now),
    });
  }

  // --- a few audit events
  const auditEvents = [];
  const audit = (actor, action, entityType, entityId, clinicId, details, occurredAt) => auditEvents.push({
    _id: oid(), actorUserId: actor ? actor._id : null, actorEmail: actor ? actor.email : "seed@lifecare.local", actorRole: actor ? actor.role : "System",
    action, entityType, entityId: entityId ? String(entityId) : undefined, clinicId: clinicId || null, outcome: "success", details, ip: "127.0.0.1", occurredAt,
  });
  audit(user["admin@lifecare.test"], "policy.update", "Policy", policies[0]._id, null, { scope: "global", fields: Object.keys(GLOBAL_POLICY) }, addDays(today, -200));
  audit(user["manager.rs@lifecare.test"], "policy.update", "Policy", policyOverride._id, RS, { scope: "clinic", overrides: RS_OVERRIDE }, policyOverride.createdAt);
  for (const ex of rosterExceptions) {
    const p = providers.find((x) => x._id === ex.providerId);
    const actor = users.find((x) => x._id === ex.createdBy);
    audit(actor, "roster.exception.create", "RosterException", ex._id, p.clinicIds[0], { provider: p.code, type: ex.type, reason: ex.reason, startAt: ex.startAt, endAt: ex.endAt }, ex.createdAt);
  }
  audit(user["manager@lifecare.test"], "appointment.flag_reassignment", "Provider", conflictEx.providerId, clinic["CL-HV"]._id, { flagged: flagged.length, refCodes: flagged.map((a) => a.refCode) }, conflictEx.createdAt);
  audit(null, "access.denied", undefined, undefined, NG, { method: "PATCH", path: "/api/v1/appointments/(seed example)", reason: "outside clinic scope" }, addDays(now, -1));
  auditEvents[auditEvents.length - 1].actorUserId = user["reception@lifecare.test"]._id;
  auditEvents[auditEvents.length - 1].actorEmail = "reception@lifecare.test";
  auditEvents[auditEvents.length - 1].actorRole = "Receptionist";
  auditEvents[auditEvents.length - 1].outcome = "denied";

  // strip helper fields
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([k, v]) => !k.startsWith("_") || k === "_id").filter(([, v]) => v !== undefined));
  const appointments = appts.map(clean);
  return {
    now, today, services, clinics: clinics.map(clean), providers, users, policies, policyOverride, cancellationReasons,
    rosterTemplates: rosterTemplates.map(clean), rosterExceptions, patients, appointments, events, reminders, slotLocks,
    unmetRequests: unmetRequests.map(clean), auditEvents, stats: { pairsHistory, pairsFuture, flagged: flagged.length, conflictDay: toYMD(conflictDay) },
  };
}

// ---------------------------------------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------------------------------------
function printStats(data) {
  const byStatus = {};
  for (const a of data.appointments) byStatus[a.status] = (byStatus[a.status] || 0) + 1;
  const past = data.appointments.filter((a) => a.startAt < data.today);
  const att = past.filter((a) => a.status === "attended").length;
  const ns = past.filter((a) => a.status === "no_show").length;
  const nsWith = past.filter((a) => a.status === "no_show" && a.reminderCoverage).length;
  const elWith = past.filter((a) => ["attended", "no_show"].includes(a.status) && a.reminderCoverage).length;
  const nsWithout = ns - nsWith;
  const elWithout = att + ns - elWith;
  const cov = past.filter((a) => a.reminderCoverage).length / Math.max(1, past.length);
  console.log(`[seed] appointments by status: ${JSON.stringify(byStatus)}`);
  console.log(`[seed] history no-show rate ${(100 * ns / Math.max(1, att + ns)).toFixed(1)}% (with reminder ${(100 * nsWith / Math.max(1, elWith)).toFixed(1)}%, without ${(100 * nsWithout / Math.max(1, elWithout)).toFixed(1)}%), reminder coverage ${(100 * cov).toFixed(1)}%`);
  console.log(`[seed] rescheduled pairs: history ${data.stats.pairsHistory}, future ${data.stats.pairsFuture}; flagged for reassignment: ${data.stats.flagged} (leave on ${data.stats.conflictDay})`);
  const total = ["services", "clinics", "providers", "users", "policies", "cancellationReasons", "rosterTemplates", "rosterExceptions", "patients", "appointments", "events", "reminders", "slotLocks", "unmetRequests", "auditEvents"]
    .reduce((s, k) => s + data[k].length, 1);
  console.log(`[seed] documents to insert: ${total}`);
}

// ---------------------------------------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------------------------------------
async function insertBatches(Model, docs, label) {
  let inserted = 0;
  const failures = [];
  for (let i = 0; i < docs.length; i += BATCH) {
    const chunk = docs.slice(i, i + BATCH);
    try {
      const res = await Model.insertMany(chunk, { ordered: false, throwOnValidationError: true });
      inserted += res.length;
    } catch (err) {
      inserted += err.insertedDocs?.length ?? err.result?.insertedCount ?? 0;
      failures.push(err.writeErrors?.[0]?.errmsg || err.message);
    }
    if (docs.length > BATCH) process.stdout.write(`\r[seed] ${label}: ${Math.min(i + BATCH, docs.length)}/${docs.length}   `);
  }
  if (docs.length > BATCH) process.stdout.write("\n");
  if (failures.length) { console.error(`[seed] ${label}: ${failures.length} batch error(s), first: ${failures[0]}`); process.exitCode = 1; }
  else console.log(`[seed] ${label}: ${inserted} inserted`);
  return inserted;
}

const LIFECARE_MODELS = () => Object.values(M).filter((m) => m && typeof m.syncIndexes === "function" && m.modelName);

async function main() {
  const started = Date.now();
  // SEED_NOW (ISO date-time) pins "now" for testing; normally the seed is relative to the current time.
  const now = process.env.SEED_NOW ? new Date(process.env.SEED_NOW) : new Date();
  if (Number.isNaN(now.getTime())) throw new Error("SEED_NOW is not a valid date");
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const data = build(now, passwordHash);
  printStats(data);
  if (DRY_RUN) { console.log("[seed] --dry-run: nothing written"); return; }

  const uri = process.env.SEED_MONGO_URI || env.mongoUri;
  await connectDB(uri);
  const dbName = mongoose.connection.name;
  if (!(dbName === "lifecare" || /^lifecare_/.test(dbName))) {
    console.error(`[seed] REFUSING to seed database "${dbName}". Only "lifecare" or "lifecare_*" databases may be seeded.`);
    console.error("[seed] Set MONGO_URI (or SEED_MONGO_URI) to a URI whose path is /lifecare. Nothing was changed.");
    await disconnectDB();
    process.exit(2);
  }
  console.log(`[seed] target database: ${dbName}`);

  // Clear ONLY LifeCare collections, then make sure every index exists before inserting.
  const models = LIFECARE_MODELS();
  for (const m of models) await m.deleteMany({});
  console.log(`[seed] cleared ${models.length} LifeCare collections`);
  for (const m of models) await m.syncIndexes();
  console.log("[seed] indexes synced");

  await insertBatches(M.Service, data.services, "services");
  await insertBatches(M.Clinic, data.clinics, "clinics");
  await insertBatches(M.Provider, data.providers, "providers");
  await insertBatches(M.User, data.users, "users");
  await insertBatches(M.Policy, data.policies, "policies (global)");
  // Sparse clinic override (only overridden fields), exactly as the policies API stores it.
  await M.Policy.collection.insertOne(data.policyOverride);
  await insertBatches(M.CancellationReason, data.cancellationReasons, "cancellation reasons");
  await insertBatches(M.RosterTemplate, data.rosterTemplates, "roster templates");
  await insertBatches(M.RosterException, data.rosterExceptions, "roster exceptions");
  await insertBatches(M.Patient, data.patients, "patients");
  await insertBatches(M.Appointment, data.appointments, "appointments");
  await insertBatches(M.AppointmentEvent, data.events, "appointment events");
  await insertBatches(M.Reminder, data.reminders, "reminders");
  await insertBatches(M.SlotLock, data.slotLocks, "slot locks");
  await insertBatches(M.UnmetRequest, data.unmetRequests, "unmet requests");
  data.auditEvents.push({
    _id: oid(), actorUserId: null, actorEmail: "seed@lifecare.local", actorRole: "System", action: "seed.run", entityType: "Database",
    entityId: dbName, clinicId: null, outcome: "success", ip: "127.0.0.1", occurredAt: new Date(),
    details: { rngSeed: RNG_SEED, appointments: data.appointments.length, patients: data.patients.length, historyDays: HISTORY_DAYS, futureDays: FUTURE_DAYS },
  });
  await insertBatches(M.AuditEvent, data.auditEvents, "audit events");

  const counts = {};
  for (const m of models) counts[m.modelName] = await m.countDocuments();
  console.table(counts);
  console.log(`[seed] ${process.exitCode ? "FINISHED WITH ERRORS" : "done"} in ${((Date.now() - started) / 1000).toFixed(1)} s (database "${dbName}")`);
  console.log("[seed] Demo accounts (password for all: LifeCare@2026):");
  console.table([
    { email: "admin@lifecare.test", name: "Aisha Rahman", role: "Admin", clinics: "all" },
    { email: "manager@lifecare.test", name: "Daniel Brooks", role: "ClinicManager", clinics: "Hillview, Northgate" },
    { email: "manager.rs@lifecare.test", name: "Leila Haddad", role: "ClinicManager", clinics: "Riverside" },
    { email: "reception@lifecare.test", name: "Nadia Karim", role: "Receptionist", clinics: "Hillview" },
    { email: "reception.ng@lifecare.test", name: "Tom Ellis", role: "Receptionist", clinics: "Northgate" },
    { email: "provider@lifecare.test", name: "Dr Sofia Alvarez", role: "Provider", clinics: "Hillview" },
  ]);
  await disconnectDB();
}

main().catch(async (err) => {
  console.error("[seed] failed:", err.message);
  try { await disconnectDB(); } catch { /* ignore */ }
  process.exit(1);
});
