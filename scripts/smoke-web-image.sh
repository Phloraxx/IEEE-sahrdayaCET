#!/usr/bin/env bash
set -euo pipefail
image="${1:?Specify the image to smoke-test}"
data=$(mktemp -d "${RUNNER_TEMP:-/tmp}/image-smoke.XXXXXX")
mkdir -p "$data/uploads"
chmod -R 777 "$data"
cid=$(docker run -d --rm -p 127.0.0.1:3999:3999 -v "$data":/app/data \
  -e PORT=3999 \
  -e SQLITE_PATH=/app/data/portal.db \
  -e UPLOADS_DIR=/app/data/uploads \
  -e DEPLOY_ENV=staging \
  -e SITE_URL=http://127.0.0.1:3999 \
  -e APP_URL=http://127.0.0.1:3999 \
  -e ALLOWED_ORIGINS=http://127.0.0.1:3999 \
  -e APP_SECRET=image-smoke-secret-0123456789abcdef \
  -e GOOGLE_CLIENT_ID=smoke.apps.example.test \
  -e GOOGLE_CLIENT_SECRET=smoke \
  -e CERTIFICATE_RENDER_CAPABILITY_KEY=image-smoke-render-0123456789abcdef \
  -e JOBS_ENABLED=0 \
  -e MAIL_DELIVERY_MODE=disabled \
  -e PAYMENTS_ENABLED=false \
  "$image")
trap 'docker stop "$cid" >/dev/null 2>&1 || true' EXIT
for attempt in $(seq 1 30); do
  if curl -fsS -o "$data/healthz.json" http://127.0.0.1:3999/healthz; then
    break
  fi
  sleep 2
done
jq -e '.ok == true and .service == "web" and .checks.database == "ok"' "$data/healthz.json"
for path in / /verify /events; do
  code=$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:3999$path")
  test "$code" = "200" || { echo "::error::$path returned $code from the built image"; docker logs "$cid"; exit 1; }
done
echo "image boots and serves the public surface"
