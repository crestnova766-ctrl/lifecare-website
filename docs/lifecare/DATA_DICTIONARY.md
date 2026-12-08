# LifeCare data dictionary

Source of truth: `backend/src/models/index.js` (Mongoose 7). Database: `lifecare` on MongoDB Atlas. Test databases: `lifecare_test_<suite>` on a local replica set.

All patient data is fictional. No clinical fields exist in any collection.

## Conventions

| Item | Rule |
|---|---|
| Primary key | Every document has `_id` (ObjectId), exposed by the API as a string. |
| Foreign key | `ObjectId` field with `ref` to another collection (written "FK -> Collection"). MongoDB does not enforce referential integrity; the API checks existence and clinic scope before writing. |
| Timestamps | Collections marked **ts** have `createdAt` and `updatedAt` (Date), maintained by Mongoose. |
| Dates | Stored as UTC `Date`. Days and times of day are interpreted in the server's local time zone. |
| `HH:MM` | String matching `^([01]\d|2[0-3]):[0-5]\d$`. |
| Weekday | Number 0-6, 0 = Sunday. |
| Deletion | Nothing is hard-deleted through the API except roster exceptions. Master data and users use `isActive`; appointments change status; rosters are soft-deleted (`isActive=false`). |
| Enums | `ROLES`, `APPOINTMENT_STATUSES`, `ACTIVE_STATUSES`, `REMINDER_STATUSES`, `REMINDER_CHANNELS` are exported from the models file. |

### Enumerations

| Enum | Values |
|---|---|
| Role | `Admin`, `ClinicManager`, `Receptionist`, `Provider` |
| Appointment status | `booked`, `checked_in`, `attended`, `cancelled`, `late_cancelled`, `no_show`, `rescheduled` |
| Active statuses (occupy provider time, hold slot locks) | `booked`, `checked_in`, `attended` |
| Reminder status | `queued`, `sent_simulated`, `failed`, `cancelled` |
| Reminder channel | `email_sim`, `sms_sim` |
| Roster exception type | `leave`, `blocked` |
| Unmet request reason | `no_slot`, `provider_unavailable`, `outside_hours`, `other` |
| Audit outcome | `success`, `denied`, `failure` |

## Entity relationships

```mermaid
erDiagram
    CLINIC ||--o{ APPOINTMENT : hosts
    CLINIC }o--o{ SERVICE : offers
    PROVIDER }o--o{ CLINIC : "works at"
    PROVIDER }o--o{ SERVICE : delivers
    PROVIDER ||--o{ ROSTER_TEMPLATE : has
    CLINIC ||--o{ ROSTER_TEMPLATE : "for"
    PROVIDER ||--o{ ROSTER_EXCEPTION : has
    PROVIDER ||--o{ APPOINTMENT : sees
    SERVICE ||--o{ APPOINTMENT : "type of"
    PATIENT ||--o{ APPOINTMENT : books
    APPOINTMENT ||--o{ SLOT_LOCK : "holds (active only)"
    APPOINTMENT ||--o{ APPOINTMENT_EVENT : "status history"
    APPOINTMENT ||--o{ REMINDER : "simulated reminders"
    APPOINTMENT |o--o| APPOINTMENT : "rescheduled from/to"
    USER }o--o{ CLINIC : "scoped to"
    USER |o--o| PROVIDER : "linked (role Provider)"
    POLICY |o--o| CLINIC : "override for (null = global)"
    CLINIC ||--o{ UNMET_REQUEST : records
    SERVICE ||--o{ UNMET_REQUEST : "requested"
    USER ||--o{ AUDIT_EVENT : "actor"
    CLINIC |o--o{ SCENARIO : "baseline scope"
```

## Collections

### users (model `User`, ts)

Staff accounts only. Patients never log in.

