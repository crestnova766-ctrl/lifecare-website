# LifeCare architecture

LifeCare is a three-tier web application: a React single-page app, a versioned REST API on Express, and a MongoDB database. All patient data is fictional. No clinical data is stored and no message is ever sent to a real person.

## 1. Context

```mermaid
flowchart LR
    subgraph Staff["Clinic staff (browser)"]
        R[Receptionist]
        M[Clinic manager]
        P[Provider]
        A[Admin]
    end
    subgraph Web["React SPA :5173"]
        UI["lifecare/ pages<br/>MUI + Recharts"]
        AC["api/client.js<br/>axios, withCredentials"]
    end
    subgraph API["Express API :5001 /api/v1"]
        MW["cors, json, cookie-parser<br/>authenticate, authorize, clinic scope, zod"]
        RT["Routers per module"]
        SV["Services<br/>slots, booking, conflicts,<br/>reminders, kpi, scenarioEngine"]
        JB["node-cron jobs<br/>reminders (1 min), no-show suggestions (5 min)"]
    end
    DB[("MongoDB Atlas<br/>database: lifecare")]
    PY["analysis/scenario_check.py<br/>(pandas)"]

    R & M & P & A --> UI
    UI --> AC
    AC -- "HTTPS/JSON + httpOnly cookie lc_token<br/>(CRA dev proxy /api -> :5001)" --> MW
    MW --> RT --> SV --> DB
    JB --> SV
    RT -- "GET /analytics/export.csv" --> PY
```

Patients never sign in. There are no outbound integrations: reminders and password-reset emails are simulated and recorded in the database or the API log.

## 2. Components

### 2.1 Web app (`frontend/src`)

| Part | Responsibility |
|---|---|
| `index.js`, `App.js` | Entry point and the route table. Every protected route is wrapped in `<RequireAuth roles={[...]}>`. |
| `lifecare/api/client.js` | axios wrapper. Base `/api/v1`, `withCredentials: true`. Resolves to the JSON body; rejects with `ApiError {status, code, message, fields}` so forms can show field errors. |
| `lifecare/auth/` | `AuthProvider` / `useAuth()` (current user from `GET /auth/me`), `RequireAuth`, `homePathFor(role)`. |
| `lifecare/layout/` | `AppShell` (drawer navigation filtered by role, top bar, clinic chip, user menu). |
| `lifecare/components/` | Shared UI: page header, status chip, KPI card, clinic select, empty state, error alert, confirm dialog, appointment table, and the appointment dialogs (book, reschedule, cancel, outcome actions). |
| `lifecare/pages/<area>/` | One page per route: `auth`, `profile`, `admin`, `reception`, `appointments`, `patients`, `provider`, `manager`. |

UI hiding is a convenience only. Every permission is enforced again by the API.

### 2.2 API (`backend/`)

| Layer | Files | Responsibility |
|---|---|---|
| Entry | `server.js` | Load env, connect to MongoDB, build the app, listen on `PORT` (5001), start jobs. |
| App | `src/app.js` | CORS (only the web origin, credentials on), JSON body limit 200 kB, cookie parser, mounts every router under `/api/v1`, 404 and error handlers. |
| Config | `src/config/env.js` | Reads `backend/.env`. Refuses to start without `MONGO_URI` and `JWT_SECRET`. No fallback secrets outside tests. |
| Middleware | `src/middleware/auth.js`, `validate.js`, `errors.js` | Authentication, role authorisation, clinic scope, zod validation, consistent error bodies. |
| Modules | `src/modules/<area>/*.routes.js` | One Express router per area (see 2.3). |
| Services | `src/services/*.js` | Business rules shared by routers and jobs. |
| Jobs | `src/jobs/*.js` | node-cron jobs started by `server.js` unless `LIFECARE_ENABLE_JOBS=false` or `NODE_ENV=test`. |
| Models | `src/models/index.js` | All Mongoose schemas, enums and indexes ([DATA_DICTIONARY.md](DATA_DICTIONARY.md)). |
| Utils | `src/utils/audit.js`, `time.js` | Audit and status-history writers; local-time helpers (5-minute ticks, `YYYY-MM-DD` days, `HH:MM` times). |
| Seed | `seed/seed.js` | Repeatable fictional data with a fixed random seed. |

### 2.3 Modules

