#!/usr/bin/env bash
# Migration rehearsal gate (F3).
#
# Boots the candidate image against a COPY of a previous-version database and
# verifies the in-boot forward migration brings it to the candidate
# SCHEMA_VERSION with integrity intact. Run this before promoting a digest
# whose SCHEMA_VERSION changed: a migration refusal otherwise surfaces only
# when the serving process boots against the only copy of production data
# (stop-first rollout, no automatic rollback across a schema bump).
#
# Modes:
#   --from-schema <schema.sql>   Build a scratch DB from a previous version's
#                                sqlite/schema.sql, then boot the candidate
#                                against a copy. This is what CD runs: it
#                                rehearses the migration mechanics
#                                (prev shape -> candidate) without needing
#                                production data on the runner. An empty DB
#                                proves the ladder runs; it does not prove
#                                it survives production row shapes.
#   --db <portal.db>             Boot the candidate against a copy of a real
#                                backup database (operator/host use; see
#                                docs/sqlite-migrations.md). Row counts per
#                                table are compared before/after.
#   --dry-run                    Validate inputs/tools and print the plan;
#                                no docker, no boot. Fail closed on bad input.
#
# Required with a boot mode: --image <candidate image> --expect-version <n>
# Optional: --from-version <n>  the previous release's SCHEMA_VERSION. In
#   --from-schema mode the scratch DB is stamped with it, so the candidate's
#   boot takes the real upgrade path (user_version=<n>) instead of the
#   shape-inferred "review" path an unmarked database takes. CD passes the
#   pinned production version. A from-version >= expect-version is a vacuous
#   rehearsal and fails closed.
# Optional: --keep-scratch (leave the scratch dir for inspection).
set -euo pipefail

MODE=""
SCHEMA=""
DB=""
IMAGE=""
EXPECT_VERSION=""
FROM_VERSION=""
DRY_RUN=0
KEEP_SCRATCH=0

fail() { echo "::error::migration rehearsal: $*" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --from-schema|--db|--image|--expect-version|--from-version)
      [[ $# -ge 2 ]] || fail "$1 requires a value"
      case "$1" in
        --from-schema) MODE="schema"; SCHEMA="$2" ;;
        --db) MODE="db"; DB="$2" ;;
        --image) IMAGE="$2" ;;
        --expect-version) EXPECT_VERSION="$2" ;;
        --from-version) FROM_VERSION="$2" ;;
      esac
      shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    --keep-scratch) KEEP_SCRATCH=1; shift ;;
    -h|--help) sed -n '2,32p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[[ -n "$EXPECT_VERSION" ]] || fail "--expect-version is required"
