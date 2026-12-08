# LifeCare backup and restore

This procedure backs up and restores the demonstration database `lifecare` on MongoDB Atlas with the MongoDB Database Tools (`mongodump`, `mongorestore`, version 100.x).

The database holds fictional data only, but the connection string contains credentials. **Never print, paste or commit `MONGO_URI`.** The commands below read it from `backend/.env` into the shell environment without echoing it.

## 1. Prerequisites

- MongoDB Database Tools: `brew install mongodb-database-tools` (macOS) or the MongoDB download page. Check with `mongodump --version`.
- `mongosh` for checks (optional but recommended).
- Your IP on the Atlas network access list.
- An Atlas database user with read access (backup) or read/write access (restore).
- `backend/.env` with `MONGO_URI` pointing at the `lifecare` database.

## 2. Load the connection string without printing it

Run from the repository root, in the shell where you will run the backup:

```bash
export MONGO_URI="$(grep -E '^MONGO_URI=' backend/.env | head -1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//')"
test -n "$MONGO_URI" && echo "MONGO_URI is set" || echo "MONGO_URI is missing"
```

This reads only the `MONGO_URI` line and strips optional quotes. Do not `source` the `.env` file: an unquoted `&` in the connection string (`...?retryWrites=true&w=majority`) would be treated as a shell operator.

Do not use `echo $MONGO_URI`, `env` or `set -x` in this shell; they would print the password. Close the shell (or `unset MONGO_URI`) when done.

## 3. Back up

```bash
STAMP=$(date +%Y%m%d-%H%M%S)
mkdir -p backups
mongodump --uri="$MONGO_URI" --db=lifecare --gzip --archive="backups/lifecare-$STAMP.archive.gz"
ls -lh "backups/lifecare-$STAMP.archive.gz"
```

- `--db=lifecare` limits the dump to the LifeCare database even if the URI user can see others.
- `--archive` + `--gzip` gives one compressed file that is easy to copy and keep.
- The archive contains all collections and their index definitions.
- Store backups outside the repository (or keep `backups/` out of git) and protect them like any database copy. Add `backups/` to `.gitignore` if you keep them in the working tree.

Optional per-collection dump (for example before a risky change to rosters):

```bash
mongodump --uri="$MONGO_URI" --db=lifecare --collection=rostertemplates --gzip --archive="backups/rostertemplates-$STAMP.archive.gz"
```

## 4. Restore

### 4.1 Restore into a scratch database first (recommended)

```bash
ARCHIVE=backups/lifecare-YYYYMMDD-HHMMSS.archive.gz
mongorestore --uri="$MONGO_URI" --gzip --archive="$ARCHIVE" \
  --nsFrom='lifecare.*' --nsTo='lifecare_restore.*' --drop
```

This writes every collection to `lifecare_restore` and leaves the live `lifecare` database untouched. `--drop` replaces collections that already exist in the target.

### 4.2 Restore over the live demo database

Stop the API first so nothing writes during the restore (`./scripts/stop-lifecare.sh`, or stop `npm run dev`).

```bash
mongorestore --uri="$MONGO_URI" --gzip --archive="$ARCHIVE" \
  --nsInclude='lifecare.*' --drop
```

`--drop` drops each collection before restoring it, so the result is exactly the backup. Data written after the backup is lost. Start the API again afterwards; it rebuilds nothing, because indexes are restored with the data.

### 4.3 Point the app at a restored copy

To run the app against `lifecare_restore` instead, change only the database name in the path of `MONGO_URI` in `backend/.env` (`.../lifecare_restore?...`) and restart the API. The seed also accepts `lifecare_*` names, so never run `npm run seed` against a restored copy you want to keep.

## 5. Verify a backup or restore

```bash
mongosh "$MONGO_URI" --quiet --eval '
  const d = db.getSiblingDB("lifecare_restore");   // or "lifecare"
  for (const c of ["users","clinics","services","providers","rostertemplates","patients",
                   "appointments","appointmentevents","slotlocks","reminders","auditevents","scenarios"]) {
    print(c.padEnd(18), d.getCollection(c).countDocuments());
  }
  print("slotlocks unique index:", JSON.stringify(d.slotlocks.getIndexes().filter(i => i.unique).map(i => i.key)));
'
```

Compare the counts with the source database (run the same script with `"lifecare"`). The `slotlocks` unique index on `{ providerId: 1, tick: 1 }` must be present, otherwise double-booking protection is off. If an index is missing, start the API once (Mongoose builds missing indexes) or run `syncIndexes()` from a script.

## 6. Restore drill

Do this at least once per handover, and before every live demonstration.

| Step | Action | Pass when |
|---|---|---|
| 1 | Load `MONGO_URI` (section 2) | "MONGO_URI is set" |
| 2 | Record source counts (section 5 with `"lifecare"`) | Numbers written down |
| 3 | Back up (section 3) | Archive file exists, size > 0 |
| 4 | Restore into `lifecare_restore` (section 4.1) | `mongorestore` reports `0 failures` |
| 5 | Verify counts and indexes (section 5 with `"lifecare_restore"`) | Counts equal step 2; slot-lock unique index present |
| 6 | Optional: point a local API at `lifecare_restore` (section 4.3), sign in as `reception@lifecare.test`, open today's queue | Queue loads with the same appointments |
| 7 | Clean up: `mongosh "$MONGO_URI" --quiet --eval 'db.getSiblingDB("lifecare_restore").dropDatabase()'`, restore `MONGO_URI` in `.env`, `unset MONGO_URI` | Scratch database gone |
| 8 | Write the date, archive name, counts and result in the handover notes | Recorded |

## 7. Other recovery options

- **Re-seed.** The demo data is fully reproducible: `cd backend && npm run seed` rebuilds the `lifecare` database from the fixed random seed. This is the fastest way to reset before a demo, but it discards everything created since the last seed.
- **Atlas backups.** Paid Atlas tiers offer scheduled cloud backups and point-in-time restore; free and shared tiers do not. `mongodump` works on every tier.
- **Code.** The application code is in git. The pre-LifeCare state is tagged `weheal-final`.

## 8. Schedule (proposed for a production deployment)

| What | When | Keep |
|---|---|---|
| Full `mongodump` archive | Daily | 30 days |
| Weekly archive | Weekly | 12 weeks |
| Restore drill | Monthly and before releases | Result logged |

Encrypt archives at rest and restrict who can read them. Audit events are kept 24 months (see [DATA_DICTIONARY.md](DATA_DICTIONARY.md#retention-assumptions-demonstration-system)); backups must not be used to keep data longer than its retention period.