```mermaid
flowchart TB
    subgraph public["Public"]
        health["/health"]
        auth["/auth"]
    end
    subgraph admin["Administration"]
        users["/users"]
        clinics["/clinics"]
        services["/services"]
        reasons["/cancellation-reasons"]
        policies["/policies"]
        audit["/audit"]
    end
    subgraph sched["Availability and scheduling"]
        providers["/providers"]
        rosters["/rosters (+ /exceptions)"]
        availability["/availability"]
    end
    subgraph booking["Booking and outcomes"]
        patients["/patients"]
        appts["/appointments"]
        outcomes["/appointments/:id/check-in|seen|attend|no-show"]
        unmet["/unmet-requests"]
        sessions["/provider/sessions"]
        reminders["/reminders"]
    end
    subgraph mgmt["Decision support"]
        dashboard["/dashboard/operational"]
        analytics["/analytics"]
        scenarios["/scenarios"]
    end

    slots(["services/slots.js"])
    conflicts(["services/conflicts.js"])
    bookingSvc(["services/booking.js"])
    remSvc(["services/reminders.js"])
    kpi(["services/kpi.js"])
    engine(["services/scenarioEngine.js"])
    policy(["services/policy.js"])
    dto(["services/appointmentDto.js"])

    availability --> slots
    appts --> bookingSvc --> slots
    bookingSvc --> remSvc
    rosters --> conflicts
    slots --> policy
    remSvc --> policy
    dashboard --> kpi
    analytics --> kpi
    scenarios --> engine --> kpi
    appts & outcomes & dashboard & analytics --> dto
```

| Module | Brief module | Main rules |
|---|---|---|
| auth, users | Administration | Staff accounts only; admin-managed. Lockout after 5 failed sign-ins (15 min). Passwords hashed with bcrypt. |
| clinics, services, cancellation-reasons, policies | Administration / configuration | Opening hours per weekday, services offered per clinic, durations 5-240 min, global policy plus per-clinic overrides. |
| providers, rosters, availability | Availability and scheduling | Weekly roster templates with breaks and effective dates; leave/blocked exceptions; 5-minute slot grid; capacity per day. |
| patients, appointments, unmet-requests | Appointment booking | Fictional patient references (`PT-1234`); booking validated against roster, opening hours, breaks, exceptions, horizon and grid; double-booking blocked in a transaction. |
| outcomes | Attendance and outcomes | State machine; timestamped history; "attended" before start requires an override reason. |
| reminders | Reminder workflow | Simulated queue; statuses `queued`, `sent_simulated`, `failed`, `cancelled`. |
| provider/sessions | Provider view | Own sessions; patient shown as reference code and alias only. |
| dashboard | Operational dashboard | Today's counts, expected demand, capacity, cancellations, follow-ups, by-hour load. |
| analytics | Management analytics | KPIs with explicit numerator and denominator, filters, trend, breakdown, compare, drill-down, CSV. |
| scenarios | Capacity planning | What-if estimates against a baseline; overbooking simulation only. |
| audit | Audit | Append-only audit log with filters. |

## 3. Authentication flow

```mermaid
sequenceDiagram
    autonumber
    actor U as Staff user
    participant W as React SPA
    participant A as API /api/v1
    participant D as MongoDB

    U->>W: email + password
    W->>A: POST /auth/login
    A->>A: rate limit (20/min per IP), zod validation
    A->>D: find user (+passwordHash)
    alt unknown email / wrong password
        A->>D: failedLoginCount++ (lock 15 min after 5), audit auth.login_failed
        A-->>W: 401 UNAUTHENTICATED
    else inactive / locked
        A-->>W: 403 ACCOUNT_INACTIVE / 423 ACCOUNT_LOCKED
    else ok
        A->>D: reset counters, lastLoginAt, audit auth.login
        A-->>W: 200 {data: User} + Set-Cookie lc_token (httpOnly, SameSite=Lax, 8 h, Secure in production)
    end
    W->>A: GET /auth/me (cookie sent automatically)
    A->>A: authenticate: verify JWT (sub, role), load active user
    A-->>W: {data: User} -> route to role home
    W->>A: any /api/v1 call
    A->>A: authenticate -> authorize(roles) -> assertClinicAccess / clinicScopeFilter
    alt not allowed
        A->>D: audit access.denied (outcome denied)
        A-->>W: 403 FORBIDDEN
    end
```

- The token is a JWT signed with `JWT_SECRET` (payload `sub`, `role`, 8-hour expiry) and is stored in the httpOnly cookie `lc_token`, so page scripts cannot read it. `Authorization: Bearer <token>` is also accepted (used by tests and API clients).
- `authenticate` reloads the user on every request, so a deactivated account loses access immediately.
- `POST /auth/logout` clears the cookie. Password reset uses a random token stored as a SHA-256 hash with a 30-minute expiry; the link is written to the API log (simulated email) and, outside production, returned as `devResetUrl`.

