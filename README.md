# LifeCare

LifeCare is a staff-facing appointment and capacity management system for a multi-clinic healthcare provider. It combines day-to-day booking work (reception desk, provider sessions, rosters, simulated reminders) with management analytics (no-show and utilisation KPIs, clinic comparison, capacity what-if scenarios).

It was built for the ICT753 capstone brief 03 ("Healthcare Appointment and Capacity Management System"). It is a **simulated operational system, not a clinical records platform**.

> **Fictional data only.** Every patient in LifeCare is a fictional reference (`PT-1234` plus an alias such as "Blue Heron"). LifeCare stores no clinical information, gives no clinical recommendations, does not infer individual health risk, and never sends a message to a real person. Reminders are simulated (`email_sim`, `sms_sim`). Overbooking exists only as a labelled simulation in the scenario engine. Do not enter real patient data.

## What it does

| Area | Who | What |
|---|---|---|
| Booking | Receptionist, Clinic manager, Admin | Search or register a fictional patient, choose clinic, service, date and provider, pick a free slot, book. Double-booking and invalid slots are rejected by the server. Reschedule and cancel with a reason. Record unmet requests when no slot fits. |
| Daily operations | Receptionist, Clinic manager | Daily queue, check-in, seen, attended (with documented override before start time), no-show, follow-up list, day and week schedule. |
| Provider view | Provider | Own sessions and appointment statuses (patient reference code and alias only). Own leave and blocked time. |
| Rosters | Clinic manager, Provider (own) | Weekly roster templates with breaks and effective dates, leave and blocked-time exceptions. Changes that conflict with future appointments flag them for reassignment; nothing is deleted. |
| Reminders | Receptionist, Clinic manager | Simulated email/SMS reminder queue with status tracking, run-now and retry. |
| Dashboards | Receptionist, Clinic manager | Operational dashboard: today's appointments, expected demand, unused slots, cancellations, outstanding follow-ups. |
| Analytics | Clinic manager, Admin | No-show rate, utilisation, cancellation and late-cancellation rates, median lead time, unused capacity, average delay. Filters by clinic, service, provider, weekday, lead-time band and period. Trend, breakdown, two-clinic compare, drill-down and CSV export. |
| Scenarios | Clinic manager, Admin | What-if comparison against a baseline period: reminder coverage, appointment length per service, reserved slots, overbooking (simulation only). Every result is labelled "Estimate - not a verified clinical improvement." |
| Administration | Admin | Staff accounts and roles, clinics, services, providers, cancellation reasons, policy settings, audit log. |

## Stack

| Layer | Technology |
|---|---|
| Web app | React 19 (Create React App), react-router-dom 7, MUI 7, MUI X Date Pickers 8, Recharts 2, axios |
| API | Node.js, Express 4, ES modules, zod validation, JWT in an httpOnly cookie, bcryptjs, node-cron |
| Database | MongoDB Atlas (database `lifecare`) through Mongoose 7. Transactions protect booking. |
| Tests | `node:test` + supertest against a local MongoDB replica set |
| Analysis | Python 3 + pandas (`analysis/`) |