| Field | Type | Required | Constraints / default | Notes |
|---|---|---|---|---|
| `_id` | ObjectId | yes | PK | |
| `name` | String | yes | trim, max 80 | |
| `email` | String | yes | **unique**, lowercase, trim | Sign-in name |
| `phone` | String | no | trim, max 30 | |
| `passwordHash` | String | yes | bcrypt hash; `select: false` | Never returned by the API |
| `role` | String | yes | enum Role | |
| `clinicIds` | [ObjectId] | no | FK -> Clinic | Clinic scope; ignored for Admin |
| `providerId` | ObjectId | when role = Provider | FK -> Provider | |
| `jobTitle` | String | no | trim, max 80 | |
| `isActive` | Boolean | no | default `true` | Inactive users cannot sign in or call the API |
| `mustChangePassword` | Boolean | no | default `false` | Set by admin password reset |
| `lastLoginAt` | Date | no | | |
| `failedLoginCount` | Number | no | default 0 | Reset on success; lock at 5 |
| `lockedUntil` | Date | no | | Lock lasts 15 minutes |
| `resetPasswordToken` | String | no | SHA-256 of the reset token; `select: false` | |
| `resetPasswordExpiresAt` | Date | no | `select: false` | |

Indexes: `{ email: 1 }` unique.

### clinics (model `Clinic`, ts)

| Field | Type | Required | Constraints / default | Notes |
|---|---|---|---|---|
| `code` | String | yes | **unique**, uppercase, trim | e.g. `HV` |
| `name` | String | yes | trim | e.g. Hillview |
| `address` | String | no | trim | |
| `phone` | String | no | trim | |
| `openingHours` | [{ `weekday` Number 0-6 required, `open` HH:MM required, `close` HH:MM required }] | no | | No entry for a weekday = closed |
| `serviceIds` | [ObjectId] | no | FK -> Service | Services offered here |
| `isActive` | Boolean | no | default `true` | |

Indexes: `{ code: 1 }` unique.

### services (model `Service`, ts)

| Field | Type | Required | Constraints / default | Notes |
|---|---|---|---|---|
| `code` | String | yes | **unique**, uppercase, trim | |
| `name` | String | yes | trim | e.g. GP consultation |
| `durationMin` | Number | yes | min 5, max 240 | Appointment length |
| `color` | String | no | default `#2E7D32` | Calendar colour |
| `isActive` | Boolean | no | default `true` | |

Indexes: `{ code: 1 }` unique.

### providers (model `Provider`, ts)

| Field | Type | Required | Constraints / default | Notes |
|---|---|---|---|---|
| `code` | String | yes | **unique**, uppercase, trim | |
| `displayName` | String | yes | trim | |
| `specialty` | String | no | trim | Descriptive only |
| `clinicIds` | [ObjectId] | no | FK -> Clinic | Clinics the provider works at |
| `serviceIds` | [ObjectId] | no | FK -> Service | Services the provider delivers |
| `userId` | ObjectId | no | FK -> User | Linked staff account |
| `isActive` | Boolean | no | default `true` | |

Indexes: `{ code: 1 }` unique.

### cancellationreasons (model `CancellationReason`, ts)

| Field | Type | Required | Constraints / default |
|---|---|---|---|
| `code` | String | yes | **unique**, uppercase, trim (e.g. `PATIENT_REQUEST`) |
| `label` | String | yes | trim |
| `isActive` | Boolean | no | default `true` |

Indexes: `{ code: 1 }` unique.

### policies (model `Policy`, ts)

One global document (`clinicId: null`) plus optional per-clinic overrides. The effective policy for a clinic is the clinic document if present, else the global one (`services/policy.js#getPolicy`).

| Field | Type | Required | Constraints / default | Used by |
|---|---|---|---|---|
| `clinicId` | ObjectId | no | FK -> Clinic, default `null` | `null` = global |
| `lateCancelWindowHours` | Number | no | default 24, min 0, max 168 | Cancel inside this window -> `late_cancelled` |
| `reminderOffsetsHours` | [Number] | no | default `[48, 24]` | Reminders scheduled this many hours before start |
| `bookingHorizonDays` | Number | no | default 56, min 1, max 365 | Furthest bookable day |
| `noShowGraceMinutes` | Number | no | default 15, min 0, max 240 | No-show suggestions after start + grace |
| `slotGranularityMin` | Number | no | default 5, enum `[5]` | Slot grid |
| `defaultReminderChannel` | String | no | enum Reminder channel, default `email_sim` | |
| `updatedBy` | ObjectId | no | FK -> User | |

Indexes: `{ clinicId: 1 }` unique (one policy per clinic, one global).