## 4. Authorisation: roles and clinic scope

Two checks run on every protected route, on the server:

1. **Role** - `authorize(...roles)` with the role groups `staff`, `frontDesk` (Admin, ClinicManager, Receptionist), `management` (Admin, ClinicManager) and `admin`.
2. **Clinic scope** - every non-admin user has `clinicIds`. List endpoints add `clinicScopeFilter(user)` to the query; single-record and write endpoints call `assertClinicAccess(req, clinicId)`. Providers are further limited to their own `providerId`.

Every denial writes an `access.denied` audit row with the method, path and reason. The full matrix is in [RBAC_MATRIX.md](RBAC_MATRIX.md).

## 5. Double-booking protection

The brief requires that a provider is never allocated to overlapping appointments, including under concurrent booking attempts. LifeCare uses three layers.

```mermaid
sequenceDiagram
    autonumber
    participant W1 as Receptionist 1
    participant W2 as Receptionist 2
    participant A as API (booking service)
    participant D as MongoDB (replica set)

    par same slot, same moment
        W1->>A: POST /appointments {provider, 10:00, 15 min}
    and
        W2->>A: POST /appointments {provider, 10:00, 15 min}
    end
    A->>A: Layer 1: validateSlot (roster, hours, breaks, exceptions, horizon, 5-min grid, service offered) -> else 422 INVALID_SLOT
    A->>D: Layer 2: startTransaction()
    A->>D: insert Appointment
    A->>D: insert SlotLock {providerId, tick} for 10:00, 10:05, 10:10
    A->>D: insert AppointmentEvent (null -> booked)
    Note over D: Layer 3: unique index (providerId, tick)<br/>only one transaction can own a tick
    D-->>A: request 1 commits
    D-->>A: request 2: E11000 duplicate key / WriteConflict -> abort
    A->>D: after commit: queue reminders, audit appointment.create
    A-->>W1: 201 Created (DTO)
    A-->>W2: 409 SLOT_TAKEN (nothing written)
```

- **Layer 1, validation.** `services/slots.js#validateSlot` rejects a slot that is in the past, beyond the booking horizon, outside opening hours or the roster, inside a break or exception, off the 5-minute grid, for a service the provider or clinic does not offer, or for a provider not assigned to the clinic (422 `INVALID_SLOT` with a human message).
- **Layer 2, transaction.** The appointment, its slot locks and its first status event are written in one MongoDB transaction. Either all are written or none. Simulated reminders are queued right after the commit (a reminder failure never undoes a booking), then the audit row is written.
- **Layer 3, unique index.** `SlotLock` holds one row per provider per 5-minute tick covered by an active appointment, with a unique index on `(providerId, tick)`. Two overlapping bookings always share at least one tick, so the second insert fails with a duplicate-key error or a transaction write conflict, and the API returns 409 `SLOT_TAKEN`.
- Cancelling (to `cancelled` or `late_cancelled`) releases the locks in the same transaction as the status change. Rescheduling writes the new appointment and its locks and marks the old one `rescheduled` in one transaction. Outcome changes use a conditional update on the expected status, so two staff changing the same appointment at once get 409 `CONFLICT` instead of a lost update.
- Appointment reference codes (`AP-000123`) come from an atomic counter in the raw collection `lc_counters`.
- Acceptance test: 20 parallel requests for one slot give exactly one 201 and nineteen 409s, and exactly one appointment and one set of locks exist afterwards (`backend/tests/concurrency.test.js`).

## 6. Appointment lifecycle

```mermaid
stateDiagram-v2
    [*] --> booked: POST /appointments
    booked --> checked_in: check-in (arrivedAt)
    booked --> attended: attend (override reason if before start)
    checked_in --> attended: attend (seenAt optional)
    checked_in --> checked_in: seen (seenAt)
    booked --> no_show: no-show (only after start)
    booked --> cancelled: cancel (outside late window)
    booked --> late_cancelled: cancel (inside late window)
    checked_in --> cancelled: cancel (outside late window)
    checked_in --> late_cancelled: cancel (inside late window)
    booked --> rescheduled: reschedule (new booked appointment linked)
    attended --> [*]
    cancelled --> [*]
    late_cancelled --> [*]
    no_show --> [*]
    rescheduled --> [*]
```

