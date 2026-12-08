# LifeCare KPI definitions and scenario assumptions

Every KPI is computed in one place, `backend/src/services/kpi.js`. The operational dashboard, every analytics endpoint (KPIs, trend, breakdown, two-clinic compare, drill-down, CSV export) and the scenario engine's baseline call the same code, so one filter gives the same number on every screen. The same text is served by `GET /api/v1/analytics/definitions` and shown in the Analytics page's definitions panel.

`analysis/scenario_check.py` recomputes the no-show and cancellation rates from the CSV export with pandas, as an independent check.

## 1. Common rules

| Rule | Value |
|---|---|
| Which appointments belong to a period | Those whose **scheduled start** (`startAt`) is in the period. Not the booking date, not the cancellation date. |
| Period boundaries | `from` inclusive (local midnight). `to` as `YYYY-MM-DD` is inclusive (the whole day). Default when no period is given: the last 90 completed days (today - 90 up to and including yesterday). |
| Time zone | The server's local time zone for days, weekdays and the lead-time calendar-day difference. |
| Filters | `clinicId` (one or several), `serviceId`, `providerId`, `weekday` (0 = Sunday ... 6 = Saturday, of `startAt`), `leadTimeBand`, `from`, `to`. All filters combine with AND. Clinic filters are limited to the user's clinic scope. |
| Lead-time bands | Calendar days between booking and start: `same_day` (0), `1_7` (1-7), `8_14` (8-14), `15_30` (15-30), `31_plus` (31 or more). |
| Rates | Fractions 0..1 rounded to 4 decimals (the UI shows percentages). Each rate is returned as `{ value, numerator, denominator }`. |
| Empty denominator | `value` is `null` ("no data"), never 0 %. |
| Rescheduled appointments | Status `rescheduled` marks the *old* appointment of a reschedule. The new appointment carries the outcome, so `rescheduled` rows are excluded from every denominator to avoid counting one visit twice. |
| Statuses | `booked`, `checked_in`, `attended`, `cancelled`, `late_cancelled`, `no_show`, `rescheduled`. Cancellations and no-shows are always separate. |
| Active (occupy capacity) | `booked`, `checked_in`, `attended` |

## 2. KPI definitions

### 2.0 Definitions as served by the API (verbatim)

This table is generated from `KPI_DEFINITIONS` in `backend/src/services/kpi.js`, the same text that `GET /api/v1/analytics/definitions` returns and the Analytics page shows. Sections 2.1 to 2.7 explain each KPI with an example.

