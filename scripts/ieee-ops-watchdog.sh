#!/usr/bin/env bash
set -euo pipefail
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

REPO="${IEEE_WATCHDOG_REPO:-Phloraxx/IEEE-sahrdayaCET}"
APP_LABEL="${IEEE_APP_LABEL:-platform-reserved.app=ieee-prod}"
HEALTHZ_URL="${IEEE_HEALTHZ_URL:-http://127.0.0.1:8088/healthz}"
HEALTHZ_HOST="${IEEE_HEALTHZ_HOST:-ieeesahrdaya.com}"
DISK_MAX_PERCENT="${IEEE_DISK_MAX_PERCENT:-85}"
BACKUP_MAX_AGE_SECONDS="${IEEE_BACKUP_MAX_AGE_SECONDS:-108000}"   # 30h
DRY_RUN="${IEEE_WATCHDOG_DRY_RUN:-0}"
TITLE="[ops] IEEE production watchdog alert"
STATE_FILE="${IEEE_WATCHDOG_STATE_FILE:-/home/drvij/ieee-backups/watchdog.state}"
failures=()

add_failure() { failures+=("$1"); }

usage=$(df -P / | awk 'NR==2 {gsub("%", "", $5); print $5}')
if [[ ! "$usage" =~ ^[0-9]+$ ]] || (( usage >= DISK_MAX_PERCENT )); then
  add_failure "Disk usage is at or above ${DISK_MAX_PERCENT}%, or it could not be read."
fi

# Dead-man check for both offsite backup jobs.
IMPORTANT_DIR="${IMPORTANT_BACKUP_DIR:-/home/drvij/backups/important}"
latest_important=$(find "$IMPORTANT_DIR" -maxdepth 1 -name 'important-*.tar.gz.enc' \
  -printf '%T@\n' 2>/dev/null | sort -nr | head -1 || true)
if [[ -z "$latest_important" ]]; then
  add_failure "No important-backup artifact found in ${IMPORTANT_DIR}."
else
  artifact_age=$(( $(date +%s) - ${latest_important%%.*} ))
  if (( artifact_age > BACKUP_MAX_AGE_SECONDS )); then
    add_failure "The important-backup artifact has exceeded the freshness budget."
  fi
fi