Every transition writes an `AppointmentEvent` (from, to, actor, role, reason, time) and an audit row. Invalid transitions return 422 `INVALID_TRANSITION`. Rules in the code: check-in and no-show need `booked`; seen needs `checked_in` (status stays `checked_in`, `seenAt` is set); attended needs `booked` or `checked_in`; cancel needs `booked` or `checked_in` and becomes `late_cancelled` when fewer than `lateCancelWindowHours` (clinic policy) remain before the start; reschedule needs `booked`. "Attended" before the scheduled start without a reason returns 422 `OVERRIDE_REQUIRED`; with a reason it is allowed and the reason is stored and audited. Cancellations and no-shows are separate statuses and are never mixed in KPIs.

## 7. Roster changes and reassignment

When a roster template or exception changes, `services/conflicts.js#flagConflicts` finds future `booked` / `checked_in` appointments that no longer fit. Each one gets `needsReassignment = true`, a reason, an `AppointmentEvent` with the same status and reason `flagged_for_reassignment`, and an audit row. Appointments are never deleted. The API response includes `conflicts: {flagged, appointmentIds}` and the operational dashboard lists them under follow-ups. Rescheduling clears the flag.

## 8. Background jobs

| Job | Schedule | Does |
|---|---|---|
| Reminder job (`jobs/reminderJob.js`) | every minute | `processDueReminders(now)`: takes `queued` reminders whose `scheduledFor` has passed, marks them `sent_simulated` (or `failed` with a reason), increments `attempts`, and sets `appointment.reminderCoverage = true` on success. Reminders whose appointment has already started or is no longer booked/checked in are cancelled, never sent. Nothing leaves the system. |
| No-show suggestion job (`jobs/noShowJob.js`) | every 5 minutes | Logs `booked` appointments past start + grace minutes as no-show suggestions. Staff confirm; the job never changes a status. |