| Key | Label | Formula | Numerator | Denominator | Exclusions | Unit |
|---|---|---|---|---|---|---|
| `noShowRate` | No-show rate | no_show / (attended + no_show) | Appointments with status no_show whose start is in the period | Eligible scheduled appointments: attended + no_show among appointments whose start is in the period | Cancellations (cancelled, late_cancelled) are excluded and reported separately; rescheduled appointments and appointments still booked or checked in are excluded | ratio |
| `utilisation` | Utilisation | attended appointment minutes / available minutes | Attended appointment minutes (endAt - startAt of attended appointments starting in the period) | Available minutes = rostered minutes - breaks - exceptions (leave / blocked time) in the period | No-show, cancelled, late-cancelled, rescheduled, booked and checked-in appointments do not count as occupied minutes; inactive or out-of-date rosters add no available minutes | ratio |
| `cancellationRate` | Cancellation rate | (cancelled + late_cancelled) / all non-rescheduled appointments | Appointments with status cancelled or late_cancelled whose start is in the period | All non-rescheduled appointments starting in the period | Rescheduled appointments are excluded (the replacement appointment is counted instead) | ratio |
| `lateCancellationRate` | Late cancellation rate | late_cancelled / all non-rescheduled appointments | Appointments with status late_cancelled (cancelled inside the clinic's late-cancellation window) whose start is in the period | All non-rescheduled appointments starting in the period | Rescheduled appointments are excluded | ratio |
| `medianLeadTimeDays` | Median booking lead time | median(startAt - bookedAt) days | Booking lead time (startAt - bookedAt) of each non-rescheduled appointment starting in the period | Median over those appointments (n) | Rescheduled appointments are excluded | days |
| `unusedCapacity` | Unused capacity | available - booked(active) minutes | Available minutes (rostered - breaks - exceptions) minus minutes of active appointments (booked, checked_in, attended) | Not a ratio; also shown as 15-minute slot equivalents | Cancelled, late-cancelled, no-show and rescheduled appointments do not occupy capacity | minutes |
| `averageDelayMinutes` | Average delay | mean(seenAt - startAt) minutes where seenAt exists | Sum of (seenAt - startAt) minutes for appointments starting in the period that have a seenAt time | Number of appointments with a seenAt time (n) | Appointments without arrival / seen data are excluded | minutes |

### 2.1 No-show rate

| | |
|---|---|
| Formula | **no_show / (attended + no_show)** |
| Numerator | Appointments with status `no_show` whose start is in the period |
| Denominator | Eligible scheduled appointments: `attended` + `no_show` whose start is in the period |
| Excluded | `cancelled` and `late_cancelled` (reported separately as the cancellation rates); `rescheduled`; appointments still `booked` or `checked_in` (outcome not known yet) |
| Example | 180 attended, 20 no-show, 30 cancelled, 10 late-cancelled, 5 booked: 20 / (180 + 20) = **10.0 %** |

The brief defines no-show rate as "no-show appointments / eligible scheduled appointments". LifeCare defines "eligible" as appointments whose outcome is known and which were not cancelled, so a cancellation never inflates or deflates the no-show rate.

### 2.2 Utilisation

| | |
|---|---|
| Formula | **attended appointment minutes / available minutes** |
| Numerator | Sum of (`endAt` - `startAt`) minutes of `attended` appointments whose start is in the period |
| Denominator | Available minutes = rostered minutes - break minutes - exception minutes (leave and blocked time) in the period |
| Available minutes, in detail | For each day in the period, each active roster template for that weekday whose effective dates cover the day contributes `end - start`; breaks are subtracted; any overlapping leave/blocked exception for that provider (all clinics, or that clinic) is subtracted. Clinic, provider, weekday and service filters restrict the rosters (service: rosters able to deliver it). The lead-time-band filter applies to appointments only. |
| Excluded | Minutes of `no_show`, `cancelled`, `late_cancelled`, `rescheduled`, `booked` and `checked_in` appointments do not count as occupied |
| Example | A provider rostered 08:00-17:00 with a 12:00-13:00 break on 20 weekdays, one leave day: available = (540 - 60) x 19 = 9,120 min. Attended appointments total 6,840 min. Utilisation = 6,840 / 9,120 = **75.0 %** |

### 2.3 Cancellation rate

| | |
|---|---|
| Formula | **(cancelled + late_cancelled) / all non-rescheduled appointments** |
| Numerator | Appointments with status `cancelled` or `late_cancelled` whose start is in the period |
| Denominator | All appointments whose start is in the period, except `rescheduled` |
| Excluded | `rescheduled` (the replacement appointment is counted instead) |
| Example | 245 appointments start in the period, 5 of them `rescheduled`; 30 cancelled + 10 late-cancelled: 40 / 240 = **16.7 %** |

### 2.4 Late cancellation rate

| | |
|---|---|
| Formula | **late_cancelled / all non-rescheduled appointments** |
| Numerator | Appointments with status `late_cancelled` whose start is in the period. An appointment becomes `late_cancelled` when it is cancelled less than `lateCancelWindowHours` (clinic policy, default 24 h) before its start. |
| Denominator | Same as the cancellation rate |
| Example | 10 / 240 = **4.2 %** |

### 2.5 Median booking lead time

| | |
|---|---|
| Formula | **median(startAt - bookedAt)**, in days (1 decimal) |
| Population | Every non-rescheduled appointment whose start is in the period, whatever its outcome (`n` is returned) |
| Notes | `bookedAt` falls back to `createdAt` if missing. A rescheduled visit's new appointment has its own `bookedAt` (the reschedule time). |
| Example | Lead times 0.2, 1.5, 3, 7, 14 days: median = **3.0 days** |

### 2.6 Unused capacity

| | |
|---|---|
| Formula | **available minutes - booked (active) minutes**, never below 0 |
| Available minutes | As for utilisation |
| Booked minutes | Minutes of `booked`, `checked_in` and `attended` appointments whose start is in the period |
| Slot equivalents | `floor(unused minutes / 15)` |
| Not a ratio | Returned as `{ minutes, slots, availableMinutes, bookedMinutes }` |
| Example | 9,120 available, 7,500 active: unused = 1,620 min = **108 slots** of 15 min |

The operational dashboard uses the same rule for one clinic and one day (`capacity.unusedMinutes`, and `capacity.unusedSlots` as 15-minute equivalents).

### 2.7 Average delay

| | |
|---|---|
| Formula | **mean(seenAt - startAt)** in minutes (1 decimal), over appointments that have `seenAt` |
| Population | Appointments whose start is in the period and which have a `seenAt` time (set by "mark seen") |
| Excluded | Appointments without `seenAt` (no arrival data) |
| Returned | `{ value, n }`; `value` is `null` when `n = 0` |
| Example | Seen 5, 12 and -2 minutes after start (one seen early): (5 + 12 - 2) / 3 = **5.0 min** |

### 2.8 Supporting figures

| Figure | Definition |
|---|---|
| `totals` | Counts by status for the filtered appointments (`appointments` excludes `rescheduled`) |
| `reminderSplit` | No-show rate (same definition) for appointments with `reminderCoverage = true` versus without. Descriptive only: it is not evidence that reminders cause attendance. |
| `capacity` | Rostered, break, exception and available minutes, and 15-minute slot equivalents |
| Expected demand (dashboard) | `booked` = active appointments for the day (booked + checked_in + attended); `awaitingArrival` = still `booked`; expected no-shows = awaitingArrival x the clinic's trailing 90-day no-show rate (same definition, the 90 days before the selected day); expected attendance = active - expected no-shows; `historicUnmetPerDay` = unmet requests in the previous 30 days / 30; `unmetToday` = unmet requests recorded for the day |

## 3. Drill-down and export

| KPI clicked | Drill-down rows |
|---|---|
| No-show rate | `no_show` appointments |
| Cancellation rate | `cancelled` + `late_cancelled` |
| Late cancellation rate | `late_cancelled` |
| Utilisation | `attended` |
| All | every appointment matching the filters |

`GET /analytics/export.csv` returns one row per appointment that matches the filters (same filters, same period rule, oldest first), so a spreadsheet or `analysis/scenario_check.py` can recompute the rates.

## 4. Two-clinic comparison

`GET /analytics/compare?clinicA&clinicB&from&to` runs `computeKpis` once per clinic with the same period and the same definitions (acceptance scenario 4). Differences in rates come from the data, never from different formulas.

## 5. Scenario engine assumptions

The scenario engine (`backend/src/services/scenarioEngine.js`, `POST /scenarios/preview`) estimates how utilisation, unused capacity and unserved demand would change under user-selected assumptions, compared with a baseline period.

> **Every scenario result is an estimate, not a verified clinical improvement.** The API labels each result "Estimate - not a verified clinical improvement." Overbooking is a **simulation only**: LifeCare never books more than one patient into a slot (`slotCapacity` is fixed at 1).

### 5.1 Baseline

The baseline period is `baselineFrom` - `baselineTo` (both inclusive days) for the chosen clinic, or all clinics in the user's scope. The engine measures its inputs over that period (5.2) and evaluates the model twice: once with the baseline assumptions and once with the user's assumptions (5.3). Saving a scenario (`POST /scenarios`) stores the assumptions, the baseline figures and the results together, so the comparison is traceable and repeatable (acceptance scenario 5).

### 5.2 Inputs measured over the baseline period

All inputs use the KPI service's definitions (`services/kpi.js`).

| Input | Definition |
|---|---|
| Available minutes | Per clinic and day: rostered - breaks - exceptions (`computeCapacityMinutes`) |
| Demand | Per clinic and day: appointments that were kept or missed (`attended`, `no_show`, `booked`, `checked_in`) + recorded unmet requests. Cancellations and reschedules are excluded because the patient withdrew the request. |
| Service mix | `w_s` = share of demand for service `s`; current length `L_s` = `Service.durationMin` |
| Reminder effect | `rateWith` / `rateWithout` = no-show rate (`no_show / (attended + no_show)`) of appointments with / without a sent reminder (`reminderSplit`). Baseline coverage = share of those appointments with a reminder. A missing group falls back to the overall no-show rate. |

### 5.3 Model

The model is evaluated for every clinic-day cell and then summed, so Monday peaks and busy months are not averaged away.

| Quantity | Formula |
|---|---|
| Average length | `averageLength = sum_s w_s x L'_s` (`L'_s` = assumed length per service, default `L_s`) |
| Available slots | `availableMinutes / averageLength` |
| Real capacity | `availableSlots x (1 - reservedSlotsPct / 100)` (reserved slots are held back) |
| Bookable slots | `realCapacity x (1 + overbookingPct / 100)` (**overbooking: simulation only**) |
| Booked | `min(demand, bookableSlots)` |
| Unserved demand | `max(0, demand - bookableSlots)` |
| Expected no-show rate | `cov x rateWith + (1 - cov) x rateWithout` (`cov` = assumed reminder coverage 0..1) |
| Expected no-shows | `booked x expectedNoShowRate` |
| Expected attended | `booked - expectedNoShows` |
| Overflow risk | `max(0, expectedAttended - realCapacity)` when overbooking > 0, else 0: expected arrivals the real roster cannot see in time |
| Utilisation | `min(expectedAttended, realCapacity) x averageLength / availableMinutes` |

| Assumption | Range | Default (= baseline) |
|---|---|---|
| `reminderCoveragePct` | 0-100 % | measured coverage in the baseline period |
| `appointmentLengthByService` | minutes per service id (or code) | current `durationMin` |
| `reservedSlotsPct` | 0-50 % | 0 |
| `overbookingPct` | 0-20 %, **simulation only** | 0 |

The **baseline** is the same model evaluated with the baseline assumptions (measured coverage, current lengths, no reserved slots, no overbooking), so every delta is caused only by the changed assumptions. The measured KPIs for the period are returned next to it (`baseline.measured`) for traceability.

### 5.4 Outputs

| Output | Meaning |
|---|---|
| `baseline` | Model metrics under baseline assumptions, plus `period`, `assumptions`, `serviceMix`, `noShowRateWithReminder`, `noShowRateWithoutReminder`, `measured` (the KPIs) |
| `results` | Same metrics under the chosen assumptions: `availableMinutes`, `averageAppointmentMinutes`, `availableSlots`, `bookableSlots`, `demand`, `booked`, `reminderCoveragePct`, `expectedNoShowRate`, `expectedNoShows`, `expectedAttended`, `utilisation`, `unservedDemand`, `overflowRisk`; `simulationOnly` is true when overbooking > 0 |
| `deltas` | For each numeric metric: `{ absolute, pct }` = results - baseline and the relative change |
| `label` | "Estimate - not a verified clinical improvement." |
| `simulationLabel` | "Simulation only - overbooking is never applied to real bookings." (when overbooking > 0) |
| `notes` | Plain-language statement of the formulas used |

Worked example (seeded data, Hillview + Northgate, 1 Aug - 31 Oct 2026): no-show rate 7.44 % with a reminder (n = 1,331) and 10.40 % without (n = 750), measured coverage 64.0 %. At 90 % coverage the expected no-show rate is 0.9 x 7.44 % + 0.1 x 10.40 % = **7.74 %**, against 8.51 % in the baseline model (-0.77 points). `analysis/scenario_check.py --reminder-coverage 90` reproduces this from the CSV export.

### 5.5 Limits of the model

- It is a deterministic what-if calculation on historic averages, not a forecast and not a causal model.
- The reminder effect is the observed difference between reminded and non-reminded appointments in the baseline, which can be confounded (for example by lead time or service).
- It assumes demand and patient behaviour stay as in the baseline period, apart from the changed assumptions.
- It does not model individual patients and does not infer anyone's health risk.
- Seasonal effects are only captured if the baseline period covers the same season.
- Overbooking results describe a simulation; the operational system does not allow overbooking.

## 6. Verifying the numbers

1. In the Analytics page, choose filters and download the CSV.
2. Run `python3 analysis/scenario_check.py <file.csv>`.
3. Compare the printed no-show rate and cancellation rate with the KPI cards. They must match, numerator and denominator included.