The brief recommends PostgreSQL. The team chose MongoDB (Option B in `docs/LIFECARE_SCOPE_PLAN.md`). The reasons and the limits of that choice are in [docs/lifecare/ARCHITECTURE.md](docs/lifecare/ARCHITECTURE.md#why-mongodb).

## Prerequisites

- Node.js 20 or later (developed on Node 23)
- A MongoDB Atlas connection string (or any MongoDB 6+ replica set) for the demo database. Transactions need a replica set; Atlas clusters are replica sets.
- Your IP address on the Atlas network access list
- For the automated tests only: a local MongoDB replica set on port 27018 (see [Tests](#tests))
- Optional: Python 3 with pandas for `analysis/scenario_check.py`
- Optional: MongoDB Database Tools (`mongodump`, `mongorestore`) for backups

## Quick start

```bash
# 1. API (terminal 1)
cd backend
cp .env.example .env     # then set MONGO_URI and JWT_SECRET (see below)
npm install
npm run seed             # loads the fictional demo data into the `lifecare` database (destructive, ~40 s on Atlas)
npm run dev              # http://localhost:5001/api/v1

# 2. Web app (terminal 2)
cd frontend
npm install
npm start                # http://localhost:5173
```

Or, once both packages are installed and the database is seeded, start both with one command:

```bash
./scripts/start-lifecare.sh    # starts the API and the web app, prints the URLs and demo accounts (logs: ./logs/api.log, ./logs/web.log)
./scripts/stop-lifecare.sh     # stops them
```

Docker (untested locally, Docker is not installed on the dev Mac): see [docs/lifecare/DOCKER.md](docs/lifecare/DOCKER.md). Quick start:

```bash
echo "JWT_SECRET=$(openssl rand -hex 48)" > .env
docker compose up -d --build
docker compose --profile seed run --rm seed
# then open http://localhost:5173
```

Minimum `backend/.env`:

```bash
MONGO_URI=mongodb+srv://<user>:<password>@<cluster>/lifecare?retryWrites=true&w=majority
JWT_SECRET=<a long random string, e.g. output of: openssl rand -hex 32>
PORT=5001
CLIENT_URL=http://localhost:5173
```

Run `npm run seed` in backend shortly before a demo; today's appointments are generated relative to the current time.

The seed refuses to run unless the database name is `lifecare` or starts with `lifecare_`. It clears and reloads the LifeCare collections in that database. Never point it at a database you want to keep.

Check it works:

- `http://localhost:5001/api/v1/health` returns `"status": "ok"` and `"database": "connected"`.
- `http://localhost:5173/login` shows the sign-in page with the demo accounts.

The API listens on **5001**, not 5000: on macOS, port 5000 is taken by AirPlay Receiver. The web app proxies `/api` to `http://localhost:5001`.

## Demo accounts

All demo accounts use the password **`LifeCare@2026`**.

| Email | Role | Clinic scope | Lands on |
|---|---|---|---|
| `admin@lifecare.test` | Admin | All clinics | `/admin/users` |
| `manager@lifecare.test` | Clinic manager | Hillview + Northgate | `/manager` |
| `manager.rs@lifecare.test` | Clinic manager | Riverside | `/manager` |
| `reception@lifecare.test` | Receptionist | Hillview | `/reception` |
| `reception.ng@lifecare.test` | Receptionist | Northgate | `/reception` |
| `provider@lifecare.test` | Provider | Dr Sofia Alvarez (Hillview) | `/provider` |

The receptionist accounts are scoped to different clinics, so they are useful for showing that one clinic's staff cannot see or edit another clinic's appointments (acceptance scenario 6).

## Project layout

```
backend/
  server.js               API entry point (connects to MongoDB, starts jobs, listens on PORT)
  src/app.js              Express app: CORS, JSON, cookies, /api/v1 routers, error handler
  src/config/env.js       Environment variables (no fallback secrets)
  src/middleware/         authenticate, authorize, clinic scope, validation, errors
  src/models/index.js     All Mongoose schemas and indexes
  src/modules/<area>/     One router per area (auth, users, clinics, rosters, appointments, ...)
  src/services/           Business logic shared across routers (slots, booking, conflicts, reminders, kpi, scenarioEngine, ...)
  src/jobs/               node-cron jobs: reminder queue (every minute), no-show suggestions (every 5 minutes)
  seed/seed.js            Repeatable fictional seed (fixed random seed)
  tests/                  node:test + supertest suites
frontend/
  src/index.js, App.js    Entry point and route table
  src/lifecare/           LifeCare app: api client, auth, layout, shared components, pages per role
analysis/                 pandas script that recomputes KPIs from the CSV export
docs/lifecare/            Install and handover, architecture, data dictionary, RBAC, KPIs, backup, use cases and BPMN, test results
docs/api/openapi.yaml     OpenAPI 3.0 specification of the REST API
scripts/                  start-lifecare.sh / stop-lifecare.sh, perf-check.mjs
docker-compose.yml        mongo:7 replica set + api + web (nginx) + one-off seed profile
backend/Dockerfile, frontend/Dockerfile, frontend/nginx.conf, .dockerignore files
.github/workflows/ci.yml  CI workflow
```

## Tests

The backend tests never touch Atlas. They create throw-away databases named `lifecare_test_<suite>` on a local replica set at `mongodb://127.0.0.1:27018`.

```bash
# once: start a local single-node replica set (transactions need a replica set)
mkdir -p .data/db .data/log
mongod --replSet rs0 --port 27018 --bind_ip 127.0.0.1 --dbpath .data/db --logpath .data/log/mongod.log --fork
mongosh --port 27018 --eval 'rs.initiate()'

# run the suites
cd backend
npm test
```

Set `TEST_MONGO_BASE` to use a different local replica set. Results and the test plan are in [docs/lifecare/TEST_RESULTS.md](docs/lifecare/TEST_RESULTS.md).

## Documentation

| Document | Contents |
|---|---|
| [DOCKER.md](docs/lifecare/DOCKER.md) | Docker Compose (MongoDB replica set, API, web via nginx, seed profile) and the CI workflow (untested locally) |
| [INSTALL_AND_HANDOVER.md](docs/lifecare/INSTALL_AND_HANDOVER.md) | Setup, environment variables, seeding, running, troubleshooting, demo walkthrough per role |
| [ARCHITECTURE.md](docs/lifecare/ARCHITECTURE.md) | Architecture diagrams, modules, auth flow, double-booking protection, jobs, design decisions |
| [DATA_DICTIONARY.md](docs/lifecare/DATA_DICTIONARY.md) | Every collection, field, type, constraint, index and retention assumption |
| [RBAC_MATRIX.md](docs/lifecare/RBAC_MATRIX.md) | Role x capability and endpoint matrix, clinic scope rules |
| [KPI_DEFINITIONS.md](docs/lifecare/KPI_DEFINITIONS.md) | KPI formulas, numerators, denominators, exclusions, examples; scenario assumptions |
| [BACKUP_RESTORE.md](docs/lifecare/BACKUP_RESTORE.md) | `mongodump` / `mongorestore` procedure and restore drill |
| [USE_CASES_AND_BPMN.md](docs/lifecare/USE_CASES_AND_BPMN.md) | Use cases per role; current and proposed workflows |
| [TEST_RESULTS.md](docs/lifecare/TEST_RESULTS.md) | Test plan and results |
| [openapi.yaml](docs/api/openapi.yaml) | REST API specification |
| [analysis/README.md](analysis/README.md) | Reproducible KPI check with pandas |
| [LIFECARE_SCOPE_PLAN.md](docs/LIFECARE_SCOPE_PLAN.md) | Scope revision from the earlier WeHeal codebase |

## History

LifeCare was built on the earlier "WeHeal" codebase. The marketplace, payments, emergency, telemedicine, clinical-records and AI features were removed because the brief rules them out. The pre-change state is tagged `weheal-final` in git.

## Notifications and email

Staff get in-app notifications (the bell) and email for account, appointment, roster, reminder and policy events, routed by role and clinic. Email is stored in an outbox by default. To send real email, see [docs/lifecare/NOTIFICATIONS.md](docs/lifecare/NOTIFICATIONS.md). Patients are never emailed.
