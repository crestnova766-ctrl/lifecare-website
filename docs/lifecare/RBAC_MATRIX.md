# LifeCare role-permission matrix

Authorisation is enforced by the API on every request (`backend/src/middleware/auth.js`). Hiding menu items in the web app is a convenience only.

## Roles

| Role | Who | Clinic scope |
|---|---|---|
| **Admin** | System administrator | All clinics |
| **ClinicManager** | Clinic manager | Clinics in `user.clinicIds` |
| **Receptionist** | Reception staff | Clinics in `user.clinicIds` |
| **Provider** | Healthcare provider | Own `providerId`; only the clinics they are rostered at |

Role groups used by the routers:

| Group | Roles |
|---|---|
| `staff` | Admin, ClinicManager, Receptionist, Provider |
| `frontDesk` | Admin, ClinicManager, Receptionist |
| `management` | Admin, ClinicManager |
| `admin` | Admin |

## How a request is checked

1. **Authenticated?** `authenticate` reads the `lc_token` cookie (or `Authorization: Bearer`), verifies the JWT and reloads the user. Missing, invalid or expired token, or an inactive account -> **401 UNAUTHENTICATED**. Only `/health` and the public `/auth` endpoints (login, logout, forgot and reset password) skip this.
2. **Right role?** `authorize(...roles)` -> **403 FORBIDDEN** and an audit row `access.denied` (outcome `denied`, with method, path and required roles).
3. **Right clinic?**
   - Lists: `clinicScopeFilter(user)` adds `clinicId in user.clinicIds` to the query, so out-of-scope records are simply not returned. A `clinicId` query parameter outside the user's scope is rejected with 403.
   - Single records and writes: `assertClinicAccess(req, clinicId)` -> **403 FORBIDDEN** ("This record belongs to a clinic outside your assignment") and an audit row `access.denied` with the entity type, entity id, clinic and reason `outside clinic scope`.
4. **Own records only (Provider).** Provider requests are restricted to `user.providerId` (sessions, rosters, exceptions, appointments). Another provider's id -> 403 + audit.

Admin passes every clinic check (`allowedClinicIds(admin) = null`).

## Capability matrix

Legend: **Y** = allowed, all clinics. **S** = allowed within own clinic scope. **O** = own provider records only. **-** = denied (403, audited).