### rostertemplates (model `RosterTemplate`, ts)

A provider's recurring working block at a clinic on one weekday.

| Field | Type | Required | Constraints / default | Notes |
|---|---|---|---|---|
| `providerId` | ObjectId | yes | FK -> Provider | |
| `clinicId` | ObjectId | yes | FK -> Clinic | |
| `weekday` | Number | yes | 0-6 | |
| `start` | String | yes | HH:MM | |
| `end` | String | yes | HH:MM | After `start` (checked by the API) |
| `breaks` | [{ `start` HH:MM, `end` HH:MM, `label` default "Break" }] | no | | Not bookable; excluded from available minutes |
| `serviceIds` | [ObjectId] | no | FK -> Service | Empty = all the provider's services |
| `slotCapacity` | Number | no | default 1, min 1, max 1 | One patient per slot; no real overbooking |
| `effectiveFrom` | Date | yes | | |
| `effectiveTo` | Date | no | default `null` (open-ended) | |
| `isActive` | Boolean | no | default `true` | Soft delete |
| `updatedBy` | ObjectId | no | FK -> User | |

Indexes: `{ providerId: 1, weekday: 1 }`.

### rosterexceptions (model `RosterException`, ts)

Leave or blocked time. The interval is `[startAt, endAt)`.

| Field | Type | Required | Constraints / default | Notes |
|---|---|---|---|---|
| `providerId` | ObjectId | yes | FK -> Provider | |
| `clinicId` | ObjectId | no | FK -> Clinic, default `null` | `null` = all clinics |
| `type` | String | no | enum `leave`, `blocked`; default `leave` | |
| `startAt` | Date | yes | | |
| `endAt` | Date | yes | after `startAt` (API) | |
| `reason` | String | no | trim, max 200 | Administrative only (e.g. "Annual leave") |
| `createdBy` | ObjectId | no | FK -> User | |

Indexes: `{ providerId: 1, startAt: 1 }`.

### patients (model `Patient`, ts)

Fictional patient references. No name, date of birth, address, medical history or any clinical field.

| Field | Type | Required | Constraints / default | Notes |
|---|---|---|---|---|
| `refCode` | String | yes | **unique**, `^PT-\d{4,6}$` | Auto-generated if not supplied |
| `alias` | String | yes | trim, max 80 | Fictional display alias |
| `simEmail` | String | no | lowercase, trim | Simulated contact; never emailed |
| `simPhone` | String | no | trim | Simulated contact; never messaged |
| `preferredChannel` | String | no | enum Reminder channel, default `email_sim` | |
| `reminderOptIn` | Boolean | no | default `true` | No reminders when false |
| `homeClinicId` | ObjectId | no | FK -> Clinic | |
| `isActive` | Boolean | no | default `true` | |
| `createdBy` | ObjectId | no | FK -> User | |

Indexes: `{ refCode: 1 }` unique; text index `{ alias: "text", refCode: "text" }`.

### appointments (model `Appointment`, ts)

| Field | Type | Required | Constraints / default | Notes |
|---|---|---|---|---|
| `refCode` | String | no | **unique, sparse** | e.g. `AP-000123` |
| `clinicId` | ObjectId | yes | FK -> Clinic | Clinic scope key |
| `providerId` | ObjectId | yes | FK -> Provider | |
| `serviceId` | ObjectId | yes | FK -> Service | |
| `patientId` | ObjectId | yes | FK -> Patient | |
| `startAt` | Date | yes | on the 5-minute grid (API) | |
| `endAt` | Date | yes | **`endAt > startAt`** (pre-validate hook) | `startAt + service.durationMin` |
| `status` | String | no | enum Appointment status, default `booked` | |
| `bookedBy` | ObjectId | no | FK -> User | |
| `bookedAt` | Date | no | default now | Lead time = `startAt - bookedAt` |
| `arrivedAt` | Date | no | | Set at check-in |
| `seenAt` | Date | no | | Enables the average-delay KPI |
| `completedAt` | Date | no | | |
| `cancelledAt` | Date | no | | |
| `cancelReasonCode` | String | no | a `CancellationReason.code` | |
| `cancelNote` | String | no | max 200 | |
| `attendedOverrideReason` | String | no | max 200 | Required to mark attended before start |
| `rescheduledFromId` | ObjectId | no | FK -> Appointment | On the new appointment |
| `rescheduledToId` | ObjectId | no | FK -> Appointment | On the old appointment |
| `needsReassignment` | Boolean | no | default `false` | Set by roster conflict flagging |
| `reassignmentReason` | String | no | max 200 | |
| `reminderCoverage` | Boolean | no | default `false` | True once any reminder is `sent_simulated` |
| `notes` | String | no | max 200 | Administrative only, never clinical |

