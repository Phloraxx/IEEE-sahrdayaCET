#!/usr/bin/env bash
# Full staging audit. Run from the repository root: scripts/audit/run-staging-audit.sh
#
# Creates temporary rows and sessions on STAGING and removes them again. It never
# touches production. Staging mail delivery is disabled, so nothing is emailed.
#
# Exit status: the audit FAILS (nonzero) if any pass fails. Passes accumulate:
# a failing pass is recorded and the remaining passes still run so one run
# reports every failure, then the script exits 1. Cleanup runs from an EXIT
# trap, so fixtures are removed on failure paths too. (F1: previously every
# pass exited 0 and this script always ended 0, so FAIL lines were invisible
# to any caller checking the exit code.)
set -uo pipefail

cd "$(dirname "$0")/../.."

# The container name changes on every Levelrail rollout and the database is
# wherever the container's SQLITE_PATH points, so both are resolved live rather
# than assumed from the retired Dokploy layout.
CONTAINER="${STAGING_CONTAINER:-$(docker ps -q --filter name=ieee-staging | head -1)}"
export STAGING_CONTAINER="$CONTAINER"
[[ -n "$CONTAINER" ]] || { echo "no running ieee-staging container found" >&2; exit 1; }
BASE="${BASE:-https://staging.ieeesahrdaya.com}"

mint() {
  docker exec -i "$CONTAINER" node --experimental-sqlite - < scripts/audit/mint.cjs >/dev/null
}
cleanup() {
  docker exec -i "$CONTAINER" node --experimental-sqlite - < scripts/audit/cleanup.cjs 2>/dev/null || true
}
trap cleanup EXIT

FAILED=0
run_pass() {
  local name="$1"; shift
  echo "==> $name"
  if "$@"; then
    echo "    ok: $name"
  else
    echo "    FAILED: $name (exit $?)" >&2
    FAILED=1
  fi
}

run_pass "mint fixtures (event + sessions)" mint

run_pass "deep HTTP/API audit" node scripts/audit/deep.mjs

# deep.mjs removes its own sessions at the end; mint again for the browser passes.
run_pass "mint sessions for the browser passes" mint

run_pass "admin route sweep" node scripts/audit/admin-sweep.mjs

run_pass "public UI, rails, mobile, theme" node scripts/audit/ui.mjs

run_pass "accessibility + SEO (axe-core)" node scripts/audit/a11y.mjs

if [[ "$FAILED" -ne 0 ]]; then
  echo "Staging audit FAILED (one or more passes failed; see above). Evidence: /tmp/opencode/staging-audit/" >&2
  exit 1
fi

echo "Staging audit complete. Evidence: /tmp/opencode/staging-audit/"
