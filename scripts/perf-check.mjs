// LifeCare representative performance check (no extra packages; Node 20+ fetch).
//
//   local mode (default): isolated DB on the local test replica set (never Atlas). Inserts ~3,000 historic
//     appointments, then times GET /analytics/kpis, GET /dashboard/operational and POST /appointments
//     (50 sequential + 20 concurrent each) against an in-process API server.
//       cd backend && TEST_DB_TAG=qa NODE_ENV=test node ../scripts/perf-check.mjs
//   live mode: read-only timings against a running API with the seeded demo database.
//       node scripts/perf-check.mjs live [http://localhost:5001]
import http from "node:http";

const pct = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const fmt = (ms) => `${ms.toFixed(1)} ms`;
const summary = (label, times, statuses) => {
  const counts = statuses.reduce((h, s) => ({ ...h, [s]: (h[s] || 0) + 1 }), {});
  console.log(`${label.padEnd(46)} n=${String(times.length).padStart(2)}  p50=${fmt(pct(times, 50)).padStart(9)}  p95=${fmt(pct(times, 95)).padStart(9)}  max=${fmt(Math.max(...times)).padStart(9)}  status=${JSON.stringify(counts)}`);
  return { label, n: times.length, p50: pct(times, 50), p95: pct(times, 95), max: Math.max(...times), statuses: counts };
};

async function timed(fn) {
  const t0 = performance.now();
  const res = await fn();
  return { ms: performance.now() - t0, status: res.status };
}

function client(base, token) {
  const headers = { "content-type": "application/json", authorization: `Bearer ${token}` };
  return {
    get: (path) => fetch(`${base}${path}`, { headers }),
    post: (path, body) => fetch(`${base}${path}`, { method: "POST", headers, body: JSON.stringify(body) }),
  };
}

async function login(base, email, password) {
  const res = await fetch(`${base}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
  const body = await res.json();
  if (res.status !== 200) throw new Error(`login ${email} failed: ${res.status} ${JSON.stringify(body)}`);
  return body.token;
}

async function seqAndConc(label, makeCall, nSeq = 50, nConc = 20) {
  const seq = [];
  for (let i = 0; i < nSeq; i += 1) seq.push(await timed(() => makeCall(i)));
  const conc = await Promise.all(Array.from({ length: nConc }, (_, i) => timed(() => makeCall(nSeq + i))));
  return [
    summary(`${label} (sequential)`, seq.map((r) => r.ms), seq.map((r) => r.status)),
    summary(`${label} (${nConc} concurrent)`, conc.map((r) => r.ms), conc.map((r) => r.status)),
  ];
}

async function live(baseUrl) {
  const base = `${baseUrl.replace(/\/$/, "")}/api/v1`;
  const manager = client(base, await login(base, "manager@lifecare.test", "LifeCare@2026"));
  const reception = client(base, await login(base, "reception@lifecare.test", "LifeCare@2026"));
  const clinics = await (await manager.get("/clinics")).json();
  const clinicId = clinics.data[0]._id;
  console.log(`LIVE read-only check against ${base} (clinic ${clinics.data[0].name})`);
  await seqAndConc("GET /analytics/kpis (90 days)", () => manager.get(`/analytics/kpis?clinicId=${clinicId}`));
  await seqAndConc("GET /dashboard/operational (today)", () => reception.get(`/dashboard/operational?clinicId=${clinicId}`));
  await seqAndConc("GET /appointments (page 1)", () => reception.get(`/appointments?clinicId=${clinicId}&limit=50`));
}

async function local() {
  const H = await import("../backend/tests/helpers.js");
  const M = await import("../backend/src/models/index.js");
  const T = await import("../backend/src/utils/time.js");
  const fx = await H.setup("perf");
  const server = http.createServer(H.app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  try {
    // ~3,000 historic appointments over the last 90 days across both clinics.
    const statuses = ["attended", "attended", "attended", "attended", "attended", "attended", "no_show", "cancelled", "late_cancelled", "attended"];
    const docs = [];
    let k = 0;
    for (let d = 1; d <= 90; d += 1) {
      const day = T.addDays(T.dayStart(new Date()), -d);
      if (day.getDay() === 0 || day.getDay() === 6) continue;
      for (const [clinic, prov, pt] of [[fx.clinicA, fx.prov1, fx.pt1], [fx.clinicB, fx.prov2, fx.pt2]]) {
        for (let s = 0; s < 24; s += 1) {
          const startAt = T.addMinutes(T.atTime(day, "08:00"), s * 20);
          const status = statuses[k++ % statuses.length];
          docs.push({ clinicId: clinic._id, providerId: prov._id, serviceId: fx.svcGP._id, patientId: pt._id, startAt, endAt: T.addMinutes(startAt, 15), status, bookedAt: T.addDays(startAt, -(k % 20)), reminderCoverage: k % 3 !== 0, ...(status === "attended" ? { arrivedAt: startAt, seenAt: T.addMinutes(startAt, k % 12) } : {}) });
        }
      }
    }
    await M.Appointment.insertMany(docs);
    console.log(`LOCAL check on lifecare_test_*perf with ${docs.length} historic appointments`);

    const manager = client(base, await login(base, "manager@test.lc", H.PASSWORD));
    const reception = client(base, await login(base, "reception@test.lc", H.PASSWORD));
    const out = [];
    out.push(...await seqAndConc("GET /analytics/kpis (90 days)", () => manager.get(`/analytics/kpis?clinicId=${fx.clinicA._id}`)));
    out.push(...await seqAndConc("GET /dashboard/operational", () => reception.get(`/dashboard/operational?clinicId=${fx.clinicA._id}&date=${T.toYMD(T.addDays(new Date(), -1))}`)));

    // 70 distinct valid future slots for provider 1 (weekdays, 08:00-11:45, 15-min steps).
    const slots = [];
    for (let d = 3; slots.length < 70; d += 1) {
      const day = T.addDays(T.dayStart(new Date()), d);
      if (day.getDay() === 0 || day.getDay() === 6) continue;
      for (let s = 0; s < 16 && slots.length < 70; s += 1) slots.push(T.addMinutes(T.atTime(day, "08:00"), s * 15));
    }
    const patients = await M.Patient.create(Array.from({ length: 70 }, (_, i) => ({ refCode: `PT-${7000 + i}`, alias: `Perf ${i}` })));
    out.push(...await seqAndConc("POST /appointments (distinct slots)", (i) => reception.post("/appointments", {
      clinicId: String(fx.clinicA._id), providerId: String(fx.prov1._id), serviceId: String(fx.svcGP._id), patientId: String(patients[i]._id), startAt: slots[i].toISOString(),
    })));
    console.log(JSON.stringify(out));
  } finally {
    await new Promise((r) => server.close(r));
    await H.teardown();
  }
}

const mode = process.argv[2] || "local";
(mode === "live" ? live(process.argv[3] || "http://localhost:5001") : local()).catch((err) => {
  console.error(err);
  process.exit(1);
});
