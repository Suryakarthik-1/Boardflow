#!/usr/bin/env bash
# Run after npm run build, with local test-only MongoDB and Redis running.
set -euo pipefail
cd "$(dirname "$0")/.."

work=$(mktemp -d)
pids=()
cleanup() {
  local result=$?
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  for pid in "${pids[@]}"; do wait "$pid" 2>/dev/null || true; done
  if (( result != 0 )); then
    for log in "$work"/*.log; do test ! -f "$log" || tail -n 40 "$log"; done
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT

export NODE_ENV=production AI_PROVIDER=mock EMBEDDING_PROVIDER=mock
export MONGODB_URI=mongodb://127.0.0.1:27017
export MONGODB_DB=boardflow_e2e
export REDIS_URL=redis://127.0.0.1:6379
export BOARDFLOW_TEST_ORIGIN=http://127.0.0.1:18081
export BOARDFLOW_PEER_ORIGIN=http://127.0.0.1:18082

for port in 18081 18082; do
  if curl --silent --max-time 1 "http://127.0.0.1:$port/health" >/dev/null; then
    printf 'Port %s already has an HTTP server; refusing to reuse it.\n' "$port" >&2
    exit 1
  fi
  PORT=$port node packages/server/dist/index.js >"$work/$port.log" 2>&1 &
  pids+=("$!")
done
for origin in "$BOARDFLOW_TEST_ORIGIN" "$BOARDFLOW_PEER_ORIGIN"; do
  curl --fail --silent --show-error --retry 30 --retry-connrefused --retry-delay 1 --max-time 2 "$origin/health"
  printf '\n'
done
npm run test:e2e -- "$@"
