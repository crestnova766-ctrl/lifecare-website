#!/usr/bin/env bash
# Stop the LifeCare API (:5001) and web dev server (:5173) started by scripts/start-lifecare.sh.
# Only processes LISTENING on those two ports are stopped.
set -uo pipefail

stop_port() {
  local port="$1" name="$2" pids
  pids="$(lsof -nP -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
  if [ -z "$pids" ]; then
    echo "$name (:$port) is not running."
    return
  fi
  echo "Stopping $name (:$port) pid(s): $pids"
  kill $pids 2>/dev/null || true
  for _ in 1 2 3 4 5; do
    sleep 1
    lsof -nP -tiTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1 || { echo "$name stopped."; return; }
  done
  echo "$name did not exit; sending SIGKILL."
  kill -9 $pids 2>/dev/null || true
}

stop_port 5001 "LifeCare API"
stop_port 5173 "LifeCare web"
