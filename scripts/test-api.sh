#!/usr/bin/env bash
# Integration test: the app's Supabase backend code against a real PostgREST server
# (the REST layer Supabase uses) on a throwaway PostgreSQL database.
#
# Needs PostgreSQL binaries (see test-db.sh) and a PostgREST v12 binary:
#   POSTGREST_BIN=/path/to/postgrest npm run test:api
# Download: https://github.com/PostgREST/postgrest/releases
set -euo pipefail

if [ -z "${POSTGREST_BIN:-}" ] || [ ! -x "$POSTGREST_BIN" ]; then
  echo "Set POSTGREST_BIN to a PostgREST executable to run these tests." >&2
  exit 1
fi
PG_BIN="${PG_BIN:-$(dirname "$(command -v pg_ctl 2>/dev/null || ls /usr/lib/postgresql/*/bin/pg_ctl 2>/dev/null | sort -V | tail -1)")}"
PORT="${TEST_DB_PORT:-54330}"
API_PORT="${TEST_API_PORT:-54331}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
DATA="$TMP/data"
JWT_SECRET="test-secret-that-is-at-least-32-characters-long"

run_pg() {
  if [ "$(id -u)" = "0" ]; then chown -R postgres "$TMP"; runuser -u postgres -- "$@"; else "$@"; fi
}
cleanup() {
  [ -n "${PGRST_PID:-}" ] && kill "$PGRST_PID" 2>/dev/null || true
  run_pg "$PG_BIN/pg_ctl" -D "$DATA" -m fast stop >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

chmod 755 "$TMP"
run_pg "$PG_BIN/initdb" -D "$DATA" -U postgres --auth=trust >/dev/null
run_pg "$PG_BIN/pg_ctl" -D "$DATA" -o "-p $PORT -k $TMP -c listen_addresses=''" -l "$TMP/log" -w start >/dev/null

PSQL=("$PG_BIN/psql" -q -v ON_ERROR_STOP=1 -h "$TMP" -p "$PORT" -U postgres)
"${PSQL[@]}" -d postgres -c "create database api_test" >/dev/null
"${PSQL[@]}" -d api_test -f "$ROOT/tests/db/supabase-stub.sql" >/dev/null
for f in "$ROOT"/supabase/migrations/*.sql; do "${PSQL[@]}" -d api_test -f "$f" >/dev/null; done

cat > "$TMP/postgrest.conf" <<CONF
db-uri = "postgresql://authenticator@/api_test?host=$TMP&port=$PORT"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$JWT_SECRET"
server-port = $API_PORT
server-host = "127.0.0.1"
log-level = "error"
CONF
"$POSTGREST_BIN" "$TMP/postgrest.conf" > "$TMP/postgrest.log" 2>&1 &
PGRST_PID=$!
for _ in $(seq 1 50); do
  curl -s -o /dev/null "http://127.0.0.1:$API_PORT/" && break
  sleep 0.2
done

export DATABASE_URL="postgresql://postgres@localhost:$PORT/api_test?host=$TMP"
export POSTGREST_URL="http://127.0.0.1:$API_PORT"
export JWT_SECRET
npx vitest run tests/api "$@" || { echo "--- PostgREST log ---"; cat "$TMP/postgrest.log"; exit 1; }
