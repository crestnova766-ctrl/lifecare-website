# LifeCare use cases and workflows (current and proposed)

This document lists the use cases per role and models four business processes from the brief: **booking**, **cancellation**, **check-in and outcomes**, and **management review**. Each process has a current-state flow (manual records and disconnected reports, as described in the brief) and the proposed LifeCare flow.

The flows are drawn as Mermaid flowcharts in BPMN style: subgraphs are swimlanes, rounded nodes are events, rectangles are tasks, diamonds are gateways, cylinders are data stores.

## 1. Actors

| Actor | Role in LifeCare | Goal |
|---|---|---|
| Receptionist | `Receptionist` | Book, reschedule, cancel and check in appointments; run the daily queue |
| Clinic manager | `ClinicManager` | Configure services, hours, durations, rosters and policies; review KPIs and scenarios |
| Healthcare provider | `Provider` | See own sessions and statuses; record leave and blocked time |
| System administrator | `Admin` | Manage accounts, roles, master data, policies and the audit log |
| Patient (fictional) | none: never signs in | Is booked, reminded (simulated), attends or not |
| Scheduler (system) | node-cron jobs | Process the reminder queue; suggest no-shows |

## 2. Use cases

```mermaid
flowchart LR
    R([Receptionist])
    M([Clinic manager])
    P([Provider])
    A([Admin])
    S([Scheduler])

    subgraph LifeCare
        UC1[UC1 Sign in / reset password]
        UC2[UC2 Register fictional patient]
        UC3[UC3 Find free slot]
        UC4[UC4 Book appointment]
        UC5[UC5 Reschedule appointment]
        UC6[UC6 Cancel appointment]
        UC7[UC7 Record unmet request]
        UC8[UC8 Check in / mark seen / attended]
        UC9[UC9 Mark no-show]
        UC10[UC10 View daily queue and schedule]
        UC11[UC11 Manage reminder queue]
        UC12[UC12 View own sessions]
        UC13[UC13 Record leave / blocked time]
        UC14[UC14 Edit rosters and breaks]
        UC15[UC15 Configure clinic, services, policies]
        UC16[UC16 Operational dashboard]
        UC17[UC17 Analyse KPIs, compare clinics, export]
        UC18[UC18 Run capacity scenario]
        UC19[UC19 Manage users and roles]
        UC20[UC20 Manage master data]
        UC21[UC21 Review audit log]
        UC22[UC22 Send simulated reminders]
    end

    R --- UC1 & UC2 & UC3 & UC4 & UC5 & UC6 & UC7 & UC8 & UC9 & UC10 & UC11 & UC16
    M --- UC1 & UC10 & UC11 & UC14 & UC15 & UC16 & UC17 & UC18 & UC21
    P --- UC1 & UC12 & UC13
    A --- UC1 & UC15 & UC19 & UC20 & UC21
    S --- UC22
```

Clinic managers can also do every front-desk use case (UC2-UC11) for their own clinics.

### 2.1 Use case table

