#!/usr/bin/env bash
#
# Deploy the IEEE Sahrdaya site without waiting for CI, on Levelrail.
#
# Two lanes, on purpose:
#
#   --staging    Build the commit checked out here and deploy it to the
#                `ieee-staging` Levelrail app, then verify the running build's
#                fingerprint. This is the scratch lane; production never follows
#                a local build.
#
#   --production Break-glass only. Deploy the digest CI already published for the
#                tree pinned to `deploy/production` to `ieee-prod`. It never
#                builds locally, so it can only ship what CI approved. Normal
#                releases go through a pull request and CD; use this for a CI
#                outage or an approved hotfix.
#
# The old Dokploy/Compose lane is gone with Dokploy (2026-12-05). This script
# talks to the local Levelrail control plane and its CLI.
#
#   ./scripts/deploy-local.sh --staging                 # build + deploy staging
#   ./scripts/deploy-local.sh --staging --skip-tests    # no typecheck/unit run
#   ./scripts/deploy-local.sh --production              # CI-approved digest
#   ./scripts/deploy-local.sh --dry-run                 # print the plan
#
# Requires: a clean worktree, docker, lrail (the Levelrail CLI), jq, curl.
# Staging builds locally; production only resolves the published digest.
#
set -euo pipefail

TARGET="staging"
SKIP_TESTS=0
ASSUME_YES=0
DRY_RUN=0
APP="ieee-staging"
SITE="https://staging.ieeesahrdaya.com"
IMAGE_REPO="ghcr.io/phloraxx/ieee-sahrdaya-web"

log()  { printf '%s\n' "$*"; }
die()  { printf 'deploy-local: %s\n' "$*" >&2; exit 1; }
usage() { sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'; exit 0; }

for arg in "$@"; do
  case "$arg" in
    --staging)    TARGET="staging" ;;
    --production) TARGET="production" ;;
    --skip-tests) SKIP_TESTS=1 ;;
    --yes|-y)     ASSUME_YES=1 ;;
    --dry-run)    DRY_RUN=1 ;;
    -h|--help)    usage ;;
    *) die "unknown argument: $arg (try --help)" ;;
  esac
done

command -v docker >/dev/null || die "docker is required"
command -v lrail   >/dev/null || die "lrail (Levelrail CLI) is required"
command -v jq      >/dev/null || die "jq is required"

[[ "$(git rev-parse --is-inside-work-tree 2>/dev/null)" == "true" ]] \
  || die "run this from the repository checkout"
if [[ "$DRY_RUN" != "1" ]]; then
  [[ -z "$(git status --porcelain)" ]] \
    || die "the worktree has uncommitted changes; commit or stash them first"
fi

SHA="$(git rev-parse HEAD)"
TREE="$(git rev-parse HEAD^{tree})"
SHORT="${SHA:0:8}"
WANT="$(printf 'ieee-tree\0%s' "$TREE" | sha256sum | cut -c1-16)"

fingerprint() {
  curl -fsS --max-time 15 "$1/healthz" | jq -r '.build // ""'
}

wait_healthy() {
  local id
  id="$(lrail apps deploys list "$APP" --json | jq -r '.[0].id')"
  [[ -n "$id" && "$id" != "null" ]] || die "could not read the deploy attempt for $APP"
  lrail apps deploys wait "$APP" "$id" --timeout 5m
}

if [[ "$TARGET" == "production" ]]; then
  APP="ieee-prod"
  SITE="https://ieeesahrdaya.com"
  PINNED="$(git rev-parse origin/deploy/production 2>/dev/null)" \
    || die "origin/deploy/production is not fetched; run: git fetch origin deploy/production"
  TREE="$(git rev-parse "$PINNED^{tree}")"
  WANT="$(printf 'ieee-tree\0%s' "$TREE" | sha256sum | cut -c1-16)"
  TAG="$IMAGE_REPO:tree-$TREE"
  log "production break-glass: commit $PINNED tree $TREE"
  if [[ "$DRY_RUN" == "1" ]]; then
    log "would deploy the published digest behind $TAG to $APP (confirm required)"
    exit 0
  fi
  DIGEST="$(docker buildx imagetools inspect "$TAG" --format '{{.Manifest.Digest}}' 2>/dev/null)" \
    || die "cannot resolve $TAG; is the tree image published and are you logged in to GHCR?"
  [[ -n "$DIGEST" ]] || die "empty digest for $TAG"
  if [[ "$ASSUME_YES" != "1" ]]; then
    printf 'Deploy CI image %s@%s to PRODUCTION? Type "yes": ' "$IMAGE_REPO" "$DIGEST"
    read -r answer
    [[ "$answer" == "yes" ]] || die "aborted"
  fi
  lrail apps deploy "$APP" --image "$IMAGE_REPO@$DIGEST" --confirm
  wait_healthy
else
  # Staging: the commit must exist on a remote so the deploy is reproducible.
  git branch -r --contains "$SHA" | grep -q . \
    || die "commit $SHA is not on any remote branch; push it first"
  IMAGE="ieee-sahrdaya-web:local-$SHORT"
  log "staging: commit $SHA tree $TREE -> $APP ($IMAGE)"
  if [[ "$DRY_RUN" == "1" ]]; then
    log "would build $IMAGE, run tests, deploy to $APP and verify build $WANT"
    exit 0
  fi
  if [[ "$SKIP_TESTS" != "1" ]]; then
    log "typecheck + unit tests (Bun 1.4.5, the CI pin)"
    npx --yes bun@1.4.5 run typecheck
    npx --yes bun@1.4.5 run test
  fi
  docker build \
    --build-arg GIT_COMMIT="$SHA" \
    --build-arg GIT_TREE="$TREE" \
    --build-arg GIT_BUILT_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    -t "$IMAGE" .
  lrail apps deploy "$APP" --image "$IMAGE"
  wait_healthy
fi

GOT="$(fingerprint "$SITE")"
log "healthz build: got '$GOT', want '$WANT'"
[[ "$GOT" == "$WANT" ]] || die "the running deployment does not report the release that was shipped"
log "deployed ${SHA:0:8} ($TARGET) and verified the fingerprint"
