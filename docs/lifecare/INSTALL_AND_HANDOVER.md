# LifeCare: installation and handover guide

This guide is for the person who takes over the LifeCare demonstration system. It covers installation, configuration, seeding, running, testing, troubleshooting and a demo walkthrough for each role.

> All data in LifeCare is fictional. Do not enter real patient details. Reminders are simulated and are never sent.

## 1. What you are taking over

| Part | Location | Runs on |
|---|---|---|
| REST API | `backend/` (`server.js`, `src/`) | `http://localhost:5001/api/v1` |
| Web app | `frontend/` (CRA, `src/lifecare/`) | `http://localhost:5173` |
| Demo database | MongoDB Atlas, database `lifecare` | Connection string in `backend/.env` |
| Test database | Local MongoDB replica set | `mongodb://127.0.0.1:27018/lifecare_test_<suite>` |
| Seed | `backend/seed/seed.js` | `npm run seed` |
| Background jobs | `backend/src/jobs/` | Inside the API process |
| Docs | `docs/lifecare/`, `docs/api/openapi.yaml`, `analysis/` | |
| Containers (untested locally) | `docker-compose.yml`, `backend/Dockerfile`, `backend/.dockerignore`, `frontend/Dockerfile`, `frontend/nginx.conf`, `frontend/.dockerignore` | See [DOCKER.md](DOCKER.md) |
| CI | `.github/workflows/ci.yml` | GitHub Actions |

## 2. Prerequisites

| Tool | Version | Needed for |
|---|---|---|
| Node.js | 20 or later (developed on 23) | API and web app |
| npm | comes with Node | installing packages |
| MongoDB Atlas cluster (or any MongoDB 6+ replica set) | 6 or later | demo database; transactions need a replica set |
| `mongod` + `mongosh` | 6 or later | automated tests only (local replica set) |
| MongoDB Database Tools (`mongodump`, `mongorestore`) | 100.x | backups ([BACKUP_RESTORE.md](BACKUP_RESTORE.md)) |
| Python 3 + pandas | 3.10+ | optional KPI check in `analysis/` |

## 3. Configuration

Copy the template and fill it in:

```bash
cd backend
cp .env.example .env
```

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `MONGO_URI` | yes | none | MongoDB connection string. The path must name the database, e.g. `.../lifecare?retryWrites=true&w=majority`. Contains credentials: never commit or print it. |
| `JWT_SECRET` | yes | none (the API refuses to start without it) | Secret used to sign session tokens. Use a long random value, e.g. `openssl rand -hex 32`. Changing it signs everyone out. |
| `PORT` | no | `5001` | API port. Keep 5001 on macOS (see troubleshooting). |
| `CLIENT_URL` | no | `http://localhost:5173` | Web app origin allowed by CORS (credentials enabled). |
| `NODE_ENV` | no | `development` | `production` marks the session cookie `Secure` (HTTPS only). `test` is set by `npm test`. |
| `LIFECARE_ENABLE_JOBS` | no | enabled | Set to `false` to stop the reminder and no-show jobs from starting with the API. |
| `TEST_MONGO_BASE` | no | `mongodb://127.0.0.1:27018` | Local replica set used by `npm test`. Never set it to Atlas. |
| `TEST_DB_TAG` | no | none | Tests only: adds a tag to the test database names (`lifecare_test_<tag>_<suite>`) so two test runs on the same machine do not drop each other's databases. |

`backend/.env.example` is the authoritative list; check it if this table and the file differ. The web app needs no environment variables for local use: `frontend/package.json` proxies `/api` to `http://localhost:5001`.

Secrets live only in `backend/.env`, which git ignores. The API never logs the connection string.

## 4. Install

```bash
cd backend && npm install
cd ../frontend && npm install
```

## 5. Seed the demo database

```bash
cd backend
npm run seed
```

Run `npm run seed` in backend shortly before a demo; today's appointments are generated relative to the current time. (If you seed before the clinics open, every appointment of today is still `booked`.)

What the seed does:

