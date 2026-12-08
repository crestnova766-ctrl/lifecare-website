#!/usr/bin/env bash
# Start LifeCare locally: API on :5001 and the web app on :5173, both in the background.
# Installs nothing. Logs go to ./logs/. Stop with scripts/stop-lifecare.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$ROOT/logs"
API_PORT=5001
WEB_PORT=5173
mkdir -p "$LOG_DIR"

say() { printf '%s\n' "$*"; }
fail() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# 1. Prerequisites
command -v node >/dev/null 2>&1 || fail "Node.js is not installed. Install Node 20+ (tested with Node 23) and retry."
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 20 ] || fail "Node $NODE_MAJOR found; LifeCare needs Node 20 or newer."
command -v lsof >/dev/null 2>&1 || fail "lsof is required to check ports."
[ -d "$ROOT/backend/node_modules" ] || fail "backend/node_modules missing. Run: (cd backend && npm install)"
[ -d "$ROOT/frontend/node_modules" ] || fail "frontend/node_modules missing. Run: (cd frontend && npm install)"
if [ ! -f "$ROOT/backend/.env" ]; then
  say "WARNING: backend/.env is missing. Copy backend/.env.example to backend/.env and set MONGO_URI and JWT_SECRET."
  say "         The API will not start without a database connection string."
fi

port_busy() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

# 2. API (Express) on :5001
if port_busy "$API_PORT"; then
  say "API port $API_PORT is already in use - assuming LifeCare API is running (stop it with scripts/stop-lifecare.sh)."
else
  say "Starting API on :$API_PORT (log: logs/api.log)"
  (cd "$ROOT/backend" && exec nohup node server.js > "$LOG_DIR/api.log" 2>&1 < /dev/null &)
fi

# 3. Web (Create React App dev server) on :5173, proxying /api to :5001
if port_busy "$WEB_PORT"; then
  say "Web port $WEB_PORT is already in use - assuming LifeCare web is running."
else
  say "Starting web app on :$WEB_PORT (log: logs/web.log)"
  (cd "$ROOT/frontend" && BROWSER=none PORT="$WEB_PORT" exec nohup npx react-scripts start > "$LOG_DIR/web.log" 2>&1 < /dev/null &)
fi

# 4. Wait for the API health check (up to 60 s)
say "Waiting for API health check..."
for _ in $(seq 1 60); do
  if curl -fsS "http://localhost:$API_PORT/api/v1/health" >/dev/null 2>&1; then API_OK=1; break; fi
  sleep 1
done
if [ "${API_OK:-0}" != 1 ]; then
  say "API did not become healthy in 60 s. Last log lines:"
  tail -n 20 "$LOG_DIR/api.log" 2>/dev/null || true
  exit 1
fi
say "API healthy."

# 5. Wait for the web dev server (first compile can take a minute)
say "Waiting for web app (first compile may take up to 2 minutes)..."
for _ in $(seq 1 120); do
  if curl -fsS "http://localhost:$WEB_PORT" >/dev/null 2>&1; then WEB_OK=1; break; fi
  sleep 1
done
[ "${WEB_OK:-0}" = 1 ] && say "Web app ready." || say "Web app still compiling - check logs/web.log."

cat <<INFO

LifeCare is running
  Web app : http://localhost:$WEB_PORT
  API     : http://localhost:$API_PORT/api/v1  (health: /api/v1/health)
  Logs    : $LOG_DIR/api.log, $LOG_DIR/web.log

Demo accounts (password for all: LifeCare@2026)
  admin@lifecare.test         Admin (all clinics)
  manager@lifecare.test       Clinic manager (Hillview + Northgate)
  manager.rs@lifecare.test    Clinic manager (Riverside)
  reception@lifecare.test     Receptionist (Hillview)
  reception.ng@lifecare.test  Receptionist (Northgate)
  provider@lifecare.test      Provider (Hillview)

Seed or reset the demo database: (cd backend && npm run seed)
Stop: scripts/stop-lifecare.sh
INFO