| ID | Use case | Primary actor | Pre-condition | Main flow | Alternatives and rules | Post-condition |
|---|---|---|---|---|---|---|
| UC1 | Sign in / reset password | Any staff | Active account | Enter email and password; land on role home | 5 failures lock the account 15 min; forgot password issues a time-limited link (simulated email) | Session cookie set; `auth.login` audited |
| UC2 | Register fictional patient | Receptionist | Signed in | Enter alias, optional simulated contact, reminder preference | Reference `PT-xxxx` auto-generated; duplicates rejected | Patient exists; audited |
| UC3 | Find free slot | Receptionist | Clinic, service, date chosen | System lists free slots per provider on the 5-minute grid | No slot: offer UC7 | |
| UC4 | Book appointment | Receptionist | Patient and free slot selected | Confirm; system validates slot and books in a transaction | Slot taken meanwhile: 409, choose another; invalid slot: 422 with reason | Appointment `booked`; slot locks; reminders queued; history + audit |
| UC5 | Reschedule appointment | Receptionist | Appointment `booked` / `checked_in` | Pick new slot (optionally new provider), reason | Same checks as UC4 | Old `rescheduled`, new `booked`, linked; reassignment flag cleared |
| UC6 | Cancel appointment | Receptionist | Appointment active, not yet attended | Choose cancellation reason, optional note | Inside late-cancel window: `late_cancelled` | Locks released; queued reminders cancelled; history + audit |
| UC7 | Record unmet request | Receptionist | No suitable slot | Record clinic, service, date, reason | | Feeds expected demand and scenarios |
| UC8 | Check in / seen / attended | Receptionist | Appointment `booked` | Check in on arrival; mark seen; mark attended | Attended before start requires an override reason (audited) | `checked_in` / `attended`; timestamps; history |
| UC9 | Mark no-show | Receptionist | `booked`, start time passed | Mark no-show (optional reason) | Before start: rejected (422) | `no_show`; dashboard and history updated |
| UC10 | View daily queue and schedule | Receptionist | | Today's queue by time; day/week grid per clinic | | |
| UC11 | Manage reminder queue | Receptionist, manager | | Filter queue; retry failed; manager can run now | | Status changes recorded |
| UC12 | View own sessions | Provider | Linked provider record | Sessions per day with statuses; patient refCode + alias only | | |
| UC13 | Record leave / blocked time | Provider, manager | | Add exception with reason | Conflicting appointments flagged, not deleted | Exception saved; conflicts listed; audited |
| UC14 | Edit rosters and breaks | Clinic manager | | Edit weekly template, breaks, effective dates | Conflicts flagged for reassignment | Roster saved; audited |
| UC15 | Configure clinic, services, policies | Manager, admin | | Opening hours, services offered, durations, late-cancel window, reminder offsets, horizon | Manager limited to own clinic | Config saved; audited |
| UC16 | Operational dashboard | Receptionist, manager | | Today's counts, expected demand, unused slots, cancellations, follow-ups | | |
| UC17 | Analyse KPIs, compare, export | Clinic manager | | Filter; read KPIs with numerators/denominators; drill down; compare two clinics; CSV | | |
| UC18 | Run capacity scenario | Clinic manager | Baseline period chosen | Set assumptions; preview against baseline; save | Overbooking marked simulation only | Scenario saved with assumptions, baseline, results, label |
| UC19 | Manage users and roles | Admin | | Create, edit, deactivate, reset password | Provider role needs a provider link; cannot deactivate yourself | Audited |
| UC20 | Manage master data | Admin | | Clinics, services, providers, cancellation reasons | | Audited |
| UC21 | Review audit log | Admin, manager | | Filter by action, outcome, user, clinic, period | Manager sees own clinics | |
| UC22 | Send simulated reminders | Scheduler | Reminder due | Mark `sent_simulated` (or `failed`); set reminder coverage | Opted-out patients get none | No real message sent |

## 3. Booking

### 3.1 Current state

```mermaid
flowchart LR
    subgraph Patient
        a0((Request by phone / walk-in))
    end
    subgraph Reception
        a1[Look up paper diary / spreadsheet per provider]
        a2{Slot looks free?}
        a3[Write booking in diary]
        a4[Tell patient time verbally]
        a5[Suggest calling back later]
    end
    subgraph Records
        d1[(Paper diary / local spreadsheet)]
        d2[(Separate roster sheet)]
    end
    a0 --> a1
    a1 -.reads.-> d1
    a1 -.reads.-> d2
    a1 --> a2
    a2 -- yes --> a3 --> a4 --> a9((Booked))
    a2 -- no --> a5 --> a8((Demand lost, not recorded))
    a3 -.writes.-> d1
```

Problems: two staff can book the same slot; the roster sheet can be out of date; no record of unmet demand; no reminder; no history of changes.

### 3.2 Proposed (LifeCare)

