#!/usr/bin/env python3
"""Reproducible KPI check for LifeCare.

Reads a CSV downloaded from the Analytics page (GET /api/v1/analytics/export.csv),
recomputes the no-show rate and the cancellation rates with the same definitions as
backend/src/services/kpi.js, and compares them with the values the API wrote into the
"#" header lines of the same file.

Definitions (docs/lifecare/KPI_DEFINITIONS.md):
  no-show rate           = no_show / (attended + no_show)
  cancellation rate      = (cancelled + late_cancelled) / all non-rescheduled appointments
  late cancellation rate = late_cancelled / all non-rescheduled appointments
  median lead time       = median(startAt - bookedAt) in days, non-rescheduled appointments
Optional what-if (same formula as backend/src/services/scenarioEngine.js):
  expected no-show rate  = coverage x rate_with_reminder + (1 - coverage) x rate_without_reminder

All data is fictional. Scenario figures are estimates, not verified clinical improvements.

Usage:
  python3 analysis/scenario_check.py path/to/lifecare-analytics-YYYY-MM-DD-to-YYYY-MM-DD.csv
  python3 analysis/scenario_check.py export.csv --reminder-coverage 80

Exit code: 0 when every recomputed rate matches the API header, 1 on a mismatch,
2 on a usage or input problem.
"""
from __future__ import annotations

import argparse
import csv
import io
import sys

try:
    import pandas as pd
except ImportError:  # graceful message instead of a traceback
    print(
        "pandas is not installed. Install it with:\n"
        "  python3 -m pip install pandas\n"
        "then run this script again.",
        file=sys.stderr,
    )
    sys.exit(2)

LABEL = "Estimate - not a verified clinical improvement."
TOLERANCE = 0.00005  # the API rounds rates to 4 decimals
REQUIRED_COLUMNS = {"status"}


def read_export(path: str) -> tuple[pd.DataFrame, dict[str, list[str]]]:
    """Return the appointment rows and the parsed '#' header lines ({key: [cells...]})."""
    with open(path, encoding="utf-8-sig") as fh:
        text = fh.read()
    header: dict[str, list[str]] = {}
    body_lines = []
    for line in text.splitlines():
        if line.startswith("#"):
            cells = next(csv.reader([line[1:].strip()]), [])
            if cells:
                header[cells[0]] = cells[1:]
        else:
            body_lines.append(line)
    body = "\n".join(l for l in body_lines if l.strip())
    if not body:
        return pd.DataFrame(columns=sorted(REQUIRED_COLUMNS)), header
    df = pd.read_csv(io.StringIO(body), dtype={"refCode": str, "status": str})
    return df, header


def rate(numerator: int, denominator: int) -> float | None:
    return round(numerator / denominator, 4) if denominator else None


def fmt(value: float | None) -> str:
    return "n/a (denominator 0)" if value is None else f"{value * 100:.2f} %"


def api_value(header: dict[str, list[str]], key: str) -> tuple[float | None, str, str] | None:
    cells = header.get(key)
    if not cells:
        return None
    value = float(cells[0]) if cells[0] not in ("", "null", "None") else None
    numerator = cells[1] if len(cells) > 1 else ""
    denominator = cells[2] if len(cells) > 2 else ""
    return value, numerator, denominator


