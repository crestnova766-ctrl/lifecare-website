# Running LifeCare with Docker

> **Status: untested.** Docker is not installed on the development Mac, so these files have never been built or run locally. They are kept simple and their YAML parses, but expect to fix small issues on first use. The tested setup is the one in [INSTALL_AND_HANDOVER.md](INSTALL_AND_HANDOVER.md): Node plus MongoDB Atlas.

## What is included

| File | Purpose |
|---|---|
| `docker-compose.yml` | Stack: `mongo` (MongoDB 7, single-node replica set), `api` (Express API), `web` (nginx serving the React build) and a one-off `seed` service. |
| `backend/Dockerfile`, `backend/.dockerignore` | API image: `node:22-alpine`, `npm ci --omit=dev`, `node server.js` on port 5001, runs as the `node` user. |
| `frontend/Dockerfile`, `frontend/nginx.conf`, `frontend/.dockerignore` | Two stages: build with Node (`npm run build`), then serve `build/` with `nginx:1.27-alpine`. nginx sends client-side routes to `index.html` and proxies `/api/` to `api:5001`. |
| `.github/workflows/ci.yml` | GitHub Actions. `backend` job: `npm ci` then `npm test` against a MongoDB 7 replica set. `frontend` job: `npm ci` then `npm run build`. |

`.env` and `node_modules` are never copied into an image.

## Quick start

Requirements: Docker Engine 24 or later with Compose v2 (`docker compose`).

1. Create a `.env` file in the repository root, next to `docker-compose.yml`. It is gitignored. Compose refuses to start without `JWT_SECRET`.

   ```bash
   echo "JWT_SECRET=$(openssl rand -hex 48)" > .env
   ```

2. Build and start the stack:

   ```bash
   docker compose up -d --build
   ```

3. Load the fictional demo data. This wipes and reloads the LifeCare collections in the `lifecare` database inside the `mongo` container:

   ```bash
   docker compose --profile seed run --rm seed
   ```

4. Open http://localhost:5173. The API is also published at http://localhost:5001/api/v1/health.

## Demo accounts

These accounts are created by the seed. The password for all of them is `LifeCare@2026`.

| Email | Role |
|---|---|
| admin@lifecare.test | Admin |
| manager@lifecare.test | ClinicManager (Hillview, Northgate) |
| manager.rs@lifecare.test | ClinicManager (Riverside) |
| reception@lifecare.test | Receptionist (Hillview) |
| reception.ng@lifecare.test | Receptionist (Northgate) |
| provider@lifecare.test | Provider (Hillview) |

## How it fits together

- **mongo:** runs `mongod --replSet rs0`. Booking writes the appointment and its slot locks in one transaction, and MongoDB transactions need a replica set.
  - On first start the healthcheck runs `rs.initiate` with the member host `mongo:27017`.
  - The container reports healthy only once this node is the writable primary.
  - Data lives in the named volume `mongo-data`.
- **api:** connects with `MONGO_URI=mongodb://mongo:27017/lifecare?replicaSet=rs0`.
  - It starts only after `mongo` is healthy.
  - Its own healthcheck calls `GET /api/v1/health`.
  - Background jobs (simulated reminders, no-show suggestions) run unless `LIFECARE_ENABLE_JOBS=false`.
- **web:** the browser only ever talks to http://localhost:5173. nginx forwards `/api/` to the API, so the API is same-origin and the httpOnly `lc_token` session cookie works without CORS.
- **seed:** uses the same image as `api`, runs `npm run seed` and exits. The seed refuses any database not named `lifecare` or `lifecare_*`.

## Optional settings

Put these in `.env` next to `docker-compose.yml`.

| Variable | Default | Notes |
|---|---|---|
| `JWT_SECRET` | none (required) | Long random string. |
| `LIFECARE_NODE_ENV` | `development` | The stack serves plain HTTP. `production` marks the session cookie `Secure`, so it only works over HTTPS; Safari rejects it even on `http://localhost`. Use `production` only behind HTTPS. |
| `LIFECARE_TZ` | `Asia/Dhaka` | Server time zone. Day boundaries and opening hours use server local time. |
| `LIFECARE_ENABLE_JOBS` | `true` | Set `false` to stop the reminder and no-show jobs. |
| `LIFECARE_CLIENT_URL` | `http://localhost:5173` | Origin allowed by CORS. Only relevant if you call the API directly from another origin. |

To use MongoDB Atlas instead of the bundled `mongo` container, change `MONGO_URI` in `docker-compose.yml`. The database name must be `lifecare`.

## Everyday commands

```bash
docker compose ps                         # status and health
docker compose logs -f api                # API log (simulated password-reset links are printed here)
docker compose restart api
docker compose down                       # stop (data kept in the mongo-data volume)
docker compose down -v                    # stop and DELETE the database volume
docker compose up -d --build api web      # rebuild after code changes
```

### Backup and restore

The database is not exposed on the host. Run the MongoDB tools inside the container:

```bash
docker compose exec mongo mongodump --db lifecare --archive=/data/db/lifecare.archive --gzip
docker compose cp mongo:/data/db/lifecare.archive ./lifecare.archive
# restore
docker compose cp ./lifecare.archive mongo:/data/db/lifecare.archive
docker compose exec mongo mongorestore --drop --archive=/data/db/lifecare.archive --gzip
```

To reach the database from the host, add `ports: ["27017:27017"]` to `mongo` and connect with `mongodb://localhost:27017/lifecare?directConnection=true`. Without `directConnection=true`, the driver tries to reach the replica-set member `mongo:27017`, which does not resolve on the host.

## Continuous integration (`.github/workflows/ci.yml`)

The workflow runs on pushes to `main` and `lifecare/**`, and on pull requests.

- **backend:**
  1. Sets up Node 22.
  2. Starts `mongo:7 --replSet rs0` with `docker run`, because GitHub service containers cannot pass `--replSet`.
  3. Runs `rs.initiate` with member `localhost:27017` and waits for the node to become primary.
  4. Runs `npm ci`.
  5. Runs `NODE_ENV=test TEST_MONGO_BASE=mongodb://localhost:27017 npm test`. `tests/helpers.js` reads `TEST_MONGO_BASE`, which defaults to `mongodb://127.0.0.1:27018`. It also reads the optional `TEST_DB_TAG`, which prefixes the per-file test database `lifecare_test_<tag>_<name>`. Each test file drops and recreates its own database.
- **frontend:** sets up Node 22, runs `npm ci --legacy-peer-deps`, then `npm run build` with `CI=false`. With `CI=true`, CRA fails the build on lint warnings.

## Known choices and caveats

- **Node 22, not 20.** `npm test` runs `node --test "tests/**/*.test.js"`. Glob arguments to `node --test` need Node 21 or later, and development uses Node 23. Node 22 is the current LTS.
- **`--legacy-peer-deps` for the frontend.** The lockfile pairs React 19 with packages that still declare React 18 or earlier as a peer (for example `@material-tailwind/react`), and a plain `npm ci` stops with `ERESOLVE`. The flag can be dropped once those legacy packages are removed from `frontend/package.json`.
- **Lockfiles.** `npm ci` needs `package-lock.json` to match `package.json`. Both lockfiles matched on 2026-11-20. If you add or change a dependency, commit the updated lockfile.
- **Untested.** The Compose healthcheck, the nginx config and the CI workflow have only had their syntax checked. YAML was parsed with js-yaml; nginx and Docker were not available.
