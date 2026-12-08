# LifeCare analysis

Reproducible checks of the LifeCare KPIs outside the application, with Python and pandas. All data is fictional.

## scenario_check.py

Reads the CSV that the Analytics page downloads (`GET /api/v1/analytics/export.csv`), recomputes the rates with the definitions in [docs/lifecare/KPI_DEFINITIONS.md](../docs/lifecare/KPI_DEFINITIONS.md), and compares them with the values the API wrote into the same file.

| Recomputed | Definition |
|---|---|
| No-show rate | `no_show / (attended + no_show)` |
| Cancellation rate | `(cancelled + late_cancelled) / all non-rescheduled appointments` |
| Late cancellation rate | `late_cancelled / all non-rescheduled appointments` |
| Median lead time | median of `leadTimeDays` over non-rescheduled rows (the CSV rounds lead times to 0.1 day, so allow +/-0.1 day) |
| Reminder split | no-show rate of appointments with and without a sent reminder (descriptive only, not causal) |
| What-if (optional) | `expected no-show rate = coverage x rate_with_reminder + (1 - coverage) x rate_without_reminder`, the same formula as `backend/src/services/scenarioEngine.js` |

### Requirements

- Python 3.8 or later
- pandas (`python3 -m pip install pandas`). Without pandas the script prints this instruction and exits with code 2.

### Run

1. Sign in as `manager@lifecare.test` (password `LifeCare@2026`), open **Analytics**, choose the filters and click **Download CSV**.
2. Run:

```bash
python3 analysis/scenario_check.py ~/Downloads/lifecare-analytics-2026-08-22-to-2026-11-19.csv
python3 analysis/scenario_check.py ~/Downloads/lifecare-analytics-....csv --reminder-coverage 80
```

Alternatively, download the CSV with curl (the cookie file holds the session; delete it afterwards):

```bash
curl -s -c /tmp/lc.cookies -H 'Content-Type: application/json' \
  -d '{"email":"manager@lifecare.test","password":"LifeCare@2026"}' \
  http://localhost:5001/api/v1/auth/login > /dev/null
curl -s -b /tmp/lc.cookies -o export.csv \
  'http://localhost:5001/api/v1/analytics/export.csv?from=2026-08-01&to=2026-10-31'
rm /tmp/lc.cookies
python3 analysis/scenario_check.py export.csv
```

### Output

The script prints the filters from the file header, the status counts, and one line per KPI with the recomputed value, numerator, denominator and the API value, followed by `MATCH` or `MISMATCH`.

| Exit code | Meaning |
|---|---|
| 0 | Every recomputed rate matches the API (numerator, denominator and value) |
| 1 | At least one mismatch |
| 2 | Usage or input problem (file missing, not a LifeCare export, pandas missing) |

### CSV format

```
# LifeCare analytics export,fictional demonstration data
# generatedAt,<ISO time>
# period,<from>,<to>
# clinics,...   # service,...   # provider,...   # weekday,...   # leadTimeBand,...
# kpi,value,numerator,denominator
# noShowRate,<value>,<numerator>,<denominator>
# ... (utilisation, cancellationRate, lateCancellationRate, medianLeadTimeDays, averageDelayMinutes, unused capacity, appointments)

refCode,date,time,clinic,provider,service,status,leadTimeDays,reminderCoverage,durationMin
AP-000001,2026-08-01,09:00,Hillview,Dr ...,GP consultation,attended,3.5,true,15
```

Lines starting with `#` are metadata (pandas: `pd.read_csv(path, comment="#")` skips them). Data rows include `rescheduled` appointments; the script excludes them from the cancellation denominators, as the API does.

Scenario figures are estimates, not verified clinical improvements.
