# LifeCare: test plan and results

Run date: 2026-11-20 (Asia/Dhaka, UTC+6). Branch: `lifecare/scope-cleanup`. Owner: QA lead.
Data: fictional only. The automated tests use a local MongoDB replica set (`mongodb://127.0.0.1:27018`, one throw-away database per test file). Browser QA and live timings use the seeded demo database `lifecare` on MongoDB Atlas.

## 1. Summary

| Area | Method | Result |
|---|---|---|
| Unit | node:test against pure services (slot validation, roster rules, KPI maths, scenario engine, reminders) | Pass |
| Integration | node:test + supertest against the real Express app and MongoDB (transactions on) | Pass |
| Role access (RBAC) | `tests/rbac.test.js` plus RBAC cases in each module's tests | Pass |
| Data validation | 400 `VALIDATION_ERROR` with field errors, 422 `INVALID_SLOT` / `INVALID_TRANSITION` / `OVERRIDE_REQUIRED` | Pass |
| Concurrency | `tests/concurrency.test.js` (20 parallel bookings) and `booking.test.js` | Pass: exactly 1 x 201, 19 x 409 `SLOT_TAKEN` |
| Acceptance scenarios 1-6 | `tests/acceptance.test.js`, end to end through the API | 7/7 pass |
| Usability | Browser walkthrough of each demo role (Playwright), 360 px check, empty and error states | Pass, 1 low-severity copy issue (fixed by F2) |
| Performance | `scripts/perf-check.mjs` (local and live Atlas) | Within targets locally; Atlas M0 latency noted |

**Backend suite: `npm test` 140 tests, 140 pass, 0 fail** (16 files, about 35 s; re-run 2026-11-20 after the notifications release). See section 3 for the per-file breakdown.

## 2. How to run

```bash
# All backend tests (local replica set on 27018; never touches Atlas)
cd backend && npm test
# One file, isolated DB names (lifecare_test_<tag>_<file>)
cd backend && TEST_DB_TAG=qa NODE_ENV=test node --test tests/acceptance.test.js
# Performance check: local isolated DB (inserts ~3,000 historic appointments, times reads and bookings)
cd backend && TEST_DB_TAG=qa NODE_ENV=test node ../scripts/perf-check.mjs
# Performance check: read-only against a running API with the seeded demo DB
node scripts/perf-check.mjs live http://localhost:5001
```

Run `npm run seed` in backend shortly before a demo; today's appointments are generated relative to the current time.

## 3. Automated results by file

| File | Tests | Focus |
|---|---:|---|
| acceptance.test.js | 7 | Brief acceptance scenarios 1-6 plus the "no attended before start without override" rule |
| analytics.test.js | 14 | KPI values with exact numerators/denominators, filters, compare, trend, breakdown, drill-down, CSV, dashboard, KPI query < 1 s on ~20k appointments |
| audit.test.js | 5 | Audit read access by role, filters, clinic scope, no write routes |
| auth.test.js | 7 | Login validation, cookie session, profile, change/forgot/reset password |
| booking.test.js | 13 | Booking happy path, validation, invalid slot, duplicate and overlap 409, 10 parallel bookings, unique-index final guard, reschedule, cancel / late cancel, scope |
| concurrency.test.js | 5 | 20 parallel bookings, DB consistency after the race, mixed-duration overlap, adjacent slot allowed |
| masterdata.test.js | 10 | Clinics, services, cancellation reasons, global and clinic policies with validation and audit |
| outcomes.test.js | 7 | Check-in, seen, attend override, no-show timing, concurrent check-in, provider sessions privacy |
| patients.test.js | 6 | Patient refs, duplicates, validation, Provider 403, search, scoped history |
| rbac.test.js | 12 | 401 without session, 403 by role, 403 + `access.denied` audit for another clinic |
| reminders.test.js | 8 | Simulated reminder queue, offsets, transaction rollback, jobs |
| rosters.test.js | 8 | Roster validation, overlaps, leave/blocked time flags appointments (never deletes), delete clears flags |
| scenarios.test.js | 6 | Scenario engine effects, labels, validation, save/list/read, baseline equals KPI |
| slots.test.js | 13 | Every invalid-slot reason (past, closed, outside hours, break, grid, horizon, not offered, leave) and free-slot search |
| users.test.js | 9 | Admin user management, role + clinic rules, deactivate/activate, reset password |
| notifications.test.js | 10 | Welcome email + single-use set-password link, provider-only booking alerts, patient copy simulated, own-notifications isolation, clinic-scoped routing, Admin-only endpoints, personal preferences, batch reassignment alert, SMTP path (reserved domains skipped, redirect, link redaction, patient guard), retry/backoff/422 |
| **Total** | **140** | **140 pass** |

