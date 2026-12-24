#!/usr/bin/env bash
# Runs the database tests against a throwaway local PostgreSQL server.
#
# Needs PostgreSQL 15+ binaries (initdb, pg_ctl). Set PG_BIN if they aren't on PATH,
# e.g. PG_BIN=/usr/lib/postgresql/16/bin npm run test:db
# Nothing outside a temporary directory is touched; the server is stopped afterwards.
set -euo pipefail

PG_BIN="${PG_BIN:-$(dirname "$(command -v pg_ctl 2>/dev/null || ls /usr/lib/postgresql/*/bin/pg_ctl 2>/dev/null | sort -V | tail -1)")}"
if [ ! -x "$PG_BIN/initdb" ]; then
  echo "Could not find PostgreSQL binaries. Set PG_BIN to the folder containing initdb and pg_ctl." >&2
  exit 1
fi

PORT="${TEST_DB_PORT:-54329}"
TMP="$(mktemp -d)"
DATA="$TMP/data"

# PostgreSQL refuses to run as root; in containers, run it as the postgres user.
run_pg() {
  if [ "$(id -u)" = "0" ]; then
    chown -R postgres "$TMP"
    runuser -u postgres -- "$@"
  else
    "$@"
  fi
}

cleanup() {
  run_pg "$PG_BIN/pg_ctl" -D "$DATA" -m fast stop >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

chmod 755 "$TMP"
run_pg "$PG_BIN/initdb" -D "$DATA" -U postgres --auth=trust >/dev/null
run_pg "$PG_BIN/pg_ctl" -D "$DATA" -o "-p $PORT -k $TMP -c listen_addresses=''" -l "$TMP/log" -w start >/dev/null

export DATABASE_URL="postgresql://postgres@localhost:$PORT/postgres?host=$TMP"
npx vitest run tests/db "$@"