- Refuses to run unless the database name in `MONGO_URI` is `lifecare` or starts with `lifecare_`.
- Clears only the LifeCare collections and reloads them, so any changes made during a demo are lost.
- Uses a fixed random seed (deterministic generator), so every run produces the same shape of data relative to the run date.
- Takes about 40 seconds against Atlas (about 5 seconds against a local MongoDB).

What it loads (about 65,500 documents):

| Collection | Count | Notes |
|---|---|---|
| clinics | 3 | Hillview (HV), Northgate (NG), Riverside (RS) |
| services | 5 | Different durations |
| providers | 9 | |
| rostertemplates | 27 | Weekly rosters with breaks |
| rosterexceptions | 8 | Includes a leave day for Dr Amelia Hart (PR-01) next Monday, which flags 16 Hillview appointments for reassignment |
| patients | 600 | Fictional references `PT-xxxx` with aliases |
| appointments | 17,411 | Past and future, every outcome (attended, cancelled, late-cancelled, no-show, rescheduled), seasonal demand; refCodes `AP-000001` onwards in date order |
| appointmentevents | 34,117 | Status history |
| reminders | 10,285 | Simulated, varying coverage |
| slotlocks | 2,850 | Locks of active future appointments |
| unmetrequests | 150 | |
| cancellationreasons | 6 | |
| policies | 2 | Global + a Riverside override |
| users | 6 | Demo accounts below |

Re-run the seed to reset the demo before a presentation.

## 6. Run

Two terminals:

```bash
cd backend && npm run dev      # API with file watching, http://localhost:5001/api/v1
cd frontend && npm start       # web app, http://localhost:5173
```

Or one command (after install and seed):

```bash
./scripts/start-lifecare.sh    # starts both, prints URLs and demo accounts
./scripts/stop-lifecare.sh     # stops both
```

The script writes logs to `./logs/api.log` and `./logs/web.log`.

Production-style API start: `cd backend && npm start` (no file watching).

Docker alternative (untested locally, Docker is not installed on the dev Mac): [DOCKER.md](DOCKER.md).

Health check: `curl http://localhost:5001/api/v1/health` returns `status`, `service`, `version`, `database` (`connected` when MongoDB is reachable), `uptimeSeconds` and `time`.

## 7. Demo accounts

Password for every account: **`LifeCare@2026`**.

| Email | Role | Scope |
|---|---|---|
| `admin@lifecare.test` | Admin | All clinics |
| `manager@lifecare.test` | ClinicManager | Hillview + Northgate |
| `manager.rs@lifecare.test` | ClinicManager | Riverside |
| `reception@lifecare.test` | Receptionist | Hillview |
| `reception.ng@lifecare.test` | Receptionist | Northgate |
| `provider@lifecare.test` | Provider | Dr Sofia Alvarez (PR-05), Hillview |

After five wrong passwords in a row an account is locked for 15 minutes. Sign-in is also limited to 20 attempts per IP per minute. Re-seeding clears locks.

## 8. Tests

The automated tests use a local single-node replica set on port 27018, never Atlas.

```bash
# start the local replica set once (from the repository root or any folder you choose)
mkdir -p .data/db .data/log
mongod --replSet rs0 --port 27018 --bind_ip 127.0.0.1 --dbpath .data/db --logpath .data/log/mongod.log --fork
mongosh --port 27018 --eval 'rs.initiate()'      # first time only

cd backend
npm test        # NODE_ENV=test node --test --test-concurrency=1 "tests/**/*.test.js"
```

Each suite creates and drops its own `lifecare_test_<suite>` database. Results: [TEST_RESULTS.md](TEST_RESULTS.md).

Stop the test replica set with `mongosh --port 27018 --eval 'db.getSiblingDB("admin").shutdownServer()'`.