### 3.1 Acceptance scenarios (tests/acceptance.test.js)

| # | Scenario (brief) | What the test proves | Result |
|---|---|---|---|
| 1 | Receptionist books an available slot, then a duplicate is rejected without corrupting data | Free slot from `/availability/slots` -> 201 with full DTO; same request -> 409; other patient same slot -> 409 `SLOT_TAKEN`; exactly 1 appointment row, 3 slot locks (15 min), creation event and audit row; slot disappears from free slots | Pass |
| 2 | Provider changes availability; conflicting future appointments are flagged, not deleted | Provider posts leave via `POST /rosters/exceptions`; response lists the clashing appointment; it stays `booked` with `needsReassignment=true` + reason + `flagged_for_reassignment` event; an appointment outside the leave is untouched; booking into the leave -> 422; reschedule clears the flag and links old/new | Pass |
| 3 | Appointment becomes a no-show; dashboard and history agree | Dashboard counts before/after: `no_show` +1, `booked` -1, total unchanged; `/appointments/:id/events` ends `booked -> no_show` with actor name and equals the stored history; second no-show -> 422 `INVALID_TRANSITION` | Pass |
| - | Business rule: no attended before start without documented override | Early attend -> 422 `OVERRIDE_REQUIRED`; early no-show -> 422; attend with reason -> 200, reason stored and audited | Pass |
| 4 | Manager compares two clinics with the same definitions | `/analytics/compare` A vs B: no-show 1/4 and 1/2 (cancellations excluded), attended minutes 45 and 15, identical available minutes for identical rosters; each side equals `/analytics/kpis` for that clinic; both clinics together 2/6; compare returns the published definitions | Pass |
| 5 | Reminder-policy scenario produces a traceable comparison against baseline | Preview at 0 % vs 90 % coverage: same baseline, different results, label "Estimate - not a verified clinical improvement."; save stores name, assumptions, baseline, results, label, createdBy, clinic; read-back identical; audited; overbooking marked "Simulation only" | Pass |
| 6 | Unauthorised user edits another clinic's appointment; denied and logged | Clinic-B receptionist: reschedule, cancel, check-in -> 403; appointment unchanged, nothing created; one `access.denied` / `denied` audit row per attempt; visible in admin `GET /audit` | Pass |

### 3.2 Role access (tests/rbac.test.js)

- No cookie -> 401 `UNAUTHENTICATED` on 11 protected routes; tampered bearer token and garbage cookie -> 401.
- Provider -> 403 on `GET/POST /patients`, `GET /users`, `GET /analytics/kpis`, each writing an `access.denied` audit row; Provider cannot add leave for another provider.
- Receptionist -> 403 on `GET/POST /users`, `GET /scenarios`, `POST /scenarios/preview`, `PUT /policies/global`; global policy and user table unchanged.
- Clinic manager of clinic A -> 403 on clinic B analytics.
- Clinic-B receptionist -> 403 to view, cancel, check in or reschedule a clinic-A appointment, with an `access.denied` audit row (actor + clinic); list endpoint never returns clinic-A rows.
- Provider session view never contains patient contact details (refCode + alias only).
- Positive controls (Admin `/users`, Receptionist `/patients`, Manager own-clinic KPIs) return 200, so the 403s are real role checks, not missing routes.

### 3.3 Concurrency (tests/concurrency.test.js)

The test starts one HTTP server and sends 20 simultaneous `POST /appointments` for the same provider and 10:00 slot (20 different patients, Bearer auth):

- Result: **1 x 201, 19 x 409 `SLOT_TAKEN`**, no 500s.
- DB after the race: exactly 1 appointment row for the slot, 3 slot locks (5-minute ticks 10:00/10:05/10:10) all pointing at the winner, no reminders or status events for the rolled-back attempts.
- 30-minute service starting 15 minutes earlier (overlap) -> 409; still 1 active appointment and 3 locks (no partial locks).
- Adjacent 10:15 booking -> 201 (guard is not over-greedy).
- 5 parallel overlapping bookings with mixed durations -> only 201/409, no two active appointments overlap, lock count equals the ticks of the active appointments.

Mechanism: `validateSlot` pre-check, then a MongoDB transaction writing the appointment and one `SlotLock` per 5-minute tick under a unique `(providerId, tick)` index; duplicate key or write conflict -> 409 `SLOT_TAKEN`.

## 4. Performance (scripts/perf-check.mjs)