```mermaid
flowchart LR
    subgraph Patient
        b0((Request))
    end
    subgraph Reception
        b1[Find or register fictional patient]
        b2[Choose clinic, service, date]
        b4{Free slot?}
        b5[Pick slot and confirm]
        b6[Record unmet request]
        b10[Tell patient booked time]
        b11[Choose another slot]
    end
    subgraph LifeCare_API["LifeCare API"]
        b3[Compute free slots from roster, hours, breaks, exceptions, bookings]
        b7{validateSlot ok?}
        b8{Transaction: Appointment + SlotLocks commit?}
        b9[Queue simulated reminders, write history + audit]
    end
    subgraph Data
        db[(MongoDB: appointments, slotlocks, reminders, events, audit)]
    end
    b0 --> b1 --> b2 --> b3 --> b4
    b4 -- yes --> b5 --> b7
    b4 -- no --> b6 --> b12((Unmet demand recorded))
    b7 -- "no: 422 INVALID_SLOT" --> b11 --> b3
    b7 -- yes --> b8
    b8 -- "no: 409 SLOT_TAKEN" --> b11
    b8 -- yes --> b9 --> b10 --> b13((Booked))
    b9 -.writes.-> db
    b6 -.writes.-> db
```

## 4. Cancellation

### 4.1 Current state

```mermaid
flowchart LR
    subgraph Patient
        c0((Calls to cancel))
    end
    subgraph Reception
        c1[Find booking in diary]
        c2[Cross out entry]
        c3[Maybe note reason]
    end
    subgraph Records
        d1[(Paper diary)]
    end
    c0 --> c1 --> c2 --> c3 --> c4((Slot free, often not reused))
    c2 -.writes.-> d1
```

Problems: cancellations and no-shows are mixed up in reports; late cancellations are not distinguished; reason codes are inconsistent; freed slots are not visible to others.

### 4.2 Proposed (LifeCare)

```mermaid
flowchart LR
    subgraph Patient
        e0((Asks to cancel))
    end
    subgraph Reception
        e1[Open appointment]
        e2[Choose cancellation reason, optional note]
        e9[Offer reschedule instead?]
    end
    subgraph LifeCare_API["LifeCare API"]
        e3{Status allows cancel?}
        e4{Within late-cancel window of clinic policy?}
        e5[Status = cancelled]
        e6[Status = late_cancelled]
        e7[Release slot locks, cancel queued reminders]
        e8[Write status history + audit]
        e10[422 INVALID_TRANSITION]
    end
    e0 --> e9
    e9 -- reschedule --> r1((Reschedule flow: old = rescheduled, new = booked, linked))
    e9 -- cancel --> e1 --> e2 --> e3
    e3 -- no --> e10
    e3 -- yes --> e4
    e4 -- no --> e5 --> e7
    e4 -- yes --> e6 --> e7
    e7 --> e8 --> e11((Slot immediately bookable, KPIs count it as a cancellation, never a no-show))
```

## 5. Check-in and outcomes

### 5.1 Current state

```mermaid
flowchart LR
    subgraph Patient
        f0((Arrives))
    end
    subgraph Reception
        f1[Tick name on printed list]
        f2[Tell provider]
        f5[At end of day, guess who did not come]
    end
    subgraph Provider
        f3[See patient]
    end
    subgraph Records
        d1[(Printed day list)]
        d2[(Monthly report typed by hand)]
    end
    f0 --> f1 --> f2 --> f3 --> f4((Visit done))
    f1 -.writes.-> d1
    f5 -.copies.-> d2
```

Problems: no timestamps, so delay cannot be measured; attended can be recorded before the visit; no-shows are found late or not at all; no history of who changed what.

### 5.2 Proposed (LifeCare)