## 9. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| API fails with `EADDRINUSE` on 5000, or requests to 5000 return an AirPlay/`403` page | macOS AirPlay Receiver listens on port 5000 | LifeCare uses **5001**. Keep `PORT=5001`, or turn off AirPlay Receiver in System Settings > General > AirDrop & Handoff. |
| `Missing environment variables: MONGO_URI, JWT_SECRET` | `backend/.env` missing or incomplete | Copy `.env.example` to `.env` and fill both values. |
| `[api] failed to start: ... Server selection timed out` or `querySrv ENOTFOUND` | Atlas unreachable: IP not on the allow-list, wrong cluster host, or no internet | In Atlas > Network Access, add your current IP (or a temporary `0.0.0.0/0` for a demo network and remove it afterwards). Check the host in `MONGO_URI`. |
| `bad auth : authentication failed` | Wrong Atlas user or password in `MONGO_URI` | Reset the database user's password in Atlas > Database Access; URL-encode special characters in the password. |
| Seed says it refuses to run | Database name is not `lifecare` / `lifecare_*` | Put `/lifecare` before the `?` in `MONGO_URI`. |
| Booking returns 500 mentioning transactions | MongoDB is a standalone server, not a replica set | Use Atlas or start `mongod` with `--replSet rs0` and run `rs.initiate()`. |
| Web app shows "Network Error" or every call fails | API not running, or not on 5001 | Start the API; check `curl http://localhost:5001/api/v1/health`. |
| Signed out right after sign-in, or 401 on every call | Cookie blocked: API and web app on different hosts, or `NODE_ENV=production` over plain HTTP | Use `http://localhost:5173` (not `127.0.0.1` mixed with `localhost`). Do not set `NODE_ENV=production` without HTTPS. |
| `423 ACCOUNT_LOCKED` | Five wrong passwords | Wait 15 minutes or re-seed. |
| `npm test` hangs or fails with `ECONNREFUSED 127.0.0.1:27018` | Local test replica set not running | Start it (section 8). |
| Port 5173 in use | Another dev server is running | Stop it (`./scripts/stop-lifecare.sh` or `lsof -i :5173`). |

## 10. Demo walkthrough per role

Reset first with `npm run seed`. Use a private browser window per role so the sessions do not overwrite each other.

### Receptionist (`reception@lifecare.test`)

1. Sign in. You land on `/reception`: today's KPIs, the daily queue ordered by time, follow-ups and upcoming appointments.
2. Open **Book appointment** (`/reception/book`). Find or create a fictional patient, choose Hillview, a service and a date, pick a free slot and confirm.
3. Book the same slot again (or open a second window and book at the same time). The second attempt is rejected with "slot taken" (409). This is acceptance scenario 1.
4. In the queue, check in an arrived patient, mark them seen, then attended. Try "attended" on a future appointment: the system asks for an override reason.
5. Mark a past booked appointment as **no-show**. The dashboard counts and the appointment's status history update together (scenario 3).
6. Cancel an appointment with a reason. Inside the late-cancel window it becomes `late_cancelled`.
7. Open **Schedule** for the day and week grid, and **Reminders** for the simulated reminder queue.
8. Try to open a Northgate appointment by URL: you get "forbidden", and the attempt appears in the audit log (scenario 6).

### Provider (`provider@lifecare.test`)

1. Sign in. You land on `/provider`: your sessions for today and the week, with patient reference code and alias only.
2. Open **My availability** and add a leave period over a day that has booked appointments. The response says how many future appointments were flagged for reassignment. They are not deleted (scenario 2).
3. Sign in as the receptionist: the flagged appointments appear under follow-ups with a "needs reassignment" banner and can be rescheduled.

### Clinic manager (`manager@lifecare.test`)

1. Sign in. You land on `/manager`: operational dashboard per clinic and date, expected demand, unused slots, cancellations, follow-ups and the by-hour chart.
2. **Rosters**: edit a provider's weekly roster, breaks and effective dates; add exceptions. Conflicting future appointments are flagged.
3. **Clinic setup**: opening hours, services offered, clinic policy overrides (late-cancel window, reminder offsets, booking horizon, no-show grace).
4. **Analytics**: filter by clinic, service, provider, weekday, lead-time band and period. Hover a KPI for its numerator and denominator; click it to drill down; download the CSV.
5. **Compare**: pick Hillview and Northgate and compare no-show rate and utilisation with the same definitions (scenario 4).
6. **Scenarios**: change reminder coverage, appointment length, reserved slots and (simulation only) overbooking; preview against the baseline, then save. Every result is labelled "Estimate - not a verified clinical improvement." (scenario 5).

### Admin (`admin@lifecare.test`)