Reminders are created at booking time from the effective policy (`reminderOffsetsHours`, default 48 h and 24 h before start; channel from the patient's preference; only for opted-in patients). An offset that is already in the past at booking time is recorded as `cancelled` ("booked inside reminder window"). Queued reminders are cancelled when the appointment is cancelled or rescheduled. Managers can run the queue on demand (`POST /reminders/run`); front-desk staff can retry a failed reminder.

## 9. KPI service shared by dashboard, analytics and scenarios

`services/kpi.js` is the single implementation of the KPI definitions. The operational dashboard, the analytics endpoints (KPIs, trend, breakdown, compare, drill-down, CSV export) and the scenario engine all call it, so the same filter always gives the same number on every screen. Definitions, numerators, denominators and exclusions are in [KPI_DEFINITIONS.md](KPI_DEFINITIONS.md).

```mermaid
flowchart LR
    F["filters: clinicIds, serviceId, providerId,<br/>weekday, leadTimeBand, from, to"] --> K["kpi.computeKpis()"]
    C["kpi.computeCapacityMinutes()<br/>rostered - breaks - exceptions"] --> K
    K --> D1["/dashboard/operational"]
    K --> D2["/analytics/kpis, trend, breakdown, compare, drilldown, export.csv"]
    K --> D3["scenarioEngine.runScenario(): baseline"]
    D3 --> D4["assumptions applied -> results + deltas<br/>label: Estimate - not a verified clinical improvement."]
```

## 10. Errors and validation

- Request bodies and query strings are validated with zod (`validate(schema, "body"|"query")`). Failures return 400 `VALIDATION_ERROR` with `fields` for the form.
- Error body everywhere: `{ "error": { "code", "message", "fields?" } }`. Codes: 400 `VALIDATION_ERROR`, 401 `UNAUTHENTICATED`, 403 `FORBIDDEN`, 404 `NOT_FOUND`, 409 `SLOT_TAKEN` / `CONFLICT` / `DUPLICATE`, 422 `INVALID_SLOT` / `INVALID_TRANSITION` / `OVERRIDE_REQUIRED`, 423 `ACCOUNT_LOCKED`, 429 `RATE_LIMITED`.
- In production, 500 messages are generic; details go to the server log only.

## 11. Design decisions

| Decision | Choice | Reason |
|---|---|---|
| Architecture | Modular monolith: one Express API, one SPA | Small team, one deployable, simple local demo. Modules are separated by folder and talk through services, so they can be split later. |
| API style | REST, JSON, versioned under `/api/v1` | Brief asks for a REST API; versioning allows change without breaking the web app. |
| Session | JWT in an httpOnly, SameSite=Lax cookie | Token not readable by page scripts (XSS); cookie sent automatically; CSRF risk reduced by SameSite=Lax and a single allowed CORS origin. |
| Authorisation | Server-side role + clinic scope on every route, denials audited | Brief: "enforced on the server, not just in the interface". |
| Time model | 5-minute tick grid, server local time zone | Makes slot locks finite and comparable; matches typical clinic booking granularity. |
| Double-booking | Validation + transaction + unique `SlotLock` index | See section 5 and the MongoDB discussion below. |
| Audit | Append-only `AuditEvent` collection; appointment history in `AppointmentEvent` | Brief: log significant booking and configuration changes; keep a timestamped status history. |
| Reminders | Simulated queue with statuses | Brief: track reminder status without messaging real patients. |
| Analytics | One KPI service; Recharts in the UI; CSV export; pandas re-check | Same definitions on every screen; reproducible outside the app. |
| Scenarios | Deterministic estimates from a baseline period | Reproducible and explainable; labelled as estimates; overbooking simulated only. |
| UI | React + MUI | Existing team skills; accessible components; responsive from 360 px. |

### Why MongoDB

The brief recommends PostgreSQL or MySQL with migrations and referential constraints, and accepts alternatives when the team explains them. The scope plan (`docs/LIFECARE_SCOPE_PLAN.md`, section 3) set out two options. The team chose **Option B: keep MongoDB** because:

- The team already ran MongoDB Atlas and Mongoose for the earlier codebase; there was no time budget to migrate data access, tests and seed to Prisma/PostgreSQL as well as build every module.
- Atlas gives a managed replica set, so multi-document ACID transactions are available for booking.
- Mongoose schemas give typed fields, enums, required fields, ranges and regex checks at the application boundary, and zod validates every request before it reaches the database.
- The analytics workload is aggregation over one main collection (`appointments`), which MongoDB aggregation pipelines handle well at demo scale.

What MongoDB gives up compared with PostgreSQL, and how LifeCare compensates:

| PostgreSQL feature | Gap in MongoDB | LifeCare mitigation |
|---|---|---|
| Exclusion constraint `EXCLUDE USING gist (provider_id WITH =, tstzrange(start_at, end_at) WITH &&)` on active appointments | No range-overlap constraint | One `SlotLock` row per 5-minute tick with a unique `(providerId, tick)` index, written in the booking transaction. Works because all times are on the 5-minute grid. A write that bypasses the booking service (for example a manual database edit) is not protected. |
| Foreign keys with `ON DELETE RESTRICT` | No referential integrity in the database | References are `ObjectId` with `ref`; routes check that referenced records exist and are in scope; nothing is hard-deleted (soft delete with `isActive`, or status changes). |
| `CHECK` constraints | Partly | Mongoose validators (enums, min/max, regex, `endAt > startAt` pre-validate hook) plus zod. These run in the application, not the database. |
| Migrations | No schema migrations | The schema lives in `src/models/index.js`; `syncIndexes()` builds indexes; the seed is repeatable. Changes are additive. |
| SQL views for KPIs | No views | One KPI service (`services/kpi.js`) with aggregation pipelines, used by every screen; `analysis/scenario_check.py` re-computes the KPIs from the CSV export to check them. |

The data model is relational in shape (every entity in the brief's list has its own collection with references), so a later move to PostgreSQL is a mechanical mapping: see [DATA_DICTIONARY.md](DATA_DICTIONARY.md).

## 12. Deployment and performance notes

- Demo deployment: one API process and the CRA dev server (or a static build served by any web server) against Atlas.
- Container option: `docker-compose.yml` runs a single-node MongoDB 7 replica set, the API (`backend/Dockerfile`) and the web app as a static build behind nginx (`frontend/Dockerfile`, `frontend/nginx.conf`), with a one-off `seed` profile. A GitHub Actions workflow (`.github/workflows/ci.yml`) runs the checks. Both are untested locally (no Docker on the dev Mac); see [DOCKER.md](DOCKER.md).
- Proposed targets (scope plan 6.3): booking p95 < 300 ms at 50 concurrent users; KPI queries p95 < 1 s on about 50k appointments. Supporting indexes: `appointments (clinicId, startAt)`, `(providerId, startAt)`, `(status, startAt)`, `(patientId, startAt)`. Measured results are in [TEST_RESULTS.md](TEST_RESULTS.md).
- Scale-out caveats: the login rate limit and the cron jobs are per process. With several API instances, move the rate limit to a shared store and run the jobs in one instance only.