```mermaid
flowchart LR
    subgraph Patient
        g0((Arrives))
        g20((Does not arrive))
    end
    subgraph Reception
        g1[Check in from daily queue]
        g4[Mark attended]
        g21[Review no-show suggestions after start + grace]
        g22[Mark no-show]
    end
    subgraph Provider
        g2[Sees status 'checked in' in own sessions]
        g3[Patient seen: reception marks seen]
    end
    subgraph LifeCare_API["LifeCare API"]
        h1[booked to checked_in, arrivedAt]
        h2[seenAt recorded]
        h3{Before scheduled start?}
        h4{Override reason given?}
        h5[422 OVERRIDE_REQUIRED]
        h6[to attended, override audited if used]
        h7{After start and still booked?}
        h8[to no_show]
        h9[422 INVALID_TRANSITION]
        h10[Status history + audit, dashboard counts update]
        j1[No-show job lists suggestions every 5 min]
    end
    g0 --> g1 --> h1 --> g2 --> g3 --> h2 --> g4 --> h3
    h3 -- no --> h6
    h3 -- yes --> h4
    h4 -- no --> h5
    h4 -- yes --> h6
    h6 --> h10
    g20 --> j1 --> g21 --> g22 --> h7
    h7 -- yes --> h8 --> h10
    h7 -- no --> h9
    h10 --> h11((Consistent dashboard and history))
```

## 6. Management review

### 6.1 Current state

```mermaid
flowchart LR
    subgraph Reception
        k1[Export / copy diary entries monthly]
    end
    subgraph Manager
        k2[Merge spreadsheets from each clinic]
        k3[Compute no-show % with local formulas]
        k4{Numbers comparable across clinics?}
        k5[Decide rosters by experience]
        k6[Ask clinics to re-send data]
    end
    subgraph Records
        d1[(Clinic spreadsheets, different formats)]
    end
    k1 -.writes.-> d1
    k1 --> k2 --> k3 --> k4
    k4 -- no --> k6 --> k2
    k4 -- unclear --> k5 --> k7((Change made without baseline or follow-up))
```

Problems: each clinic counts differently; denominators unclear; weeks of delay; no way to test a policy before applying it.

### 6.2 Proposed (LifeCare)

```mermaid
flowchart LR
    subgraph Manager
        m1[Open operational dashboard: today, demand, unused slots, follow-ups]
        m2[Filter analytics: clinic, service, provider, weekday, lead time, period]
        m3[Read KPI with numerator / denominator, drill down]
        m4[Compare two clinics, same definitions]
        m5[Define scenario: reminder coverage, length, reserved slots, overbooking sim]
        m6{Estimate worth trying?}
        m7[Change roster / policy in LifeCare]
        m8[Keep current policy]
        m9[Review same KPIs next period against saved baseline]
    end
    subgraph LifeCare_API["LifeCare API"]
        n1[KPI service: one definition for every screen]
        n2[Scenario engine: baseline vs assumptions, label 'Estimate']
        n3[Save scenario with assumptions + baseline + results]
        n4[Audit config change, flag conflicting appointments]
        n5[CSV export]
    end
    subgraph Analyst
        o1[analysis/scenario_check.py recomputes rates]
    end
    m1 --> m2 --> n1 --> m3 --> m4 --> m5 --> n2 --> n3 --> m6
    m6 -- yes --> m7 --> n4 --> m9
    m6 -- no --> m8
    m3 --> n5 --> o1
    m9 --> m2
```

## 7. Mapping to acceptance scenarios

| Acceptance scenario (brief) | Flow | Evidence |
|---|---|---|
| 1. Book, then duplicate booking rejected without corrupting data | 3.2 (409 branch) | `backend/tests/concurrency.test.js`, `acceptance.test.js` |
| 2. Provider changes availability; conflicts flagged, not deleted | UC13/UC14, [ARCHITECTURE.md section 7](ARCHITECTURE.md#7-roster-changes-and-reassignment) | `acceptance.test.js`, `rosters.test.js` |
| 3. No-show updates dashboard and history consistently | 5.2 | `acceptance.test.js`, `outcomes.test.js` |
| 4. Two clinics compared with the same definitions | 6.2 (compare) | `acceptance.test.js`, `analytics.test.js` |
| 5. Reminder-policy scenario vs baseline, traceable | 6.2 (scenario) | `acceptance.test.js`, `scenarios.test.js` |
| 6. Unauthorised cross-clinic edit denied and logged | [RBAC_MATRIX.md](RBAC_MATRIX.md) | `rbac.test.js` |