[[ "$EXPECT_VERSION" =~ ^[0-9]+$ ]] || fail "--expect-version must be a number, got '$EXPECT_VERSION'"
if [[ -n "$FROM_VERSION" ]]; then
  [[ "$FROM_VERSION" =~ ^[0-9]+$ ]] || fail "--from-version must be a number, got '$FROM_VERSION'"
  [[ $((10#$FROM_VERSION)) -lt $((10#$EXPECT_VERSION)) ]] \
    || fail "--from-version ($FROM_VERSION) must be below --expect-version ($EXPECT_VERSION); an equal or newer scratch database makes the rehearsal vacuous"
fi
if [[ "$MODE" == "schema" ]]; then
  [[ -f "$SCHEMA" ]] || fail "--from-schema file not found: $SCHEMA"
elif [[ "$MODE" == "db" ]]; then
  [[ -f "$DB" ]] || fail "--db file not found: $DB"
else
  fail "one of --from-schema <schema.sql> or --db <portal.db> is required"
fi

py() { python3 - "$@" <<'PY'
import sqlite3, sys
from urllib.parse import quote
cmd = sys.argv[1]
path = sys.argv[2]
if cmd == "apply":
    # path is a .sql file, not a database: do not open it as one.
    con2 = sqlite3.connect(sys.argv[3])
    with open(path) as f:
        con2.executescript(f.read())
    con2.commit(); con2.close()
elif cmd == "stamp":
    con = sqlite3.connect(path)
    con.execute(f"PRAGMA user_version = {int(sys.argv[3])}")
    con.commit(); con.close()
elif cmd == "copy":
    # Online-backup copy: consistent even when the source has a live WAL
    # sidecar, unlike `cp` of the .db file alone (which drops it).
    src = sqlite3.connect(f"file:{quote(path)}?mode=ro", uri=True)
    dst = sqlite3.connect(sys.argv[3])
    src.backup(dst)
    dst.close(); src.close()
else:
    con = sqlite3.connect(f"file:{quote(path)}?mode=ro", uri=True)
    if cmd == "version":
        print(con.execute("PRAGMA user_version").fetchone()[0])
    elif cmd == "integrity":
        print(con.execute("PRAGMA integrity_check").fetchone()[0])
    elif cmd == "counts":
        tables = [r[0] for r in con.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
        for t in tables:
            qt = chr(34) + t.replace(chr(34), chr(34) * 2) + chr(34)
            print(t + "=" + str(con.execute("SELECT COUNT(*) FROM " + qt).fetchone()[0]))
    con.close()
PY
}

if [[ "$DRY_RUN" == "1" ]]; then
  command -v python3 >/dev/null || fail "python3 is required"
  if [[ "$MODE" == "schema" ]]; then
    grep -q "CREATE TABLE" "$SCHEMA" || fail "schema file has no CREATE TABLE: $SCHEMA"
    if [[ -n "$FROM_VERSION" ]]; then
      echo "dry-run: build scratch DB from $SCHEMA, stamp it user_version=$FROM_VERSION, boot ${IMAGE:-<image>} against a copy, expect user_version=$EXPECT_VERSION"
    else
      echo "dry-run: build scratch DB from $SCHEMA, boot ${IMAGE:-<image>} against a copy, expect user_version=$EXPECT_VERSION (no --from-version: shape-inferred classification)"
    fi
  else
    [[ "$(py integrity "$DB")" == "ok" ]] || fail "--db is not a healthy SQLite database: $DB"
    echo "dry-run: boot ${IMAGE:-<image>} against a copy of $DB, expect user_version=$EXPECT_VERSION and preserved row counts"
  fi
  echo "dry-run: inputs valid (no boot performed)"
  exit 0
fi

# Real rehearsal.
[[ -n "$IMAGE" ]] || fail "--image is required unless --dry-run"
command -v docker >/dev/null || fail "docker is required for a real rehearsal"
command -v python3 >/dev/null || fail "python3 is required"

SCRATCH="$(mktemp -d "${TMPDIR:-/tmp}/ieee-migration-rehearsal.XXXXXX")"
cleanup() {
  docker rm -f ieee-migration-rehearsal >/dev/null 2>&1 || true
  if [[ "$KEEP_SCRATCH" == "1" ]]; then
    echo "scratch kept at: $SCRATCH"
  else
    rm -rf "$SCRATCH"
  fi
}
trap cleanup EXIT

mkdir -p "$SCRATCH/data"
# The candidate image runs as the unprivileged `node` user (uid 1000), but
# the scratch tree is created by the invoking user (mktemp makes it 0700).
# SQLite needs write access to the directory (WAL sidecars) and the
# database file, so a rehearsal as shipped could never boot — it only ever
# passed --dry-run. In --db mode the scratch file is a copy of a real
# backup: never make it world-readable; the docker chown below (after the
# copy exists) hands it to the image user instead. Schema mode builds an
# empty throwaway DB, where relaxing modes is safe.
if [[ "$MODE" == "schema" ]]; then
  chmod 0777 "$SCRATCH/data"
fi
TARGET="$SCRATCH/data/portal.db"
if [[ "$MODE" == "schema" ]]; then
  py apply "$SCHEMA" "$TARGET"
  # schema.sql carries no user_version marker, so an unstamped scratch DB is
  # classified by shape inference ("review"), not by the production upgrade
  # path. Stamp the previous version when known so the rehearsal exercises
  # the path production will actually take.
  if [[ -n "$FROM_VERSION" ]]; then
    py stamp "$TARGET" "$FROM_VERSION"
  else
    echo "::warning::migration rehearsal: no --from-version given; classification will be shape-inferred, not the production upgrade path"
  fi
  BEFORE_VERSION="$(py version "$TARGET")"
else
  py copy "$DB" "$TARGET"
  BEFORE_VERSION="$(py version "$TARGET")"
  py counts "$TARGET" > "$SCRATCH/counts-before.txt"
fi
[[ "$BEFORE_VERSION" =~ ^[0-9]+$ ]] || fail "could not read scratch user_version"
if [[ -n "$FROM_VERSION" && $((10#$BEFORE_VERSION)) -ne $((10#$FROM_VERSION)) ]]; then
  fail "scratch user_version is $BEFORE_VERSION, expected the stamped --from-version $FROM_VERSION"
fi
[[ $((10#$BEFORE_VERSION)) -lt $((10#$EXPECT_VERSION)) ]] \
  || fail "scratch database is already at user_version=$BEFORE_VERSION (expect $EXPECT_VERSION); the rehearsal would prove nothing"
echo "rehearsal: database at user_version=$BEFORE_VERSION; candidate expects $EXPECT_VERSION"
if [[ "$MODE" == "schema" ]]; then
  chmod 0666 "$TARGET"
else
  # Hand the backup copy to the image's `node` user (uid 1000) instead of
  # relaxing its mode: the copy holds real data for the rehearsal's life.
  docker run --rm --user root --entrypoint chown -v "$SCRATCH/data:/app/data" "$IMAGE" 1000:1000 /app/data /app/data/portal.db \
    || fail "could not chown the scratch database for the image user"
  chmod 0700 "$SCRATCH/data"
  chmod 0600 "$TARGET"
fi

# Boot the candidate with rehearsal-only placeholder config (never secrets).
# DEPLOY_ENV=staging keeps the production storage guard out of the way; the
# schema migration path under test is identical.
docker rm -f ieee-migration-rehearsal >/dev/null 2>&1 || true
docker run -d --name ieee-migration-rehearsal \
  -v "$SCRATCH/data:/app/data" \
  -p 127.0.0.1::3000 \
  -e NODE_ENV=production \
  -e DEPLOY_ENV=staging \
  -e PORT=3000 \
  -e JOBS_ENABLED=0 \
  -e SQLITE_PATH=/app/data/portal.db \
  -e UPLOADS_DIR=/app/data/uploads \
  -e APP_SECRET=rehearsal-only-placeholder-secret-0123456789abcdef \
  -e GOOGLE_CLIENT_ID=rehearsal-placeholder \
  -e GOOGLE_CLIENT_SECRET=rehearsal-placeholder \
  -e APP_URL=http://127.0.0.1:3000 \
  -e ALLOWED_ORIGINS=http://127.0.0.1:3000 \
  -e MAIL_DELIVERY_MODE=disabled \
  "$IMAGE" >/dev/null

PORT_HINT="$(docker port ieee-migration-rehearsal 3000/tcp | head -1)"
HOST_PORT="${PORT_HINT##*:}"
[[ -n "$HOST_PORT" ]] || fail "could not determine the rehearsal container port"

ready=0
for _ in $(seq 1 30); do
  if curl --max-time 3 -fsS "http://127.0.0.1:${HOST_PORT}/healthz" >/dev/null 2>&1; then
    ready=1; break
  fi
  sleep 2
done
if [[ "$ready" != "1" ]]; then
  docker logs ieee-migration-rehearsal >&2 || true
  fail "candidate did not become ready against the previous-version database (migration likely refused at boot)"
fi
echo "rehearsal: candidate booted and reported ready"

docker stop -t 20 ieee-migration-rehearsal >/dev/null

AFTER_VERSION="$(py version "$TARGET")"
[[ "$AFTER_VERSION" == "$EXPECT_VERSION" ]] \
  || fail "user_version after boot is $AFTER_VERSION, expected $EXPECT_VERSION"
INTEGRITY="$(py integrity "$TARGET")"
[[ "$INTEGRITY" == "ok" ]] || fail "integrity_check after migration: $INTEGRITY"

if [[ "$MODE" == "db" ]]; then
  py counts "$TARGET" > "$SCRATCH/counts-after.txt"
  # A forward step may add tables; every pre-existing table's row count must
  # be preserved. New tables (absent before) are allowed.
  while IFS='=' read -r table count; do
    after="$(grep -E "^${table}=" "$SCRATCH/counts-after.txt" | cut -d= -f2 || true)"
    [[ -n "$after" ]] || fail "table $table disappeared during migration"
    [[ "$after" == "$count" ]] || fail "table $table row count changed: $count -> $after"
  done < "$SCRATCH/counts-before.txt"
  echo "rehearsal: all pre-existing table row counts preserved"
fi

echo "migration rehearsal PASSED (user_version $BEFORE_VERSION -> $AFTER_VERSION, integrity ok)"