1. Sign in. You land on `/admin/users`: create a user with a role and clinics, edit, deactivate, reactivate, reset a password.
2. **Master data**: clinics and opening hours, services and durations, providers, cancellation reasons.
3. **Policies**: global defaults and per-clinic overrides.
4. **Audit**: filter by action, outcome, user, clinic and period. Find the `access.denied` row from the receptionist's cross-clinic attempt.

## 11. Handover checklist

- [ ] You can sign in to Atlas and see the `lifecare` database.
- [ ] Your IP is on the Atlas network access list.
- [ ] `backend/.env` exists with your own `MONGO_URI` and a new `JWT_SECRET`.
- [ ] `npm run seed`, `npm run dev` and `npm start` work.
- [ ] Each demo account signs in and lands on its home page.
- [ ] `npm test` passes against the local replica set.
- [ ] A backup was taken and a restore drill done ([BACKUP_RESTORE.md](BACKUP_RESTORE.md)).
- [ ] You rotated any credential that was shared during handover.

## 12. Pending: dependency cleanup (scope plan §4.10)

The legacy WeHeal source files were removed, but their npm dependencies are still listed in the `package.json` files. Removing them was not run during the build night (the session's permission system blocked `npm uninstall`). Nothing imports them, so they only cost install time and image size. Backups of the current `package.json` and `package-lock.json` files are in `~/weheal-backup-2026-11-20/deps/{backend,frontend}/`.

**Backend** (verified: nothing in `src/`, `seed/`, `tests/`, `server.js` or `scripts/` imports any of these):

```bash
cd backend
npm uninstall cloudinary multer multer-storage-cloudinary socket.io google-auth-library axios uuid pdfkit qrcode body-parser nodemailer
TEST_DB_TAG=d1 npm test                       # must stay green
curl -s http://localhost:5001/api/v1/health   # must say "ok"
```

**Frontend** (unused by `src/lifecare`):

```bash
cd frontend
npm uninstall --legacy-peer-deps @jitsi/react-sdk @zegocloud/zego-uikit-prebuilt zego-express-engine-webrtc \
  leaflet react-leaflet html2pdf.js framer-motion browser-image-compression cloudinary multer-storage-cloudinary \
  @material-tailwind/react socket.io-client @react-oauth/google @heroicons/react feather-icons
npm start          # dev server must compile
npm run build      # production build must pass
```

Two traps on the frontend:

1. **date-fns.** `App.js` imports `date-fns` (the `AdapterDateFns` and `date-fns/locale` for the MUI date pickers), but `date-fns` is not listed in `package.json`. It is installed only because `react-datepicker` depends on it; `@mui/x-date-pickers` lists it as an optional peer. **Keep `react-datepicker`**, or remove it in the same step as `npm install --legacy-peer-deps date-fns@4.1.0 --save-exact`.
2. **Tailwind.** Create React App 5 loads `tailwindcss` whenever `frontend/tailwind.config.js` exists. If you uninstall `tailwindcss` (or `postcss` / `autoprefixer`), also `git rm frontend/tailwind.config.js frontend/postcss.config.js`, otherwise the dev server and the build fail with "Cannot find module 'tailwindcss'". `index.css` no longer uses `@tailwind`.

Keep in the frontend: `react`, `react-dom`, `react-scripts`, `react-router-dom`, `@mui/material`, `@mui/icons-material`, `@mui/x-date-pickers`, `@emotion/react`, `@emotion/styled`, `axios`, `recharts`, `web-vitals`, `cross-env` (used by `npm start`). `setupTests.js` imports `@testing-library/jest-dom`; remove both together or keep both.

Rollback: copy the backed-up `package.json` and `package-lock.json` back, then run `npm ci` (backend) or `npm ci --legacy-peer-deps` (frontend).

## 13. Known limitations

- The demo runs on a single API process; the login rate limit and the jobs are in-memory and per process.
- Reminders, password-reset emails and overbooking are simulated. Password-reset links are written to the API log (and returned to the browser outside production) instead of being emailed.
- MongoDB enforces double-booking through slot locks inside a transaction, not through a database exclusion constraint. See [ARCHITECTURE.md](ARCHITECTURE.md#why-mongodb).
- No real clinical system integration, by design.