LEVELRAIL_BACKUP_DIR="${LEVELRAIL_BACKUP_DIR:-/home/drvij/backups/levelrail}"
# The host backup logs this line only after both remote uploads complete.
# A newly sealed local archive is insufficient evidence by itself.
latest_upload=$(awk '
  /^[0-9-]+ uploaded s3:\/\// { day=$1 }
  /=== levelrail-backup ok ===/ && substr($1, 1, 10) == day { completed=$1 }
  END { print completed }
' "$LEVELRAIL_BACKUP_DIR/backup.log" 2>/dev/null || true)
uploaded_at=$(date -d "$latest_upload" +%s 2>/dev/null || true)
if [[ ! "$latest_upload" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T || ! "$uploaded_at" =~ ^[0-9]+$ ]]; then
  add_failure "No completed Levelrail offsite upload was recorded."
elif (( $(date +%s) - uploaded_at > BACKUP_MAX_AGE_SECONDS )); then
  add_failure "The last completed Levelrail offsite upload has exceeded the freshness budget."
fi

# The upload proves a copy was handed to the store. Only a drill proves it can
# be read back, decrypted and restored. A missing or stale drill is itself an
# alert rather than silence.
DRILL_DIR="${LEVELRAIL_DRILL_MARKER_DIR:-${LEVELRAIL_BACKUP_DIR}/verify}"
DRILL_MAX_AGE_SECONDS="${LEVELRAIL_DRILL_MAX_AGE_SECONDS:-691200}"   # 8 days
latest_drill=$(find "$DRILL_DIR" -maxdepth 1 -name 'ieee-offsite-drill-*.json' \
  -printf '%T@\n' 2>/dev/null | sort -nr | head -1 || true)
if [[ -z "$latest_drill" ]]; then
  add_failure "No offsite restore drill has been recorded in ${DRILL_DIR}."
else
  drill_age=$(( $(date +%s) - ${latest_drill%%.*} ))
  if (( drill_age > DRILL_MAX_AGE_SECONDS )); then
    add_failure "The newest offsite restore drill has exceeded its freshness budget."
  elif ! python3 - "$DRILL_DIR" <<'PY'
import json, sys
from pathlib import Path
files = sorted(Path(sys.argv[1]).glob("ieee-offsite-drill-*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
if not files:
    raise SystemExit(1)
data = json.loads(files[0].read_text(encoding="utf-8"))
raise SystemExit(0 if data.get("restoreChecked") is True and data.get("proof") == "read-back" else 1)
PY
  then
    add_failure "The newest offsite restore drill is not a verified read-back."
  fi
fi

# Single-writer check for live Levelrail ieee-prod container.
mapfile -t prod_containers < <(docker ps --filter "label=${APP_LABEL}" --format '{{.Names}}' 2>/dev/null || true)
if (( ${#prod_containers[@]} == 0 )); then
  add_failure "No running Levelrail container matching ${APP_LABEL}."
elif (( ${#prod_containers[@]} > 1 )); then
  add_failure "Multiple running containers matching ${APP_LABEL}: ${prod_containers[*]}."
else
  c="${prod_containers[0]}"
  state=$(docker inspect -f '{{.State.Status}}' "$c")
  oom=$(docker inspect -f '{{.State.OOMKilled}}' "$c")
  if [[ "$state" != "running" || "$oom" != "false" ]]; then
    add_failure "Container ${c}: state=${state}, oom=${oom}."
  fi
fi

# Readiness probe through Levelrail Caddy ingress.
healthz_body=$(curl -fsS -m 10 -H "Host: ${HEALTHZ_HOST}" "$HEALTHZ_URL" 2>/dev/null || true)
if [[ -z "$healthz_body" ]]; then
  add_failure "Healthz probe failed against ${HEALTHZ_URL} (Host: ${HEALTHZ_HOST})."
else
  ok=$(python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print("1" if d.get("ok") and d.get("checks",{}).get("database")=="ok" else "0")' <<<"$healthz_body" 2>/dev/null || echo "0")
  if [[ "$ok" != "1" ]]; then
    add_failure "Healthz reported the application database unavailable."
  fi
  if [[ "$(jq -r '.checks.jobs // "fail"' <<<"$healthz_body" 2>/dev/null)" != "ok" ]]; then
    add_failure "The application job scheduler is degraded."
  fi
  if [[ "$(jq -r '.checks.payments // "ok"' <<<"$healthz_body" 2>/dev/null)" == "warn" ]]; then
    add_failure "Payment reconciliation is degraded. Consult the authorized data-health page."
  fi
  if [[ "$(jq -r '.checks.backups // "ok"' <<<"$healthz_body" 2>/dev/null)" == "fail" ]]; then
    add_failure "The in-application backup has exceeded the freshness budget."
  fi
fi

timestamp=$(date -u +'%Y-%m-%dT%H:%M:%SZ')
if (( ${#failures[@]} > 0 )); then
  fingerprint=$(printf '%s\n' "${failures[@]}" | sha256sum | cut -d' ' -f1)
  body="Production watchdog observed these problems at ${timestamp}:"
  for failure in "${failures[@]}"; do body+=$'\n- '"$failure"; done
else
  fingerprint=healthy
  body="Production watchdog checks passed at ${timestamp}."
fi

if [[ "$DRY_RUN" == "1" ]]; then
  printf '%s\n' "$body"
  if [[ "$fingerprint" == healthy ]]; then exit 0; fi
  exit 1
fi

old_fingerprint=""
issue_number=""
if [[ -r "$STATE_FILE" ]]; then
  read -r old_fingerprint issue_number < "$STATE_FILE" || true
fi
if [[ "$fingerprint" == "$old_fingerprint" ]]; then
  if [[ "$fingerprint" == healthy ]]; then exit 0; fi
  exit 1
fi

if [[ -z "$issue_number" ]]; then
  issue_number=$(gh issue list --repo "$REPO" --state open --search 'IEEE production watchdog alert in:title' \
    --json number,title --jq 'map(select(.title=="[ops] IEEE production watchdog alert")) | .[0].number // empty')
fi
if [[ "$fingerprint" == healthy ]]; then
  if [[ -n "$issue_number" ]]; then
    gh issue close "$issue_number" --repo "$REPO" --comment "$body" >/dev/null
  fi
  issue_number=""
elif [[ -n "$issue_number" ]]; then
  gh issue comment "$issue_number" --repo "$REPO" --body "$body" >/dev/null
else
  issue_url=$(gh issue create --repo "$REPO" --title "$TITLE" --body "$body")
  issue_number="${issue_url##*/}"
fi

umask 077
state_tmp=$(mktemp "${STATE_FILE}.XXXXXX")
printf '%s %s\n' "$fingerprint" "$issue_number" > "$state_tmp"
mv "$state_tmp" "$STATE_FILE"
logger -t ieee-ops-watchdog "$body"
printf '%s\n' "$body"
[[ "$fingerprint" == healthy ]]
