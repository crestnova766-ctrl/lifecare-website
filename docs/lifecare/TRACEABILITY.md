# LifeCare requirements traceability matrix

Links each SRS requirement ID to the automated tests that check it and their current result.

- **Updated:** Week 5 (rosters, slots and access rules added).
- **Test suite:** `backend/tests/*.test.js`, run with `npm test` against the local test database.
- **Latest result:** 140 tests, all passing.

| ID | Requirement | Verified by | Status |
|---|---|---|---|
| FR-BK-04 | Book only a free, valid slot; overlapping requests are rejected | `slots.test.js`: 13 tests on invalid slots (past, closed day, outside hours, lunch break, 5-minute grid, duration, horizon, provider or service not at clinic, leave) and on free-slot search · `booking.test.js`: "same slot twice -> 409", "overlap with a different duration -> 409" · `acceptance.test.js`: Scenario 1 | Pass |
| FR-BK-07 | A cancellation is classed as cancelled or late-cancelled by policy | `booking.test.js`: "cancel outside the window -> cancelled", "cancel inside the late-cancel window -> late_cancelled" | Pass |
| FR-AT-02 | Distinct attendance outcomes with a timestamped status history | `outcomes.test.js` (7 tests) · `acceptance.test.js`: Scenario 3 and the attended-before-start rule | Pass |
| FR-AV-07 | Future appointments are flagged for reassignment after a roster change | `rosters.test.js`: "shortening a roster flags future appointments and never cancels them", "provider adds own leave (flags appointments)", "blocked time … flags it; delete clears it" · `acceptance.test.js`: Scenario 2 | Pass |
| FR-CP-04 | A capacity scenario is saved and its results are labelled as estimates | `scenarios.test.js` (6 tests) · `acceptance.test.js`: Scenario 5 | Pass |
| NFR-SEC-02 | Users see only data from their assigned clinics; other requests are refused | `rbac.test.js` (12 tests) · `rosters.test.js`: "other clinic 403" · `slots.test.js`: "routes … are clinic scoped" · `acceptance.test.js`: Scenario 6 | Pass |
| NFR-CON-01 | 20 concurrent requests for one slot produce exactly one success | `concurrency.test.js` (5 tests) · `booking.test.js`: "parallel bookings for one slot", "unique SlotLock index is the final guard" | Pass |
| NFR-PRF-01 | Booking completes within 300 ms at the 95th percentile with 50 concurrent users | `scripts/perf-check.mjs` (local check: booking p95 54 ms) · `analytics.test.js`: KPIs on about 20,000 appointments stay under 1 s | Partly verified: 50-user load test planned for Week 9 |
| NFR-USA-02 | Every screen can be used by keyboard with no serious issues in an automated accessibility scan | Accessibility scan (Lighthouse/axe) planned for Week 7 | Not yet tested |
| NFR-DAT-01 | Only fictional, non-clinical data is stored | Data dictionary review (no clinical fields) · `rbac.test.js`: "Provider session view exposes no patient contact details" | Pass |

## Week 5 additions

- Roster rules (`rosters.test.js`, 8 tests) and slot rules (`slots.test.js`, 13 tests), all passing.
- The access rules for rosters and slots are now traced to NFR-SEC-02.
- FR-AV-07 now has automated coverage.