Indexes: `{ refCode: 1 }` unique sparse; `{ clinicId: 1, startAt: 1 }`; `{ providerId: 1, startAt: 1 }`; `{ status: 1, startAt: 1 }`; `{ patientId: 1, startAt: -1 }`.

### slotlocks (model `SlotLock`, no timestamps)

Double-booking guard. One row per provider per 5-minute tick covered by an **active** appointment. Written and removed inside the same transaction as the appointment change.

| Field | Type | Required | Constraints | Notes |
|---|---|---|---|---|
| `providerId` | ObjectId | yes | FK -> Provider | |
| `tick` | Date | yes | start of a 5-minute tick | |
| `appointmentId` | ObjectId | yes | FK -> Appointment | |

Indexes: **`{ providerId: 1, tick: 1 }` unique** (rejects any overlap); `{ appointmentId: 1 }` (release on cancel/reschedule).

Example: a 15-minute appointment at 10:00 holds ticks 10:00, 10:05 and 10:10. Locks are released (deleted) only by cancel and reschedule, inside the same transaction. Outcome changes (attended, no-show) keep them, because the time has already passed.

### appointmentevents (model `AppointmentEvent`, no timestamps)

Append-only, timestamped status history. Never updated or deleted.

| Field | Type | Required | Constraints / default | Notes |
|---|---|---|---|---|
| `appointmentId` | ObjectId | yes | FK -> Appointment | |
| `fromStatus` | String | no | default `null` | `null` for creation |
| `toStatus` | String | yes | | Same as `fromStatus` for flags such as `flagged_for_reassignment` |
| `actorUserId` | ObjectId | no | FK -> User | `null` for jobs |
| `actorRole` | String | no | | |
| `reason` | String | no | max 300 | Cancel reason, override reason, flag reason |
| `meta` | Mixed | no | | e.g. linked appointment id, cancellation code |
| `occurredAt` | Date | no | default now | |

Indexes: `{ appointmentId: 1, occurredAt: 1 }`.

### reminders (model `Reminder`, ts)

Simulated reminders. Never sent to real people.

| Field | Type | Required | Constraints / default | Notes |
|---|---|---|---|---|
| `appointmentId` | ObjectId | yes | FK -> Appointment | |
| `patientId` | ObjectId | yes | FK -> Patient | |
| `clinicId` | ObjectId | yes | FK -> Clinic | Scope key |
| `channel` | String | yes | enum Reminder channel | |
| `offsetHours` | Number | yes | | Hours before start |
| `scheduledFor` | Date | yes | `startAt - offsetHours` | |
| `status` | String | no | enum Reminder status, default `queued` | |
| `sentAt` | Date | no | | Simulated send time |
| `failureReason` | String | no | | |
| `message` | String | no | max 500 | Rendered text (administrative only) |
| `attempts` | Number | no | default 0 | |

Indexes: `{ status: 1, scheduledFor: 1 }` (job queue); **`{ appointmentId: 1, offsetHours: 1 }` unique** (one reminder per offset).

### unmetrequests (model `UnmetRequest`, ts)

Demand that could not be booked; feeds capacity planning.

| Field | Type | Required | Constraints / default |
|---|---|---|---|
| `clinicId` | ObjectId | yes | FK -> Clinic |
| `serviceId` | ObjectId | yes | FK -> Service |
| `providerId` | ObjectId | no | FK -> Provider |
| `requestedDate` | Date | yes | |
| `reason` | String | no | enum Unmet reason, default `no_slot` |
| `note` | String | no | max 200 |
| `createdBy` | ObjectId | no | FK -> User |

Indexes: `{ clinicId: 1, requestedDate: 1 }`.

