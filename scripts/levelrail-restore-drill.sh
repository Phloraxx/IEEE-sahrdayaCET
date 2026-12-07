#!/usr/bin/env bash
#
# Weekly offsite restore drill for the Levelrail backup set.
#
# This is the assurance the nightly upload log cannot give: it proves the object
# actually exists in the bucket, that its bytes match the detached SHA-256, that
# it authenticates and decrypts, that it extracts, and that every database in it
# passes SQLite's own integrity check. It never touches production storage and
# never restores into a live directory.
#
# Run:  scripts/levelrail-restore-drill.sh [--dry-run]
# Cron: 30 5 * * 0  (Sunday, after the 04:40 nightly backup)
#
# Exits non-zero on any failure. Writes a marker under $MARKER_DIR that the ops
# watchdog reads; a missing or stale marker is itself an alert.
set -euo pipefail

HOME_DIR="/home/drvij"
WORK="${HOME_DIR}/backups/levelrail"
B2_ENV="${HOME_DIR}/.config/backup/b2.env"
SEAL="${HOME_DIR}/bin/levelrail-seal.py"
VERIFY_SQLITE="${HOME_DIR}/bin/levelrail-verify-sqlite.py"
MARKER_WRITER="$(cd "$(dirname "$0")" && pwd)/backup-offsite-verify.sh"
MARKER_DIR="${LEVELRAIL_DRILL_MARKER_DIR:-${WORK}/verify}"
LOCK="${XDG_RUNTIME_DIR:-/tmp}/levelrail-restore-drill.lock"
LOG="${WORK}/restore-drill.log"
DRY_RUN=0
[ "${1:-}" = "--dry-run" ] && DRY_RUN=1

mkdir -p "$MARKER_DIR"
chmod 700 "$MARKER_DIR" 2>/dev/null || true
log() {
  local line
  line="$(date -u +%Y-%m-%dT%H:%M:%SZ) $*"
  printf '%s\n' "$line"
  printf '%s\n' "$line" >> "$LOG"
}

for f in "$B2_ENV" "$SEAL" "$VERIFY_SQLITE" "$MARKER_WRITER"; do
  [ -r "$f" ] || { log "ERROR: missing $f"; exit 2; }
done
command -v python3 >/dev/null || { log "ERROR: python3 missing"; exit 2; }
command -v sha256sum >/dev/null || { log "ERROR: sha256sum missing"; exit 2; }

exec 9>"$LOCK"
flock -n 9 || { log "another drill holds the lock, exiting"; exit 0; }

if [ "$DRY_RUN" = "1" ]; then
  log "dry-run: would download the newest levelrail/*.tar.gz.enc, verify its sha256, unseal, extract and integrity-check every database"
  exit 0
fi

TMP="$(mktemp -d "${WORK}/drill.XXXXXX")"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT INT TERM

# Select and download the newest remote archive + detached checksum.
python3 - "$B2_ENV" "$TMP" <<'PY'
import os, sys, boto3
from botocore.config import Config

env_path, out_dir = sys.argv[1], sys.argv[2]
env = {}
for line in open(env_path):
    line = line.strip().removeprefix("export ").strip()
    if line and not line.startswith("#") and "=" in line:
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")

bucket = env.get("B2_BUCKET", "dokploy-backupsss")
client = boto3.client(
    "s3",
    endpoint_url=f"https://{env['B2_ENDPOINT']}",
    aws_access_key_id=env["B2_KEY_ID"],
    aws_secret_access_key=env["B2_APP_KEY"],
    config=Config(signature_version="s3v4", retries={"max_attempts": 5, "mode": "adaptive"}),
)
paginator = client.get_paginator("list_objects_v2")
newest = None
for page in paginator.paginate(Bucket=bucket, Prefix="levelrail/"):
    for item in page.get("Contents", []):
        key = item["Key"]
        if key.endswith(".tar.gz.enc") and (newest is None or item["LastModified"] > newest["LastModified"]):
            newest = item
if newest is None:
    raise SystemExit("no levelrail/*.tar.gz.enc object found in the bucket")

key = newest["Key"]
name = key.rsplit("/", 1)[-1]
archive = os.path.join(out_dir, name)
head = client.head_object(Bucket=bucket, Key=key)
client.download_file(bucket, key, archive)
client.download_file(bucket, key + ".sha256", archive + ".sha256")
size = os.path.getsize(archive)
if size != head["ContentLength"]:
    raise SystemExit(f"downloaded size {size} != remote ContentLength {head['ContentLength']}")
with open(os.path.join(out_dir, "remote-key"), "w", encoding="utf-8") as handle:
    handle.write(key)
PY

archive="$(find "$TMP" -maxdepth 1 -name '*.tar.gz.enc' | head -1)"
remote_key="$(cat "$TMP/remote-key" 2>/dev/null || true)"
[ -n "$archive" ] && [ -n "$remote_key" ] || { log "ERROR: archive download did not complete"; exit 1; }
log "downloaded s3://$remote_key ($(stat -c %s "$archive") bytes)"

# Checksum, authentication, extraction.
( cd "$TMP" && sha256sum -c "$(basename "$archive").sha256" ) || { log "ERROR: sha256 mismatch"; exit 1; }
python3 "$SEAL" unseal "$archive" "$TMP/archive.tar.gz" || { log "ERROR: unseal/MAC failed"; exit 1; }
mkdir -p "$TMP/extract"
tar -xzf "$TMP/archive.tar.gz" -C "$TMP/extract"

found=0
while IFS= read -r db; do
  found=$((found + 1))
  python3 "$VERIFY_SQLITE" "$db" >/dev/null || { log "ERROR: SQLite integrity failed for ${db#"$TMP/extract/"}"; exit 1; }
done < <(find "$TMP/extract" \( -name '*.db' -o -name '*.sqlite3' \) -type f 2>/dev/null)
[ "$found" -gt 0 ] || { log "ERROR: no database found in the archive"; exit 1; }

prod_db="$(find "$TMP/extract" -path '*ieee-prod*' -name 'portal.db' -type f | head -1)"
[ -n "$prod_db" ] || { log "ERROR: the IEEE production database is missing from the archive"; exit 1; }
uploads="$(find "$TMP/extract" -path '*ieee-prod*' -type d -name uploads | head -1)"
[ -n "$uploads" ] || { log "ERROR: the IEEE production uploads directory is missing"; exit 1; }
ucount="$(find "$uploads" -type f 2>/dev/null | wc -l)"
[ "$ucount" -gt 0 ] || { log "ERROR: the IEEE production uploads directory is empty"; exit 1; }

# Record the drill in the same marker format the watchdog already understands.
"$MARKER_WRITER" --mode drill --archive "$archive" --read-back "$archive" \
  --target "s3://$remote_key" --restore-checked --marker-dir "$MARKER_DIR" >/dev/null \
  || { log "ERROR: could not write the drill marker"; exit 1; }

log "PASSED ($found database(s), ${ucount} upload file(s)) from s3://$remote_key"