def main() -> int:
    parser = argparse.ArgumentParser(description="Recompute LifeCare KPIs from the analytics CSV export.")
    parser.add_argument("csv", help="CSV file from /api/v1/analytics/export.csv")
    parser.add_argument(
        "--reminder-coverage",
        type=float,
        metavar="PCT",
        help="optional what-if: expected no-show rate at this reminder coverage (0-100)",
    )
    args = parser.parse_args()

    try:
        df, header = read_export(args.csv)
    except FileNotFoundError:
        print(f"File not found: {args.csv}", file=sys.stderr)
        return 2
    except (pd.errors.ParserError, UnicodeDecodeError) as exc:
        print(f"Could not read {args.csv} as a LifeCare CSV export: {exc}", file=sys.stderr)
        return 2

    missing = REQUIRED_COLUMNS - set(df.columns)
    if missing:
        print(f"Missing column(s): {', '.join(sorted(missing))}. Is this the LifeCare analytics export?", file=sys.stderr)
        return 2

    status = df["status"].astype(str).str.strip()
    counts = status.value_counts()
    n = lambda s: int(counts.get(s, 0))  # noqa: E731
    attended, no_show = n("attended"), n("no_show")
    cancelled, late_cancelled = n("cancelled"), n("late_cancelled")
    non_rescheduled = int((status != "rescheduled").sum())

    recomputed = {
        "noShowRate": (rate(no_show, attended + no_show), no_show, attended + no_show),
        "cancellationRate": (rate(cancelled + late_cancelled, non_rescheduled), cancelled + late_cancelled, non_rescheduled),
        "lateCancellationRate": (rate(late_cancelled, non_rescheduled), late_cancelled, non_rescheduled),
    }

    period = header.get("period", [])
    print("LifeCare KPI check (fictional demonstration data)")
    print(f"{'File:':<14}{args.csv}")
    if period:
        print(f"{'Period:':<14}{' to '.join(period[:2])}")
    for key in ("clinics", "service", "provider", "weekday", "leadTimeBand"):
        if key in header:
            print(f"{key + ':':<14}{', '.join(header[key])}")
    print(f"{'Rows:':<14}{len(df)} appointments ({non_rescheduled} non-rescheduled)")
    print()
    print("Status counts: " + ", ".join(f"{k}={v}" for k, v in counts.sort_index().items()))
    print()

    ok = True
    print(f"{'KPI':<22}{'recomputed':>14}{'numerator':>11}{'denominator':>13}   API header")
    for key, (value, num, den) in recomputed.items():
        api = api_value(header, key)
        if api is None:
            verdict = "(no header value)"
        else:
            api_v, api_num, api_den = api
            same_value = (value is None and api_v is None) or (
                value is not None and api_v is not None and abs(value - api_v) <= TOLERANCE
            )
            same_counts = str(num) == api_num.split(".")[0] and str(den) == api_den.split(".")[0]
            match = same_value and same_counts
            ok &= match
            verdict = f"{fmt(api_v)} ({api_num}/{api_den}) {'MATCH' if match else 'MISMATCH'}"
        print(f"{key:<22}{fmt(value):>14}{num:>11}{den:>13}   {verdict}")

    if "leadTimeDays" in df.columns:
        leads = pd.to_numeric(df.loc[status != "rescheduled", "leadTimeDays"], errors="coerce").dropna()
        if len(leads):
            api = api_value(header, "medianLeadTimeDays")
            api_text = f"API {api[0]} days" if api and api[0] is not None else "no API value"
            print(
                f"{'medianLeadTimeDays':<22}{leads.median():>12.1f} d{'':>11}{len(leads):>13}   "
                f"{api_text} (CSV lead times are rounded to 0.1 day, so allow +/-0.1)"
            )

    if "reminderCoverage" in df.columns:
        outcome = df[status.isin(["attended", "no_show"])].copy()
        reminded = outcome["reminderCoverage"].astype(str).str.lower().eq("true")
        with_n, without_n = int(reminded.sum()), int((~reminded).sum())
        with_ns = int((outcome.loc[reminded, "status"] == "no_show").sum())
        without_ns = int((outcome.loc[~reminded, "status"] == "no_show").sum())
        overall = rate(no_show, attended + no_show) or 0.0
        rate_with = rate(with_ns, with_n) if with_n else overall
        rate_without = rate(without_ns, without_n) if without_n else overall
        coverage = with_n / (with_n + without_n) if (with_n + without_n) else 0.0
        print()
        print("Reminder split (descriptive, not causal):")
        print(f"  with a sent reminder     {fmt(rate(with_ns, with_n)):>12}  (n={with_n})")
        print(f"  without a sent reminder  {fmt(rate(without_ns, without_n)):>12}  (n={without_n})")
        print(f"  measured coverage        {coverage * 100:>10.1f} %")
        if args.reminder_coverage is not None:
            cov = min(100.0, max(0.0, args.reminder_coverage)) / 100
            expected = cov * rate_with + (1 - cov) * rate_without
            baseline = coverage * rate_with + (1 - coverage) * rate_without
            print()
            print(f"What-if reminder coverage {cov * 100:.1f} % (scenario engine formula):")
            print(f"  expected no-show rate    {expected * 100:>10.2f} %  (baseline model {baseline * 100:.2f} %, "
                  f"delta {(expected - baseline) * 100:+.2f} points)")
            print(f"  {LABEL}")
    elif args.reminder_coverage is not None:
        print("\nThe CSV has no reminderCoverage column; the what-if cannot be computed.")

    print()
    if ok:
        print("RESULT: recomputed rates match the API (same definitions).")
        return 0
    print("RESULT: MISMATCH between recomputed rates and the API header. Check filters and definitions.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