### auditevents (model `AuditEvent`, no timestamps)

Append-only audit log. Written by `utils/audit.js#logAudit` for every create, update, delete, status change, configuration change, sign-in and denied access. A failed audit write is logged but never breaks the request.

| Field | Type | Required | Constraints / default | Notes |
|---|---|---|---|---|
| `actorUserId` | ObjectId | no | FK -> User, default `null` | `null` for anonymous (failed login) or jobs |
| `actorEmail` | String | no | | |
| `actorRole` | String | no | | |
| `action` | String | yes | | e.g. `auth.login`, `auth.login_failed`, `appointment.create`, `appointment.cancel`, `roster.update`, `policy.update`, `access.denied` |
| `entityType` | String | no | | e.g. `Appointment`, `User`, `RosterTemplate` |
| `entityId` | String | no | | |
| `clinicId` | ObjectId | no | FK -> Clinic, default `null` | Used to scope the log for clinic managers |
| `outcome` | String | no | enum `success`, `denied`, `failure`; default `success` | |
| `details` | Mixed | no | | before/after values, method, path, reason |
| `ip` | String | no | | |
| `occurredAt` | Date | no | default now | |

Indexes: `{ occurredAt: -1 }`; `{ action: 1, occurredAt: -1 }`; `{ clinicId: 1, occurredAt: -1 }`.

### scenarios (model `Scenario`, ts)

Saved capacity what-if scenarios. Simulation only.

| Field | Type | Required | Constraints / default | Notes |
|---|---|---|---|---|
| `name` | String | yes | trim, max 120 | |
| `clinicId` | ObjectId | no | FK -> Clinic, default `null` | `null` = all clinics in the user's scope |
| `baselineFrom` | Date | yes | | Baseline period start |
| `baselineTo` | Date | yes | | Baseline period end |
| `assumptions.reminderCoveragePct` | Number | no | 0-100 | Target share of appointments with a sent reminder |
| `assumptions.appointmentLengthByService` | Map<serviceId, Number> | no | default `{}` | New length in minutes per service |
| `assumptions.reservedSlotsPct` | Number | no | 0-50, default 0 | Capacity held back (e.g. for same-day demand) |
| `assumptions.overbookingPct` | Number | no | 0-20, default 0 | **Simulation only** |
| `baseline` | Mixed | no | | Computed baseline metrics |
| `results` | Mixed | no | | Computed scenario metrics and deltas |
| `label` | String | no | default "Estimate - not a verified clinical improvement." | |
| `createdBy` | ObjectId | no | FK -> User | |

Indexes: none beyond `_id` (low volume).

### lc_counters (raw collection, no Mongoose model)

Atomic counters used by the API. Written with the MongoDB driver directly (`mongoose.connection.collection("lc_counters")`) in `backend/src/services/booking.js#nextAppointmentRef`.

| Field | Type | Required | Constraints | Notes |
|---|---|---|---|---|
| `_id` | String | yes | PK; counter name | `appointmentRef` |
| `seq` | Number | yes | | Last issued number |

How it works: each booking runs one `findOneAndUpdate` with upsert that sets `seq = max(seq, highest existing AP-number) + 1` and returns the new value, formatted as `AP-` plus six digits (`AP-000123`). The update is atomic, so concurrent bookings never get the same code. Because it never goes below the highest `refCode` already in `appointments`, re-seeding (the seed numbers appointments `AP-000001` onwards in date order) never causes a collision. If two first-ever upserts race on the `_id`, the loser retries (up to 3 times). The unique sparse index on `appointments.refCode` is the final guard.

## Index summary