Local check: in-process API, local replica set, 3,072 historic appointments over 90 days, 50 sequential then 20 concurrent requests.

| Request | Sequential p50 | Sequential p95 | 20 concurrent p50 | 20 concurrent p95 | Status |
|---|---:|---:|---:|---:|---|
| GET /analytics/kpis (90 days) | 10.0 ms | 12.5 ms | 52.4 ms | 68.0 ms | 70 x 200 |
| GET /dashboard/operational | 3.2 ms | 5.2 ms | 50.3 ms | 51.8 ms | 70 x 200 |
| POST /appointments (distinct slots, transaction + locks + reminders) | 25.2 ms | 54.3 ms | 68.7 ms | 73.1 ms | 70 x 201 |

`analytics.test.js` also checks that KPIs on about 20,000 appointments return in under 1 s.

Live read-only check: API on this laptop against the seeded Atlas M0 database (17,411 appointments), with other agents using the server at the same time. Baseline round trip to Atlas is about 120 ms per query (`GET /auth/me` = 0.12 s).

| Request | Sequential p50 | Sequential p95 | 20 concurrent p50 | 20 concurrent p95 |
|---|---:|---:|---:|---:|
| GET /analytics/kpis (90 days, Hillview) | 759 ms | 2,024 ms | 1,367 ms | 2,558 ms |
| GET /dashboard/operational (today) | 654 ms | 1,372 ms | 2,853 ms | 3,962 ms |

Interpretation: application time is small (local numbers). Live latency comes from several sequential round trips to a shared free-tier Atlas cluster in another region. Expected performance for the demo: interactive pages load in under 1 s typically and in about 2-4 s under 20 simultaneous users on M0. For production, use a paid cluster in the same region as the API and add a short cache for 90-day KPIs.

## 5. Browser QA (usability, per role)

Tool: Playwright (Chromium) at http://localhost:5173, API on :5001, seeded Atlas data, 1280 x 800 unless stated. Each role signed in, checked the landing page and role navigation, did its core task, opened the profile page and signed out. Screenshots: `docs/lifecare/screenshots/`.

| Role (account) | Landing + nav | Core task checked | Result |
|---|---|---|---|
| Receptionist (reception@lifecare.test) | `/reception` "Today"; nav: Today, Schedule, Book appointment, Patients, Reminders | Booked PT-0002 GP 10:15 via the 4-step wizard (AP-017418, simulated reminders queued); detail page with status history; cancel dialog requires a reason, then cancelled (reminders cancelled, history row added); checked in a 09:00 patient (counts updated); "Attended" before start opens the override dialog (button disabled until a reason is entered), then marked attended with the override recorded; schedule day grid, patients, reminders; analytics URL shows an in-app 403 page | Pass |
| Receptionist, other clinic (reception.ng@lifecare.test) | `/reception` for Northgate | Opened a Hillview appointment URL: "This appointment belongs to another clinic"; API returned 403 and the admin audit log shows the `access.denied` row | Pass |
| Provider (provider@lifecare.test) | `/provider` "My sessions"; nav: My sessions, My availability | Sessions show refCode + alias only (no contact details); added a whole-day leave on Thu 26 Nov: "6 future appointments were flagged for reassignment"; removed it: flags cleared (API shows 0 flagged that day) | Pass |
| Clinic manager (manager@lifecare.test) | `/manager` "Operations dashboard"; nav: Management, Front desk, Audit log | Rosters: leave for Dr Ravi Menon (Northgate) Tue 24 Nov -> "14 future appointments ... flagged for reassignment (not deleted)", listed under Northgate follow-ups on `/manager`; removing the leave cleared them (0 to reassign). Clinic setup: opening hours saved (Saturday opened then closed again), clinic policy override saved ("1 override active") and removed ("Using global defaults"). Analytics: weekday, service and lead-time filters update KPIs and URL, drill-down opens the matching appointments. Compare: Hillview vs Northgate side by side; numerators and denominators add up to the all-clinic totals. Scenarios: reminder coverage 64 % -> 90 % preview (no-show 8.5 % -> 7.3 %, label shown), saved and listed | Pass |
| Admin (admin@lifecare.test) | `/admin/users` "Users"; full nav | Create user: empty submit shows field messages; created "Quinn QA Reception" (Receptionist, Northgate), new account can sign in (200). Audit log filtered to `access.denied` shows the cross-clinic attempt. Sweep of 16 routes: 0 failed API calls, 0 console errors | Pass |

Additional checks:
- Sign-out from the account menu works for all 5 roles; wrong-role URLs show an in-app 403 page with a link home.
- 360 px width: no horizontal page scroll on `/reception`, `/reception/book`, `/manager`, `/manager/analytics`, `/admin/users`, appointment detail.
- Fictional-data banners and "Simulated only" labels are present on booking, patients, reminders and scenarios pages.