| Capability | Admin | ClinicManager | Receptionist | Provider |
|---|---|---|---|---|
| Sign in, view and edit own profile, change own password | Y | Y | Y | Y |
| Manage staff accounts and roles | Y | - | - | - |
| Create clinics | Y | - | - | - |
| Edit clinic details, opening hours, services offered | Y | S | - | - |
| Create and edit services and durations | Y | Y | - | - |
| Manage cancellation reasons | Y | - | - | - |
| Edit global policy | Y | - | - | - |
| Edit clinic policy override | Y | S | - | - |
| View effective policy | Y | S | S | S |
| View clinics, services, cancellation reasons | Y | S | S | S |
| View providers | Y | S | S | S |
| Create and edit providers | Y | S | - | - |
| View rosters, breaks and exceptions | Y | S | S | O |
| Edit rosters and breaks | Y | S | - | O |
| Add and remove leave / blocked time | Y | S | - | O |
| View free slots and daily capacity | Y | S | S | S |
| Search, create and edit fictional patients (shared registry across clinics; appointment history scoped) | Y | Y | Y | - |
| Book, reschedule, cancel appointments | Y | S | S | - |
| View appointment details | Y | S | S | O (patient refCode + alias only) |
| View appointment status history (`/events`) | Y | S | S | - |
| Check in, mark seen, attended (with override), no-show | Y | S | S | - |
| Record and view unmet requests | Y | S | S | - |
| View own sessions (refCode + alias only) | Y (any provider) | S (any provider in scope) | - | O |
| View reminder queue, retry a failed reminder | Y | S | S | - |
| Run the reminder queue now | Y | S | - | - |
| Operational dashboard | Y | S | S | - |
| Analytics, compare, drill-down, CSV export | Y | S | - | - |
| Capacity scenarios (preview, save, list) | Y | S | - | - |
| Audit log | Y | S (own clinics' rows) | - | - |

## Endpoint matrix

All paths are under `/api/v1`. Roles: A = Admin, M = ClinicManager, R = Receptionist, P = Provider.

| Method | Path | A | M | R | P | Scope rule |
|---|---|---|---|---|---|---|
| GET | `/health` | public | public | public | public | |
| POST | `/auth/login`, `/auth/logout`, `/auth/forgot-password`, `/auth/reset-password/:token` | public | public | public | public | Rate-limited; failed logins audited |
| GET, PATCH | `/auth/me` | Y | Y | Y | Y | Self |
| POST | `/auth/change-password` | Y | Y | Y | Y | Self |
| GET | `/users`, `/users/:id` | Y | - | - | - | |
| POST, PATCH | `/users`, `/users/:id` | Y | - | - | - | Role Provider needs `providerId` |
| POST | `/users/:id/deactivate`, `/activate`, `/reset-password` | Y | - | - | - | Cannot deactivate yourself |
| GET | `/clinics`, `/clinics/:id` | Y | S | S | S | Non-admin: own clinics only |
| POST | `/clinics` | Y | - | - | - | |
| PATCH | `/clinics/:id` | Y | S | - | - | Manager: name, address, phone, openingHours, serviceIds only |
| GET | `/services`, `/services/:id` | Y | Y | Y | Y | `?clinicId` = services offered at that clinic |
| POST, PATCH | `/services`, `/services/:id` | Y | Y | - | - | |
| GET | `/cancellation-reasons` | Y | Y | Y | Y | |
| POST, PATCH | `/cancellation-reasons`, `/:id` | Y | - | - | - | |
| GET | `/policies` | Y | S | - | - | Manager sees own clinics' overrides |
| GET | `/policies/effective?clinicId` | Y | S | S | S | |
| PUT | `/policies/global` | Y | - | - | - | |
| PUT | `/policies/clinic/:clinicId` | Y | S | - | - | |
| GET | `/providers`, `/providers/:id` | Y | S | S | S | Filtered by clinic scope |
| POST, PATCH | `/providers`, `/providers/:id` | Y | S | - | - | |
| GET | `/rosters`, `/rosters/:id` | Y | S | S | O | Read-only for Receptionist; Provider asking for another provider: 403 + audit |
| POST, PATCH, DELETE | `/rosters`, `/rosters/:id` | Y | S | - | O | Conflicts flagged (and cleared when they fit again), never deleted |
| GET | `/rosters/exceptions` | Y | S | S | O | |
| POST | `/rosters/exceptions` | Y | S | - | O | Conflicts flagged |
| DELETE | `/rosters/exceptions/:id` | Y | S | - | O | |
| GET | `/availability/slots`, `/availability/capacity` | Y | S | S | S | Clinic must be in scope |
| GET, POST | `/patients` | Y | Y | Y | - | One shared fictional registry (a patient can visit any clinic) |
| GET, PATCH | `/patients/:id` | Y | Y | Y | - | Appointment history filtered by the user's clinic scope |
| GET | `/appointments` | Y | S | S | O | Provider: own appointments only |
| GET | `/appointments/:id` | Y | S | S | O | `assertClinicAccess`; Provider: own appointments only, patient refCode + alias only, otherwise 403 + audit |
| GET | `/appointments/:id/events` | Y | S | S | - | `assertClinicAccess` |
| POST | `/appointments` | Y | S | S | - | 409 `SLOT_TAKEN`, 422 `INVALID_SLOT` |
| POST | `/appointments/:id/reschedule`, `/cancel` | Y | S | S | - | `assertClinicAccess` |
| POST | `/appointments/:id/check-in`, `/seen`, `/attend`, `/no-show` | Y | S | S | - | `assertClinicAccess`; 422 `INVALID_TRANSITION` / `OVERRIDE_REQUIRED`; 409 `CONFLICT` if the status changed meanwhile |
| GET, POST | `/unmet-requests` | Y | S | S | - | |
| GET | `/provider/sessions` | Y | S | - | O | Patient shown as refCode + alias only |
| GET | `/reminders` | Y | S | S | - | |
| POST | `/reminders/run` | Y | S | - | - | |
| POST | `/reminders/:id/retry` | Y | S | S | - | |
| GET | `/dashboard/operational` | Y | S | S | - | Without `clinicId`, non-admins get their first assigned clinic |
| GET | `/analytics/*` (definitions, kpis, trend, breakdown, compare, drilldown, export.csv) | Y | S | - | - | Every clinic in the filter must be in scope |
| GET, POST | `/scenarios`, `/scenarios/preview`, `/scenarios/:id` | Y | S | - | - | |
| GET | `/audit`, `/audit/actions` | Y | S | - | - | Manager: rows for own clinics |

## Minimum-necessary patient data

| Role | Sees about a patient |
|---|---|
| Admin, ClinicManager, Receptionist | Fictional `refCode`, `alias`, simulated contact fields, reminder preferences, home clinic, appointment history within scope |
| Provider | `refCode` and `alias` only, inside their own sessions. No contact fields. Patient endpoints return 403. |

No role sees clinical data, because none is stored.

## Denied-access audit

Every 403 from `authorize` or `assertClinicAccess` writes an `AuditEvent`:

| Field | Value |
|---|---|
| `action` | `access.denied` |
| `outcome` | `denied` |
| `actorUserId`, `actorEmail`, `actorRole` | The signed-in user |
| `entityType`, `entityId`, `clinicId` | The record that was refused (clinic-scope denials) |
| `details` | `{ method, path, requiredRoles }` or `{ method, path, reason: "outside clinic scope" }` |
| `ip`, `occurredAt` | Request IP and time |

Failed sign-ins are audited as `auth.login_failed` (outcome `failure`, or `denied` for an inactive account). Admins and clinic managers (own clinics) can review these rows on the Audit page.

Acceptance scenario 6 ("an unauthorised user attempts to edit another clinic's appointment and is denied; the action is logged") is covered by `backend/tests/rbac.test.js`: a Hillview receptionist calling `POST /appointments/:id/cancel` on a Northgate appointment gets 403, the appointment is unchanged, and an `access.denied` row exists.

## Notifications (added 2026-11-20)

| Endpoint | Admin | ClinicManager | Receptionist | Provider |
|---|---|---|---|---|
| `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all` | own only | own only | own only | own only |
| `GET/PUT /notifications/preferences` | own | own | own | own |
| `/notifications/admin/*` (routing, email log, retry, test email) | yes | 403 | 403 | 403 |

Who receives which event (routing, clinic scope, actor exclusion) is described in `NOTIFICATIONS.md`.