| Collection | Index | Unique | Purpose |
|---|---|---|---|
| users | `email` | yes | Sign-in lookup |
| clinics, services, providers, cancellationreasons | `code` | yes | Business keys |
| policies | `clinicId` | yes | One policy per clinic, one global |
| rostertemplates | `providerId, weekday` | | Slot generation |
| rosterexceptions | `providerId, startAt` | | Slot generation, conflict check |
| patients | `refCode` | yes | Reference lookup |
| patients | text `alias, refCode` | | Search |
| appointments | `refCode` | yes (sparse) | Reference lookup |
| appointments | `clinicId, startAt` | | Daily queue, dashboard, analytics by clinic |
| appointments | `providerId, startAt` | | Provider sessions, conflicts |
| appointments | `status, startAt` | | Status filters, KPIs, no-show job |
| appointments | `patientId, startAt desc` | | Patient history |
| slotlocks | `providerId, tick` | **yes** | Double-booking guard |
| slotlocks | `appointmentId` | | Release locks |
| appointmentevents | `appointmentId, occurredAt` | | Status history |
| reminders | `status, scheduledFor` | | Reminder job |
| reminders | `appointmentId, offsetHours` | yes | No duplicate reminders |
| unmetrequests | `clinicId, requestedDate` | | Expected demand |
| auditevents | `occurredAt desc`; `action, occurredAt desc`; `clinicId, occurredAt desc` | | Audit filters |
| lc_counters | `_id` (counter name) | yes (primary key) | Appointment reference counter |

## Validation layers

1. **zod** schemas on every request body and query (400 `VALIDATION_ERROR` with `fields`).
2. **Business rules** in services (`validateSlot`, transition rules, clinic scope).
3. **Mongoose** schema validators (required, enum, min/max, regex, `endAt > startAt`).
4. **Unique indexes** in MongoDB (business keys, slot locks, reminder offsets).

## Retention assumptions (demonstration system)

| Data | Retention | Reason |
|---|---|---|
| Audit events | 24 months, then archive or purge | Long enough for audit review and seasonal comparison |
| Appointment events (status history) | Same as the appointment | History must stay consistent with the record |
| Appointments | 24 months of history for analytics; older rows can be aggregated | KPI trend and seasonal analysis |
| Slot locks | Only while the appointment is active; released on cancel/reschedule. Past locks can be purged after the day ends | Guard only, no business value afterwards |
| Reminders | 12 months | Reminder coverage analysis |
| Unmet requests | 24 months | Capacity planning |
| Scenarios | Until deleted by a manager | Planning records |
| Patients (fictional) | Until the demo is re-seeded | No real people |
| Users | Deactivated, not deleted, so audit rows keep their actor | Accountability |
| Password-reset tokens | Until used or expired | Security |

The seed replaces the whole demo database, so in practice all data lives until the next `npm run seed`. A production deployment would implement the periods above with a scheduled purge job or MongoDB TTL indexes (for example a TTL on `auditevents.occurredAt` of 730 days).

## Mapping to the brief's relational schema

| Brief entity | LifeCare collection |
|---|---|
| clinics | `clinics` |
| services | `services` (+ `clinics.serviceIds`, `providers.serviceIds`) |
| providers | `providers` |
| rosters | `rostertemplates`, `rosterexceptions` |
| appointment slots | computed by `services/slots.js` from rosters; occupied ticks in `slotlocks` |
| fictional patients | `patients` |
| appointments | `appointments` |
| attendance events | `appointmentevents` |
| reminder records | `reminders` |
| users | `users` |
| audit events | `auditevents` |
| (extra) | `policies`, `cancellationreasons`, `unmetrequests`, `scenarios`, `lc_counters` |

## Notifications (added 2026-11-20)

**notifications**: in-app notification for one staff user. Fields: `userId`, `event`, `title`, `body`, `link`, `severity` (info/success/warning/error), `clinicId`, `entityType`, `entityId`, `readAt`, `createdAt`. Deleted automatically after 180 days (TTL index).

**emailmessages**: the email log and outbound queue. Fields:
- Recipient: `to`, `toUserId`, `patientId`, `audience` (staff/patient), `deliveredTo` (set when redirected).
- Content: `event`, `subject`, `text`, `html`.
- Delivery: `status` (queued/sent/failed/logged/simulated/skipped), `statusReason`, `transport` (outbox/smtp/none), `attempts`, `nextAttemptAt`, `lockedAt`, `lastError`, `sentAt`, `providerMessageId`.
- Safety and scope: `sensitive`, `redacted`, `clinicId`.

**notificationrules**: Admin overrides of the default routing. Fields: `event` (unique), `roles` (map of role to `{inApp, email}`), `updatedBy`.

**users.notificationPrefs**: personal opt-outs `{ inAppOff: [event], emailOff: [event] }`.