## 6. Known issues and notes

| # | Issue | Severity | Owner | Status |
|---|---|---|---|---|
| 1 | Reception "Up next" panel said "No more appointments waiting today" when nothing starts in the next 2 hours, although later bookings exist (API window is 2 h) | Low (copy) | F2 | Fixed and re-verified in the browser: "Nothing starting in the next 2 hours. Next: 09:00." |
| 2 | Scenario baseline utilisation (58.5 %, modelled) differed from Analytics utilisation (55.7 %) for the same period | Low | B6 | Fixed: baseline now uses the measured KPI (0.5568 both); modelled value kept as `modelledUtilisation`; test added |
| 3 | During `node --watch` restarts the CRA proxy returns 500 for a few seconds ("Server unreachable") | Dev only | - | Not present with `scripts/start-lifecare.sh` (no watch) |
| 4 | Known limitation: the demo database is a shared free-tier Atlas M0 cluster in another region. Each query costs about 120 ms round trip, so the live dashboard p95 is about 4 s at 20 concurrent requests (KPIs p50 759 ms sequential). The local numbers in section 4 (KPIs p95 12.5 ms, booking p95 54 ms) are the reference for application performance. | Limitation | - | Documented in section 4; production would use a same-region paid cluster |
| 5 | After removing a leave, the dashboard needed one refresh (a few seconds) to show cleared flags | Info | - | Flags cleared correctly in the API |
| 6 | "Save opening hours" stays disabled until something changes (no unchanged save) | By design | - | - |
| 7 | QA and agent smoke tests left demo records (test bookings, one saved scenario with a misleading name, a QA user) | Info | QA | Cleared by the final reseed at 03:23 (74.7 s): Appointment 17,411, AppointmentEvent 34,117, Reminder 10,285, SlotLock 2,850, Patient 600, UnmetRequest 150, RosterTemplate 27, RosterException 8, Provider 9, Clinic 3, Service 5, CancellationReason 6, Policy 2, User 6, AuditEvent 13, Scenario 0. Afterwards all 6 demo logins returned 200, the QA user was gone (401), and the reception dashboard returned 200 (Hillview, 21 appointments today). |
| 8 | One full-suite run at 03:19, while other agents were also running tests and editing code, showed 2 transient failures: `patients.test.js` "validation -> 400" got 401, and `rosters.test.js` "providers: list scoped..." got 501. Both passed when rerun in isolation and in 2 later clean full runs (130/130 each). Cause not confirmed: no 501 source exists in `backend/src`, and the 401 fits a test database being dropped mid-run. | Test infra | QA | Not reproduced. Use a unique `TEST_DB_TAG` per person or CI job. Rerun once before treating a single failure as a regression. |

## 7. Files

- Tests: `backend/tests/rbac.test.js`, `backend/tests/concurrency.test.js`, `backend/tests/acceptance.test.js`
- Scripts: `scripts/start-lifecare.sh`, `scripts/stop-lifecare.sh`, `scripts/perf-check.mjs`
- Screenshots: `docs/lifecare/screenshots/*.png`

## Session 2 (2026-11-20, about 07:30-07:55): notifications and UI refresh

- **Backend:** 140/140 pass (adds `notifications.test.js`). Production build `CI=true npm run build` compiles with warnings treated as errors.
- **Browser QA on the live app (Atlas data, new UI):**
  - Admin creates a user with the password left blank. The welcome email appears in the email log, the set-password link works once, and the new receptionist signs in and lands on Today.
  - The new user's bell shows 2 unread and the Notifications page lists them. A preference toggled in My profile saves.
  - Reception booking: stepper booking (AP-017423), reschedule to a new slot (AP-017424), cancel with a reason, check-in from the queue, and "attended" before start with an override reason. The top-bar search "Search patients for Akter" opens /patients?q=Akter with results.
  - Provider bell shows "New appointment" right after reception books for that provider.
  - Manager: scenario preview (label shown) and save; analytics "View records" drill-down; CSV download (200, text/csv, 2,435 lines); add and remove leave.
  - Admin: the routing grid saves (manager in-app for "Appointment booked" turned on) and resets to defaults. The email log shows the patient copy as "Simulated - never sent".
  - Phone width (390 px): no horizontal scroll.
- **Not verified:** real SMTP delivery. It only ran against a fake transport in tests, because no SMTP credentials are configured.
- **Clean-up:** the QA records were cleared by a reseed afterwards.
