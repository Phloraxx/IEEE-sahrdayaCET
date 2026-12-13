# Deployment

## Deployment platform (2026-12)

The live platform is **Levelrail**: `ieee-prod` (ieeesahrdaya.com) and
`ieee-staging` (staging.ieeesahrdaya.com) each run one single-replica
stop-first container (`deploy.stop_first_default=true`) of the published image,
with digest-pinned releases. Production deploys only through CD's explicit image
deploy after the GitHub `Production` environment gate. Staging runs explicitly selected candidates.

**Dokploy was decommissioned on 2026-12-05.** Its control-plane and PostgreSQL
containers, Compose records, Swarm services, webhook secrets, project networks
and `/etc/dokploy` metadata were removed; recovery archives remain under
`/home/drvij/ieee-backups/dokploy-*20261205*`. Do not reinstall or re-enable it.

## Runtime images

### Web

The web image installs and builds with Bun 1.4.5. The final SSR runtime is Node 22 Alpine.

Node is intentional: runtime smoke testing showed that serving React Router SSR under Bun selected React DOM's Bun server build, which did not provide the stream API the Express server entrypoint expects.

### Retired backend

The pre-SQLite backend (PocketBase) was removed from the repository on
2026-12-01, together with its hooks, migrations, runtime image and Compose
service. Its last tree is preserved by the git tag `legacy/pocketbase-final`,
which is where an operator finds it if a rollback rehearsal ever needs it.

The host still carries the frozen `<project>_pb_data` volumes from before the
cutover. Nothing starts, routes to or reads them. Do not delete them as part of
a tidy-up: their data is the record of what the old service held, and a database
rollback is a restore from backup (see **Rollback**), never a swap back.

## Levelrail apps and environment

Production and staging are Levelrail apps (`ieee-prod`, `ieee-staging`);
`docker-compose.yml` remains the service topology for local runs and
`scripts/deploy-local.sh`.

Required environment values:

```text
DEPLOY_ENV=production|staging
SITE_URL=https://...
SITE_HOST=ieeesahrdaya.com|staging.ieeesahrdaya.com
ROUTER_KEY=ieee-production-web|ieee-staging-web
SQLITE_DATA_DIR=/srv/ieee/data
UPLOADS_HOST_DIR=/srv/ieee/data/uploads
CERTIFICATE_RENDER_CAPABILITY_KEY=<32+ character high-entropy key, unique per environment>
```

`SITE_HOST` and `ROUTER_KEY` are consumed by `docker-compose.yml`, not by the
app. Both are required (`${VAR:?…}`), so a deploy missing either fails before
anything starts instead of routing the wrong host. `SQLITE_DATA_DIR` and
`UPLOADS_HOST_DIR` are the host paths bind-mounted into the web container.

The app server also requires:

```text
APP_SECRET=<openssl rand -base64 48>
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
APP_URL=https://<same host as SITE_HOST>
ALLOWED_ORIGINS=https://<same host as SITE_HOST>
TRUST_PROXY=1   # only behind Cloudflare -> Caddy; unset fails closed (rate limiting)
SQLITE_PATH=/app/data/portal.db
UPLOADS_DIR=/app/data/uploads
```

Optional backend integrations are configured only where enabled:

```text
PAYGATE_URL
PAYGATE_API_KEY
PAYGATE_WEBHOOK_SECRET
PAYGATE_REGISTRATION_GRACE_SECONDS
PAYGATE_WEBHOOK_TOLERANCE_SECONDS
PAYGATE_CLIENT_NAMESPACE

FOOTBALL_DATA_API_TOKEN
SMTP_HOST
SMTP_PORT
SMTP_USERNAME
SMTP_PASSWORD
SMTP_FROM
```
`PAYGATE_WEBHOOK_TOLERANCE_SECONDS` defaults to 300 seconds and is capped at
900 seconds by the runtime. `PAYGATE_URL` must be HTTPS except for loopback
or `host.docker.internal` fake-provider endpoints used by local/CI tests.

Never reuse a production encryption key, OAuth application, payment secret, SMTP credential, database directory or uploads directory in staging.

### Staging integration isolation

The rule above is enforced where it can be, and left as an operator action where
this repository cannot reach.

**Enforced in code** (`src/server/integrations.server.ts`, applied at boot):

- **PayGate.** Paid registration initiation requires `PAYGATE_SANDBOX=true`.
  Without it every environment refuses initiation; the reason appears in
  `/admin/settings` and in the boot log as `[boot] integrations: paygate=blocked`.
  There is no way for the runtime to tell a live endpoint from a sandbox one by
  looking at it, so this is a declaration, not a heuristic. A staging stack that
  inherited a production `.env` therefore cannot create real payment sessions;
  the webhook route still verifies and parks money, it never initiates.
- **Mail.** `live` was already refused outside `DEPLOY_ENV=production`; the
  `allowlist` and `redirect` modes rewrite the recipient and add a TEST banner.
  The guard additionally reports a staging stack whose mail transport is
  configured with a non-`disabled` mode, so an inherited relay is visible rather
  than assumed harmless.

**Not enforced here, and left for the operator** (no credential was read,
changed, rotated or probed while writing this):

1. Staging has its own PayGate sandbox merchant, API key and webhook secret in
   the Levelrail `ieee-staging` app environment, and `PAYGATE_SANDBOX=true`
   referring to it. Until then staging simply has no paid flow.
2. Staging has a disposable SMTP relay and credentials of its own, with
   `MAIL_DELIVERY_MODE` set to `disabled` or `allowlist` (one or two operator
   inboxes).
3. Staging Google OAuth is a separate client with only the staging redirect URI.
   Today the same client serves both hosts; tightening it needs the Google
   console and stays an operator step.
4. Rotation of any credential that was ever shared between the two environments.

Each of these is a change to the Levelrail staging app environment or a provider
console, not to the repository. Production is unaffected: its configuration is
unchanged by this section, and the guard never contacts a provider.

## Outbound mail

Ticket, receipt and certificate email is sent by the app server through the
shared mail worker (`src/server/mail`).

The relay is Google Workspace: `smtp.gmail.com:587`, STARTTLS, the full Gmail
address as `SMTP_USERNAME`, and a Google App Password as `SMTP_PASSWORD`.
Keeping the relay means Google still signs the messages, so SPF and DKIM do not
change.

The safety policy:

| `MAIL_DELIVERY_MODE` | Behaviour |
| --- | --- |
| unset / `disabled` | nothing is transmitted; queued rows stay pending |
| `allowlist` | only addresses in `MAIL_ALLOWLIST`, with a TEST banner |
| `redirect` | everything goes to `MAIL_REDIRECT_TO`, banner names the intended recipient |
| `live` | real delivery, only when `DEPLOY_ENV=production` |

`live` outside production is refused, not treated as permission. Staging should
use `allowlist` with one or two operator inboxes.

Delivery is driven by the app's own job runner (see **Scheduled work** below),
never inside the request that queued the row. `scripts/notifications/send-notifications.ts`
remains for a manual pass or a one-off probe.

The worker claims a row with a conditional `UPDATE`, sends it, and records
`sent` or `failed` with the exact error. Transient failures retry with backoff
(1m, 5m, 15m, 1h, 3h, 6h) up to 8 attempts; a revoked credential, a finished
event or a missing transport fails once and stops. Gmail accepts roughly 2,000
messages a day on Workspace (500 on consumer Gmail); one pass sends 25, so a
131-recipient batch drains over a few minutes without hammering the relay.

The admin **Send & delivery** panel reports the mode, the resolved recipient and
the SMTP host. A successful handoff means the relay accepted the message — not
that the inbox delivered it.

Before enabling live mail, confirm DKIM, return-path SPF/MX and DMARC are
published for the sending domain. Start DMARC monitoring with
`v=DMARC1; p=none;`, then tighten once legitimate traffic aligns.

## Scheduled work

The web process owns its clock (`src/server/jobs/scheduler.server.ts`); there is
no host cron entry. Every wall-clock minute it runs whatever is due:

| Job | Cadence | What it does |
| --- | --- | --- |
| Notification outbox | every minute, 25 rows | sends due ticket / receipt / certificate mail |
| Payment expiry | every minute | polls due sessions in fair order and releases eligible seats after reconciliation |
| Session pruning | hourly | deletes expired session rows |
| Backup | daily (24h since the newest archive) | worker thread snapshots and checks SQLite, counts uploads, then the scheduler archives and rotates |
| Maintenance | weekly | `PRAGMA optimize` + a WAL checkpoint |

Why in-process: the timer ships with the app, reads the same environment and
cannot drift from the schema. The cost is a **single-instance assumption** — the
compose stack runs one web container. If it is ever scaled, the outbox claim and
lease still prevent duplicate sends; backups would run in each replica, so scale
only after moving the runner out.

Rules the runner follows:

- no overlapping ticks; the next wake is scheduled after the previous one ends,
  aligned to the minute boundary;
- a restart delays a job rather than skipping it (`isDue` compares against the
  last run or the newest archive on disk);
- a failed backup retries after an hour, not every minute;
- queued mail is capped at `MAIL_DAILY_LIMIT` over a rolling 24 hours, because
  Gmail's quota is per account and shared with every other client;
- backups serialize through an exclusive `.backup.lock` lockfile so automated
  daily runs and manual `scripts/backup-now.ts` runs never collide;
- graceful shutdown (`SIGTERM`/`SIGINT`) closes the scheduler and runs a final
  WAL checkpoint (`closeDatabase()`) before the container exits;
- `GET /healthz` reports whether the runner is ticking (see **Health and
  readiness** below), not just whether the process answers.

Backups are written to `BACKUP_DIR` (mounted from `BACKUP_HOST_DIR`) as
`ieee-<env>-<timestamp>.tar.gz` containing `portal.db`, `manifest.json` and the
uploads tree, keeping `BACKUP_KEEP` archives.

Two operator commands use the same code as the runner:

```text
npx tsx scripts/backup-now.ts                                   take one now
npx tsx scripts/restore-backup.ts --archive <file> --to <dir>    rehearse a restore
```

`restore-backup.ts` extracts into an empty directory and verifies the restored
file: `integrity_check`, `foreign_key_check`, table count, schema version,
database bytes and uploads count against the manifest. Exit 0 means the archive
is materialisable and complete. It never touches live data.

To restore for real: stop the app, restore into a scratch directory, compare the
per-table row counts and the uploads checksums with the live data, then swap
`portal.db` and the uploads directory and start the app. A snapshot already
reports `PRAGMA integrity_check`, so a failed copy is never mistaken for a
backup.

`scripts/ieee-backup-export.sh` covers the SQLite database and the uploads directory and
for offsite copies; once the SQLite deployment is live, the in-app archive is the
primary one.

## Resource limits

Production runs one `ieee-prod` container. Its limits are set on the Levelrail
app (dashboard → Resources, stored in the app spec) and applied by a rollout;
`docker update` can apply the same cgroup values live, but that does not change
the desired state and will be reconciled away on the next deploy.

The supported way to set them so a deploy keeps them is the CLI, which applies the values
to the running container live and records them in the app spec:

```bash
lrail apps scale ieee-prod --memory 2Gi --cpu 2 --swap-memory 4Gi
lrail apps get ieee-prod --json | jq .resources   # memory_bytes, nano_cpus, swap_memory_bytes
docker inspect "$(docker ps --format '{{.Names}}' | grep '^ieee-prod-')" \
  --format 'Memory={{.HostConfig.Memory}} Swap={{.HostConfig.MemorySwap}} NanoCpus={{.HostConfig.NanoCpus}}'
```

`swap-memory` is the memory **plus** swap limit, so `4Gi` with `2Gi` memory means 2 GiB of swap.
A container recreated by a deploy inherits the spec; a container that was only ever adjusted with
`docker update` comes back unbounded. That is what happened between 2026-12-07 and 2026-12-08, so
verify `HostConfig.Memory` after any deploy that did not go through `apps scale`.

Measured basis (2026-12-07, same image): steady request load ~70–75 MiB; a full
certificate pipeline peaked at ~190 MB; a certificate render plus a large image
resize peaked at ~264 MB. The certificate render cache is byte-capped at
128 MiB.

| Setting | Value | Why |
|---|---|---|
| memory | `2Gi` | ~7.5× the measured render peak, ~28× steady RSS; a ceiling, not a reservation |
| swap | `2Gi` (total `4Gi`) | a certificate batch degrades instead of being OOM-killed |
| CPU | `2` of 4 vCPU | leaves SSR and the job runner room while `sharp` works |
| `NODE_OPTIONS` | `--max-old-space-size=1536` | V8 otherwise sizes its heap from host RAM, not the cgroup |

Staging uses `512Mi` and may add `cpu: 1` for parity. Keep memory at least `2Gi` while the heap
ceiling is 1536 MiB: the V8 heap and `sharp`'s native buffers share the same cgroup, so a tighter
limit turns a render burst into an OOM kill instead of a slow render. The heap flag and the cgroup
limit are one setting — changing either alone leaves the app sizing itself from the wrong number.

## Offsite restore verification

The nightly backup upload proves a copy was handed to B2. It does not prove the
copy can be read back. `scripts/levelrail-restore-drill.sh` downloads the newest
`levelrail/*.tar.gz.enc` and its detached SHA-256, checks the digest, authenticates
and decrypts the archive, extracts it into a private temporary directory, runs
SQLite's integrity check on every database, asserts the IEEE production database
and uploads are present, and writes a drill marker under
`/home/drvij/backups/levelrail/verify/`. It never targets a production directory
and removes its scratch directory on exit.

Host schedule (crontab, Sunday 05:30 UTC, after the 04:40 backup):

```text
30 5 * * 0 /home/drvij/bin/levelrail-restore-drill.sh >>/home/drvij/backups/levelrail/restore-drill.log 2>&1
```

The hourly watchdog treats a missing, stale (older than 8 days) or non-read-back
drill marker as a failure. Recovery limitations: the archive's RPO is the last
successful nightly upload (up to ~24 h plus the randomized delay), and the drill
proves the archive, not a live cutover; restoring production still follows the
rollback procedure below.

## Health and readiness

There is one health endpoint, `GET /healthz`. It answers **readiness**, not
liveness, and it is the same document for every caller: Docker's healthcheck, the
external probe in `.github/workflows/production-health.yml`, `scripts/deploy-local.sh`
and CD's post-deploy verification.

```json
{
  "ok": true,
  "status": "ok",
  "service": "web",
  "environment": "production",
  "build": "6c16dac29dd1f57d",
  "checks": { "database": "ok", "jobs": "ok", "backups": "ok", "identity": "ok" },
  "degraded": false,
  "renderCache": { "entries": 3, "bytes": 41210 },
  "at": "2026-11-24T14:16:57.830Z"
}
```

HTTP 200 when `ok` is true, **503** otherwise, always `Cache-Control: no-store`.
The body carries status, the environment, a 16-character build fingerprint, one
status per check, a `degraded` flag and the public cache's size. It carries no
path, host, error string, stack, record count, cache hit/miss counters or commit
SHA: the reasons live in the admin **data health** page
(`readinessReport()` in `src/server/readiness.server.ts`), which requires a
session with `reports.view`.

### Only minimum viable service closes the site

A recoverable side job must never take the deployment out of rotation. A stale
backup, a paused runner or a failed mail pass is a real problem, but the public
site, the admin workspace and every read and write that does not need that job
still work. Marking the container unhealthy would restart it, stop the very runner
that retries, and turn a fixable issue into an outage.

| Check | Role | `fail` when |
| --- | --- | --- |
| `database` | readiness | `SELECT 1` on the app's own connection throws (unwritable `-wal`, locked file, corrupt database) |
| `schema` | readiness | only when a caller supplies a schema probe; `/healthz` does not — `ensureSchema()` in `src/lib/db.server.ts` already refuses to serve a database it cannot bring to this build's version |
| `identity` | readiness when the build has a tree; diagnostic when it does not | never for a source build; it is reported as a warning instead |
| `jobs` | diagnostic | the runner is expected in this process and has not ticked for 15 minutes |
| `backups` | diagnostic | an archive exists but the newest is older than 36 hours (absent is `ok`: a fresh copy has none yet) |

Anything in the diagnostic role appears in `checks` and sets `degraded: true`,
and it is alerted on by the watchdog and listed by the admin page — but it never
changes the HTTP status. On fresh startup the runner has not ticked and there is
no archive yet; that is normal and the site serves immediately. On staging with
`JOBS_ENABLED=0` the `jobs` check is `ok` ("not enabled in this process"), because
jobs off is a configuration, not a fault.

The rule was tightened on 2026-11-24 after review: an earlier version failed
readiness for a stale backup, which would have closed a healthy site over a
fixable, recoverable condition.

Before 2026-11-24 `/healthz` answered `{ ok: true }` unconditionally, so a green docs:retired-ok
healthcheck proved only that Node was alive. That is why a deployment could look
healthy while every write failed.

### Build identity

A deployment should be able to say what it is
(`src/server/build-identity.server.ts`):

- `Dockerfile` bakes `GIT_COMMIT`, `GIT_TREE` and `GIT_BUILT_AT` into
  `/app/build/git-{commit,tree,built-at}` as build args. They come from the
  checkout being built, never from `/app/.git` (the runtime image has none).
- The app prefers the same three values from its environment (Compose passes them
  through) and falls back to the baked files, so a bare `docker compose up` on a
  labelled image still knows what it is.
- All three are optional. A build without a tree reports `source`; nothing claims
  a release it cannot prove.

**The fingerprint is tree-only: `sha256("ieee-tree\0<tree>")`, first 16 hex.**

The commit is deliberately excluded. A GitHub release PR merges to a **merge
commit** whose SHA differs from the head CI tested, while the tree — and therefore
the image — is identical. A fingerprint over commit+tree would therefore differ
between a correct PR image and the merge commit that deploys it, and fail a
healthy release. The tree is the only value that survives squash, rebase and
merge, so it is the only one a deploy gate can compare.

A build with a commit but no tree publishes `build: ""` rather than a value no
gate can match: "unverifiable" must not look like "wrong". `identity.kind` on the
admin page tells the two apart. The environment is excluded, so one image promoted
between environments keeps its identity.

The full identity, including commit, tree and the image digest when supplied, is on
the admin data-health page. To read it from a running container without touching
data:

```bash
docker exec ieee-rewrite-i9ir8q-web-1 cat /app/build/git-commit
docker exec ieee-rewrite-i9ir8q-web-1 cat /app/build/git-tree
```

### Verifying a deploy

A successful rollout (or an old Dokploy webhook `200`) is not proof that the
origin serves the tested commit. Both deploy paths therefore verify the build:

| Lane | Where |
| --- | --- |
| Production CD | `cd.yml` step **Verify the deployed build is the tested release**: polls `/healthz` for up to 300 s until `ok` is true and `build` equals the fingerprint of the tested SHA's commit and tree |
| Staging / break-glass | `scripts/deploy-local.sh`: prints the container's image, creation time and baked commit, then the same fingerprint comparison |

Both compare against the **tree of the image CI actually published**, not the
commit main happens to point at:

| Lane | Expected tree comes from |
| --- | --- |
| Production CD | the `tree-<tree>` tag's own `ieee.tree` label, resolved from the registry; the commit's git tree is a checked fallback for older images, and a mismatch between label and tag aborts the deploy |
| Staging / break-glass | `git rev-parse HEAD^{tree}` of the checkout being built, which is exactly what the build args received |

A green gate therefore means the origin serves the image CI built, even when the
deployed commit is a merge commit whose SHA differs from the one CI tested. It
fails when the origin is ready but reports a different tree — a stale, replaced or
misrouted container — or serves a build with no tree at all. Rolling back is a
deploy of an earlier `deploy/production` commit, not a restore of a container.

## Render cache

The public pages on the allow-list in `src/server/http/cache.ts` are cached in
process for `RENDER_CACHE_TTL_SECONDS` (default 45). This exists because the
events listing costs ~82 ms of CPU per render, which caps one Node process at
~13 req/s regardless of concurrency; a cache hit is a string copy and measured
120–160 req/s on the same box.

The cache stores the rendered HTML, the CSP nonce it was rendered with, and the
response headers. On a hit the nonce is rewritten to a fresh one and the policy
is recomputed, so every response still carries a unique nonce and its scripts
stay authorised; an entry whose nonce cannot be found is ignored rather than
served. A request with the session cookie, a query string, a non-allow-listed
path, a non-200 status or a `Set-Cookie` header is never stored or served from it.

`X-Render-Cache: hit|miss` on the response, `renderCache` in `/healthz`
(entries and bytes) and the admin data-health page (entries, bytes, hits, misses,
evictions) make it measurable. Bounds: `RENDER_CACHE_MAX_ENTRIES` (50) and
`RENDER_CACHE_MAX_BYTES` (32 MB); 0 disables. Only the size is public: the
counters describe traffic. An admin change appears on the public site within the
TTL.

This is complementary to the edge cache, not a replacement: `s-maxage=300` still
lets Cloudflare absorb the traffic spike, and the render cache keeps the origin
fast on the misses.

### Image variant cache

`GET /files/…?w=` persists sharp derivatives under
`<uploads>/<collection>/<record>/variants/` write-once. Requested widths snap
up to a 7-rung ladder (64, 320, 480, 640, 960, 1280, 2048), so one source image
mints at most 14 variants. The whole cache is capped by
`VARIANT_CACHE_MAX_BYTES` (default 512 MiB): after a first generation
publishes, a throttled sweep evicts least-recently-accessed variants (reads
refresh atime) until the total is within cap. Only files matching the derived
variant name inside contained, non-symlinked `variants/` directories are ever
unlinked — source uploads are never swept. The cap is soft by at most one
minute of gated variant writes between sweeps.

### Edge cache (Cloudflare)

The zone has one Cache Rule, scoped by host, that marks the public documents
eligible for the edge:

- **Edge TTL:** respect origin (`s-maxage=300`).
- **Browser TTL:** bypass. This is not optional: the zone default is four hours,
  and Cloudflare otherwise rewrites the header to `max-age=14400`, so a browser
  would keep a page for hours. The origin deliberately sends no `max-age`:
  Cloudflare's edge TTL reads `s-maxage`, and `max-age=0` would make every edge
  entry expire immediately.
- **Excluded paths:** `/api/`, `/admin`, `/auth/`, `/files/`, `/ticket/`, `/c/`,
  `/my-events`, `/register`, `/payment`, `/verify`, `/healthz`, `.data`
  requests, any query string, and any request carrying `__Host-ieee_session`.

It is currently scoped to `next.ieeesahrdaya.com` for the rehearsal; add the
production host when the SQLite deployment is live. With the rule in place a
sustained 500-request run reached 232 req/s through the edge while the origin
rendered three documents.

## Routing and networks

The app server owns the public host: React Router serves the pages **and**
`/api/*` from the same process. Each IEEE hostname is routed by the Cloudflare
Tunnel directly to Levelrail's embedded Caddy ingress (`127.0.0.1:8088`); the
container exposes no host port.

```text
Cloudflare → Tunnel (remote config) → Levelrail Caddy :8088 → app container :3000
```

`docker-compose.yml` remains the service topology for local runs and
`scripts/deploy-local.sh`; its Traefik labels and `ROUTER_KEY` are used only by
that lane. Do not publish application host ports from Compose.

A standalone Traefik container still fronts a few host routes that tunnel ingress
cannot express — `www.ieeesahrdaya.com`'s apex redirect, Dusk Bot's `/hooks/`
path split, and two bridge-only containers (`drbijoy.in`, and formerly the IEEE
preview). It is independent of Dokploy; its config is under
`/etc/dokploy/traefik` for historical reasons. It is not on the IEEE request path.

`ALLOWED_ORIGINS` must list the public origin, and `APP_URL` must be the same
origin; the OAuth redirect URI is `${APP_URL}/auth/google/callback`.

### Cloudflare Tunnel ingress (remote-managed)

The `MuLearnscet` tunnel is **remotely managed**: Cloudflare stores the
authoritative ingress list, and the connector applies it. Editing
`~/.cloudflared/config.yml` does not change routing. Backups and changes use the
API:

```text
GET /accounts/{account_id}/cfd_tunnel/{tunnel_id}/configurations
PUT /accounts/{account_id}/cfd_tunnel/{tunnel_id}/configurations   {"config": {…}}
```

- Preserve every unrelated rule and keep the catch-all last. The current export
  is `/home/drvij/ieee-backups/cloudflare-tunnel-mulearnscet-v178.json`
  (version 178; later versions added the direct Levelrail rules).
- To revert one rule, fetch the current config, change that rule's `service`,
  PUT the whole config back, then verify the hostname. A single-host change does
  not need a cloudflared restart; the connector polls.
- Do not restart cloudflared to apply an ingress change. A restart only reloads
  the process, not the remote config.

### Deployment edge (`deploy.drbijoy.in`)

CD reaches the Levelrail control plane through a dedicated tunnel hostname. The
control plane stays bound to `127.0.0.1:8080`; the edge enforces a path/method
allowlist with one Cloudflare WAF custom rule (`19ca8e12…`):

| Allowed | Blocked |
| --- | --- |
| `POST /api/v1/ci/oidc-exchange` | dashboard `/`, `/api/v1/auth/*` |
| `GET /api/v1/apps/ieee-prod` or `ieee-staging` | any other app |
| `GET`/`POST /api/v1/apps/{ieee-prod,ieee-staging}/deploys` | `/exec`, terminal, admin APIs |
| `GET …/deploy-attempts`, `…/timeline`, `…/github-actions` | every other method/path |

Authentication is Levelrail's own: a GitHub OIDC job token (trust restricted to
this repository, `refs/heads/main`, the `production` environment and
`ieee-prod`, or the separate `dev`/`staging`/`ieee-staging` trust) is exchanged for a 15-minute app-scoped deploy token. There is no
long-lived deploy secret. Cloudflare Access is not used because the action's CLI
sends only `Authorization: Bearer` and cannot add `CF-Access-*` headers.

To remove the deploy path safely: delete the WAF rule, revoke the CI trust
(`lrail apps ci trust remove ieee-prod --id <id>`), delete the
`LEVELRAIL_API_URL` repository variable and remove the tunnel hostname. Running
deployments are unaffected.

## Security controls

**Headers.** Every document response carries `Strict-Transport-Security:
max-age=31536000`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
`Referrer-Policy: strict-origin-when-cross-origin` and a restrictive
`Permissions-Policy`. The CSP is nonce-based and built per response in
`entry.server.tsx`. HSTS is sent regardless of `DEPLOY_ENV` (browsers ignore it
over plain HTTP), so a missing or misspelt deploy environment cannot drop the pin.

**Cross-site mutations.** `ALLOWED_ORIGINS` is enforced on every non-GET request
that carries an `Origin`: same-origin and listed origins pass, anything else
(including `Origin: null`) is a 403 before the rate limiter runs. A request with
no `Origin` is allowed because no browser can attach the `SameSite=Lax` session
cookie to it; the PayGate webhook relies on its signature instead.

**Uploads.** The stored type is sniffed from the file's magic bytes and must match
the declared MIME type. PNG, JPEG, WebP and GIF are accepted; SVG and HTML are
rejected even when declared as `image/png`, so librsvg never sees browser-uploaded
markup.

**Collection visibility.** There is no browser-readable records endpoint; public reads are the typed SSR loaders in `src/server/public/*.server.ts`, and they apply publication state, not only deletion: events are public only when published/completed, societies only when not hidden, and execom `email`/`phone` are omitted. Staff with the matching capability (or an assignment scoped to the row) see the full set through the admin catalog (`src/server/admin/catalog-policy.ts`); scoped permissions come from active `organization_assignments`.

**Workspace.** `/admin` requires `workspace.view`, not merely a session: an
ordinary member gets a 403, not the admin shell.

**CPU-heavy routes.** `/files/*?w=` resizing runs behind a two-slot gate with a
bounded queue and a 90/minute per-IP allowance; a full queue answers 429 rather
than joining an unbounded wait. Certificate rendering keeps its 30/minute rule.

## Environments

### Production

```text
branch: main
host:   https://ieeesahrdaya.com
Levelrail app: ieee-prod
volume: app-ieee-prod-data  → /app/data   (portal.db, uploads)
volume: app-ieee-prod-backups → /app/backups
frozen legacy volumes: ieee-rewrite-i9ir8q_pb_data, ieee-rewrite-i9ir8q_pb_backups (unused)
```

Required app environment:

```text
DEPLOY_ENV=production
APP_URL=https://ieeesahrdaya.com
SITE_URL=https://ieeesahrdaya.com
ALLOWED_ORIGINS=https://ieeesahrdaya.com,https://www.ieeesahrdaya.com
SQLITE_PATH=/app/data/portal.db
UPLOADS_DIR=/app/data/uploads
```

Do **not** set `GIT_TREE`, `GIT_COMMIT` or `GIT_IMAGE_DIGEST` at runtime: the
image bakes them, and a runtime override makes `/healthz` report the previous
tree. Production uses production-only OAuth/integration configuration and must
never consume staging data or secrets.

### Staging/development

```text
branch: dev
host:   https://staging.ieeesahrdaya.com
Levelrail app: ieee-staging
volume: app-ieee-staging-data → /app/data   (db/portal.db, uploads)
frozen legacy volume: ieee-dev-staging_pb_data (unused)
```

Staging starts a selected candidate when an operator runs
`./scripts/deploy-local.sh --staging` from its worktree. This builds and
health-gates the candidate in the isolated environment. It uses:

```text
DEPLOY_ENV=staging
SITE_URL=https://staging.ieeesahrdaya.com
APP_URL=https://staging.ieeesahrdaya.com
ALLOWED_ORIGINS=https://staging.ieeesahrdaya.com
SQLITE_PATH=/app/data/db/portal.db
UPLOADS_DIR=/app/data/uploads
```

The database lives in the `db/` subdirectory of the staging volume. A missing
`SQLITE_PATH` makes the app create an empty `./data/portal.db` — the defect fixed
on 2026-12-05. Keep the path explicit.

The initial staging data came from a scrubbed production snapshot. It has its
own volume and encryption key. For authenticated staging acceptance, configure
a separate Google OAuth client with
`https://staging.ieeesahrdaya.com/auth/google/callback`. Keep production
credentials out of staging.

Staging intentionally returns `X-Robots-Tag: noindex, nofollow`. Its records may be changed or deleted during testing and do not synchronize back to production.

## CI

`.github/workflows/ci.yml` runs on pushes to `main` and `dev`, on pull requests,
and on manual dispatch. It is split into a **fast path** and a **release gate**,
run in parallel jobs so wall time is the slowest job, not the sum.

**Fast path — every push and every pull request:**

1. `checks` — runtime-script syntax, lint, typecheck, docs, unit tests and the
   production Vite build in one job, so one checkout, one install and one cache
   restore cover all of it.
2. `integration` — `bun run test:integration`: the repository and schema
   invariants against a real SQLite file, the schema upgrade path
   against a populated fixture, the versioned forward migration across the
   shipped schema shapes, and the production storage guard.
3. `release-gate` — the compiled app, not the dev server. `tests/ci/seed.mjs`
   writes a synthetic database (refused unless the file is named
   `release-gate*.sqlite`), `tests/ci/assert-seeded.mjs` refuses to start without
   it because the app would otherwise create an empty database and report
   healthy, and then the server runs on loopback with jobs off, mail disabled and
   OAuth and payment providers faked or unreachable. Playwright drives the HTTP
   contract and a browser through it.

The `release-gate` job is pinned to **`ubuntu-24.04`** with a literal
`runs-on`, and `checks` and `integration` are on the same image. The pin is
literal because `env` is not an available context in
`jobs.<job_id>.runs-on` — only `github`, `needs`, `strategy`, `matrix`, `vars`
and `inputs` are — so a shared runner variable cannot be used there; keep the
values in step by hand. This is a Playwright constraint: Playwright up to
1.60.0 recognizes Ubuntu up to 24.04 and refuses to install for anything newer.
`ubuntu-latest` moved to Ubuntu 26.04 in November 2026, which stopped the job
before its first real step.

The browser install does **not** run `playwright install --with-deps` on the
hot path. The runner image already carries Chrome's system libraries, so the
job probes `ldconfig` and installs only what is missing: `libasound2t64` when it
is the sole gap (the runner image lacks it; the headless shell links it), the
full `playwright install-deps chromium` set otherwise. It then installs just the
Chromium headless shell (`--only-shell` — the gate never launches a headed
browser). The browser cache is keyed by the **installed Playwright version**, the
pinned image and the runner architecture, not by `bun.lock`: an unrelated
dependency bump used to discard ~270 MB of browsers. With that key the step is a
cache restore plus a no-op install (~1–4 s); the old `--with-deps` apt fetch was
the source of the multi-minute stalls (21.5 MB at 75–305 kB/s).

When Playwright supports 26.04, change the literal, `PLAYWRIGHT_RUNNER` (which
the steps compare against) and `PLAYWRIGHT_CACHE_VERSION` together. The key
includes the pinned image name and `runner.arch` because `runner.os` is `Linux`
on every Ubuntu release and cannot separate them.

`checks` restores the TypeScript incremental state (`node_modules/.cache/tsc`)
keyed on the Bun lockfile and `tsconfig.json`. TypeScript revalidates source
changes itself, so a source edit does not invalidate the cache; a warm runner
rechecks changed files instead of the whole program.

`container-build` also **runs** the image it built: it starts it against a fresh
temporary data directory and waits for `/healthz` to report a ready database,
then requests `/`, `/verify` and `/events`. A Dockerfile can build while its
pruned runtime is missing a file; this is what catches that before merge.

`checks` also runs `scripts/check-no-runtime-data.sh` after checkout, so a
committed database or uploads tree fails the gate instead of reaching a build.

**Container validation and publication:**

- `container-build` validates the proposed merge on **arm64** for pull requests
  into `main`. It has read-only repository permissions and does not log in to
  GHCR or publish an image.
- `web-image` publishes the **arm64** image on pushes to `main` or a manual CI
  run on `main`. It is the only CI job with a package-write token.

Both jobs keep their build logs in Actions. They do not upload Docker build
records as additional public artifacts.

The retired backend's smoke, clean-room and Dockerfile-validation jobs were
removed with the code they exercised on 2026-12-01: the app server owns `/api`,
so those suites proved nothing about the merged build. If a rollback rehearsal
ever needs them, check out `legacy/pocketbase-final`.

GitHub requires a pull request to update `main`, a current base, resolved
review conversations, and passing `checks`, `integration`, and `release-gate`
from GitHub Actions. Review the arm64 build before merging a release as well.

The certificate renderer opens exactly two files, `NotoSans-Regular.ttf` and
`NotoSerif-Regular.ttf`. They are committed under `tests/fixtures/fonts` (SIL
Open Font License 1.1, licence alongside) and found through
`CERTIFICATE_FONT_DIR`, so the renderer suite runs on every push instead of an
`apt-get install fonts-noto-core` that took 7–26 s depending on the mirror. At
runtime the image still reads the system copies. The bulk certificate suite runs at 100
recipients, which still exercises pagination (three registry pages) without the
22 s cost of 200.

`integration` also reports the production advisory surface. It runs
`bun audit --prod --json` — Bun's own audit, against `bun.lock`, the lockfile the
image installs from — and collapses it to the packages the image actually gets.
`tests/ci/audit-runtime.mjs` records a disposition for each one; an advisory
with no recorded disposition fails the step. The step is a report: a registry
outage does not fail a release.

CI and the Dockerfile use Bun **1.4.5**. Older Bun releases' better-sqlite3
postinstall never returned under BuildKit on arm64; keeping the versions aligned means CI and
the image build exercise the same installer. `setup-bun` restores
`~/.bun/install/cache` on its own, so no separate `actions/cache` step is
needed. `scripts/check-runtime-syntax.sh` checks the runtime scripts in parallel.

The release gate starts from a database the seed created in the same job, never
from a copy of a deployment. A successful run proves the build serves public
pages, enforces the admin gate, resolves a session, refuses a foreign `Origin`
and completes sign-in against a fake provider — without reading any secret or
touching any real database.

## CD

`.github/workflows/cd.yml` reacts only to successful `CI` from a push to this
repository's `main`. Pull-request and manual CI runs cannot trigger deployment.
The GitHub `Production` environment only allows the `main` branch.

Before deployment, CD verifies that the SHA tested by CI is still the current
head of `main`. If a newer commit exists, the older deployment is skipped.
It then resolves the
CI-published `:tree-<tree>` image, verifies its `ieee.tree` label, and moves the
mutable `:production` tag to that digest. The rollback anchor `deploy/production`
advances only after Levelrail readiness, origin fingerprint and content checks pass.
If verification or pinning fails, compare the live schema and digest with the
last verified pin before retrying a migration.

Production is deployed by **Levelrail**, not Dokploy. CD calls the official
Levelrail GitHub Action with the resolved digest:

- `api-url` comes from the repository variable `LEVELRAIL_API_URL`;
- the action swaps the job OIDC identity for a 15-minute deploy token, so there
  is no long-lived deploy secret (the app needs a CI trust);
- it deploys `ieee-prod` with stop-first replacement (`deploy.stop_first_default=true`)
  so two replicas never write to shared SQLite concurrently, waits for readiness,
  reports a GitHub deployment/check, and redeploys the previous image when the
  new one fails.

Prerequisites, once per repository/host:

```text
lrail apps ci trust add ieee-prod --provider github \
  --repo Phloraxx/IEEE-sahrdayaCET --ref refs/heads/main \
  --environment production
```

```text
GitHub repository variable: LEVELRAIL_API_URL=https://deploy.drbijoy.in
Levelrail dashboard-url:    https://deploy.drbijoy.in   (the OIDC audience)
```

The trust is restricted to this repository, `refs/heads/main`, the `production`
environment and `ieee-prod`. The control plane stays on `127.0.0.1:8080`; only the
allowlisted edge endpoints are public (see **Deployment edge** under *Routing and
networks*). When the variable is unset, CD fails **before** moving the
`:production` tag, so a missing deploy path cannot promote an image production
never receives.

After deployment, CD does not trust the rollout result alone. It verifies that
the origin reports the release it shipped: `/healthz` must be ready and its
build fingerprint must match the **tree of the published image**, for up to five
minutes (see **Health and readiness** § Verifying a deploy). The expected tree
comes from the artifact's own `ieee.tree` label, not from main's commit, so a
merge commit whose SHA differs from the tested PR head still passes. A green CD
run therefore means the new image is serving.

Staging deploys automatically after successful pushes to `dev`: CI publishes and
smoke-tests the ARM64 image, then `deploy-staging` uses a separate OIDC trust
(`ieee-staging`, `refs/heads/dev`, environment `staging`) to deploy its immutable
digest and verify the live build fingerprint. Manual local staging deploys remain
available. Production CD remains restricted to `main`.

`workflow_run` workflows are evaluated from the repository default branch, so
this definition must exist on `main`.

### Dokploy removal (2026-12-05)

Dokploy is gone, not merely disabled. After the migration the following were
verified redundant and removed: the `dokploy` and `dokploy-postgres` services,
their volumes and images, the IEEE/PayGate deployment records, the preview
service, the Project networks attached only to Traefik, the webhook secrets, and
`/etc/dokploy` metadata. Recovery copies:

```text
/home/drvij/ieee-backups/dokploy-pg-20261205.sql
/home/drvij/ieee-backups/dokploy-postgres-volume-20261205.tar.gz
/home/drvij/ieee-backups/dokploy-etc-20261205.tar.gz
/home/drvij/ieee-backups/traefik-dynamic-20261205.tar.gz
```

`/etc/dokploy/traefik` remains only because the standalone Traefik container
mounts it; it is no longer a Dokploy deployment directory. Do not reinstall
Dokploy: a second container would run production jobs and live mail against the
old database.

`.github/workflows/production-health.yml` probes every 15 minutes and after CD
successfully deploys a release. It asserts `/healthz` readiness, the build identity when CD has
just deployed, the public routes, the security headers, TLS validity, the
`/verify` page and the public OAuth landing.

## The production image flow

Production does not build on the deploy path. It pulls.

1. CI's `web-image` job builds `Dockerfile` on `ubuntu-24.04-arm` and pushes it
   to GHCR as `ghcr.io/phloraxx/ieee-sahrdaya-web`, tagged twice: `:sha-<commit>`
   and `:tree-<commit tree>`.
2. CD resolves the tested commit's tree, finds `:tree-<tree>`, reads the image's
   own `ieee.tree` label, and moves the mutable `:production` tag to that image
   with `docker buildx imagetools create` — a registry-side manifest copy, not an
   upload. It resolves the resulting manifest digest.
3. CD calls the Levelrail GitHub Action with that digest. Levelrail pulls only
   the layers the node does not already have (7/10 layers were reused across
   recent releases), stops the previous container, starts the new replica against
   shared SQLite, and waits for `/healthz` readiness. The previous digest stays
   as the rollback target.
4. CD verifies the origin reports the tree it attached (see **Verifying a
   deploy**). A successful rollout is not the end of the deploy.

Why the tree tag: commits with identical files can share an image even when their
commit SHAs differ. CI publishes the tree that actually landed on `main`; CD and
the running app compare that tree's fingerprint.

**Failure modes**

- The image is missing for the tested tree: CD stops before the deploy call with
  an explicit error and the old container keeps serving. Re-run the `web-image`
  job, or use the break-glass script.
- The image is present but its `ieee.tree` label disagrees with the tag it is
  filed under: CD refuses to deploy it, because the artifact does not match its
  own name.
- The image was built without the identity args: it reports `source` (or the
  previous tree), and CD's verification fails after the 300 s window. See
  **The image must carry the tested identity** below.
- The rollout fails readiness: CD records the failed rollout. Resolve the fault or select a schema-compatible recovery image. Check the Levelrail deploy attempt for the failure cause (missing env,
  unwritable volume, crash loop).
- A missing `LEVELRAIL_API_URL` or CI trust: CD fails before moving the
  `:production` tag. The old release keeps serving.
- Staging stays on its selected build until the next explicit candidate
  rollout. Compare its build fingerprint to the candidate before acceptance.

**The image must carry the tested identity**

`/healthz`'s `build` fingerprint is derived from `GIT_TREE`, which the Dockerfile
takes as a build arg. Production pulls an image it did not build, so the tree has
to be in the image CI published. The `tree-<tree>` tag proves which tree was
*built*; the fingerprint proves the *running container* is that build.

The producing side is `.github/workflows/ci.yml`'s `web-image` job: it passes
`GIT_COMMIT`, `GIT_TREE` and `GIT_BUILT_AT` as build args and labels the image
with `org.opencontainers.image.revision` and `ieee.tree`. CD reads `ieee.tree`
from the published image to know which tree to expect. Do not remove the
300-second fingerprint verification to work around a bad build; fix the build.

## Deploying

There are two lanes, and they are deliberately different.

### Staging: from your machine

```bash
./scripts/deploy-local.sh --staging                 # typecheck, tests, build, deploy
./scripts/deploy-local.sh --staging --skip-tests    # skip typecheck/tests
./scripts/deploy-local.sh --staging --dry-run       # print the plan
```

It builds **the commit you have checked out** with the identity build args,
pushes nothing, and asks the local Levelrail control plane to deploy that local
image to `ieee-staging`. The commit must be on a remote branch and the worktree
clean. It then waits for the rollout and verifies that `/healthz` reports the
tree fingerprint of the commit it built; a reused or unreplaced container fails
the check instead of being reported as success. Run as your own user (Docker
group), not root.

Use this script to run candidate acceptance in staging before merging to
`main`. Staging does not follow the production tag.

### Production: through CI

```text
dev ──PR──▶ main ──CI──▶ CD ──▶ Levelrail deploys the pinned digest
```

Nobody deploys production by hand in the normal course. CI must be green on the
exact commit. Levelrail rolls out the arm64 image CI built for that tree,
then CD verifies the origin and pins the SHA to `deploy/production`.

### Production break-glass: also from your machine

```bash
./scripts/deploy-local.sh --production
```

Only for a CI outage or an approved hotfix. It reads the commit pinned to
`deploy/production`, resolves the CI-published `:tree-<tree>` image digest, and
deploys that digest to `ieee-prod` with an explicit prompt. It never builds
locally, so it cannot ship code CI did not produce. It does not touch
`:production` or the deploy branch; CD and the next release are unaffected.

## Verifying staging

After deploying a new digest to staging, verify it serves healthy:

- `https://staging.ieeesahrdaya.com/healthz` reports `ok` with every check
  `ok`, and its `build` fingerprint matches the tree of the digest you
  deployed (CD computes the same fingerprint for production).
- The seeded CI lanes carry the deep coverage the retired staging harness
  used to duplicate against live staging rows: `release-gate` (HTTP
  contract + browser lane) and `browser-extended` (public/auth/seeded
  content, axe, UI/rails/mobile) run against a synthetic database on every
  main push, and Production Health probes production after CD.

Do not open the staging database from the host with `sqlite3`, or with any other
WAL client. SQLite creates `portal.db-wal`/`portal.db-shm` owned by your host
user; the container's uid can no longer write them, and every mutation starts
answering 500 (`attempt to write a readonly database`). Read fixture data
through `docker exec` into the staging container instead.
To recover from a mistake, stop the web container, remove the stale `-wal` and
`-shm` files, and start it again.

## Do not manually replace a deployed service

Do not launch a second Compose file, fallback image, or manually created container under the same Levelrail app or legacy Compose project name. The only supported manual lane is `scripts/deploy-local.sh --staging` (builds a local image and deploys it to `ieee-staging`) and its `--production` break-glass, which deploys a digest CI already published.

A manual container can appear healthy while serving stale code and can shadow the service Levelrail believes it manages. Source deployments must be performed through the repository CI/CD path or the deploy script.

If an environment appears stale, verify the running container's image digest and baked `git-tree` before debugging application code. The running image must be the digest Levelrail last deployed, not a temporary local build.

## Normal development/release flow

1. Make changes on a feature branch or directly through the agreed development workflow.
2. Merge accepted work into `dev`.
3. Let `dev` CI pass and CD deploy `staging.ieeesahrdaya.com`.
4. Perform public, responsive, schema-sensitive, and authenticated acceptance on staging.
5. Open and review the `dev` → `main` production PR.
6. Take a fresh production backup (`portal.db` + uploads) for schema-sensitive releases.
7. Merge to `main`; successful main CI deploys production.
8. Verify production health and critical user flows.

See `docs/release-checklist.md` for the detailed acceptance list.

## Backup and rollback

### What is backed up

The application server owns two pieces of state in a Levelrail volume, and a
backup is only complete with both:

| State | Where |
| --- | --- |
| `portal.db` | production `app-ieee-prod-data` → `/app/data/portal.db`; staging `app-ieee-staging-data` → `/app/data/db/portal.db` |
| Uploads | the same volume → `/app/data/uploads` |

They live in one volume, so they are captured together. The independent nightly
host backup below reads both through a read-only mount and SQLite's online backup
API.

### Host backup (current, offsite)

`/home/drvij/bin/levelrail-backup.sh` runs daily from
`levelrail-backup.timer` (about 04:44 UTC). It covers:

- every current Levelrail data volume: `app-ieee-prod-data`,
  `app-ieee-staging-data`, `app-paygate-api-v4data`,
  `app-vw-test-vaultwarden-vaultwarden`, `app-pb-test-pocketbase-pocketbase-data`,
  `app-vision-portal-data`, `app-vision-portal-uploads`,
  `app-anythingllm-storage`;
- the Levelrail control plane's `levelrail.db` and `master.key`;
- databases via SQLite's online backup API (transactionally consistent, no WAL
  sidecars) and the uploads trees;
- one sealed archive per run, encrypted **and** authenticated (encrypt-then-MAC),
  verified with `quick_check` before sealing, then uploaded to
  `s3://<bucket>/levelrail/<date>/` with its sha256;
- 14-day local retention and the bucket lifecycle rule for the `levelrail/`
  prefix (90 days).

A failed run opens/comments on one GitHub issue; a successful run closes it
(`levelrail-backup-alert.sh`).

Verify or restore-test with root, because the sealed archives are `root:root 600`:

```bash
sudo /home/drvij/bin/levelrail-backup.sh --verify
# verified 2026-12-05: 7 database files, 251 upload files, PASSED
```

The last run's log is `/home/drvij/backups/levelrail/backup.log`; the archives
are in `/home/drvij/backups/levelrail/`.

**Encryption-key escrow is still outstanding — runbook.** `~/.config/backup/enc.key`
is currently the **only copy**. Plainly: if that one file (or the VM holding it)
is lost, every sealed offsite archive becomes permanently unrecoverable, no
matter how healthy the backup jobs look. This is a single-point human/host
failure sitting under an otherwise automated chain, and it cannot be fixed in
code. Required operator actions, in order:

1. Copy `enc.key` into a second, independent location that does not share the
   VM's fate — a password manager's secure note / vault entry and/or an
   offline safe (sealed media). Do not store it in the bucket it decrypts, in
   the repository, or anywhere reachable from the backup host alone.
2. Verify the escrowed copy, not just its existence: decrypt a sealed archive
   *using only the escrowed copy* (in a scratch host/session where the original
   is unavailable) and confirm the restore-drill read-back passes
   (`scripts/levelrail-restore-drill.sh` against the escrowed key). Record the
   date, the key fingerprint, and who verified it here (and in
   `important-backup.py`'s manifest) so the next operator can see the escrow is
   proven, not assumed. The fingerprint is already recorded in the migration
   report and that manifest — the escrowed secret itself goes in neither.
3. Re-verify on every custodian/handover change and at least annually; a key
   in a password manager whose vault nobody else can open is still one copy.

Until steps 1–2 are done and recorded, treat the offsite chain as
single-copy at rest regardless of drill freshness.

### Application-level export (secondary)

The repository still ships `scripts/ieee-backup-export.sh`, and the app has an
in-app daily job writing `ieee-<env>-*.tar.gz` into `BACKUP_DIR` (`/app/backups`,
volume `app-ieee-prod-backups`). These are useful for a quick pre-migration
snapshot and for the data-health page; they are **not** the offsite copy, and the
host-path examples below are historical bind-mount paths. On this host use the
Levelrail volumes above or the in-app archive directory.

### Taking a backup

`scripts/ieee-backup-export.sh` is the tool. It writes one zip per run
containing `portal.db`, the `uploads/` tree and a `manifest.json`, plus a
`.sha256` sidecar:

```bash
IEEE_SQLITE_DB=/srv/ieee/data/portal.db \
IEEE_UPLOADS_DIR=/srv/ieee/data/uploads \
IEEE_BACKUP_DIR=/srv/ieee/backups/daily \
  scripts/ieee-backup-export.sh backup
```

| Variable | Purpose |
| --- | --- |
| `IEEE_SQLITE_DB` | Required. The live database. Opened **read-only**. |
| `IEEE_UPLOADS_DIR` | Required. The uploads directory. |
| `IEEE_BACKUP_DIR` | Host directory for exported ZIP archives; set it explicitly. |
| `IEEE_BACKUP_MAX_KEEP` | Default 30 archives. |

It uses `VACUUM INTO`, not `cp`. The database runs in WAL mode with a live
writer, so the file on disk is not a consistent snapshot — recent commits may
still be in `-wal`, and a copy can capture a torn page mid-checkpoint.
`VACUUM INTO` opens a read transaction and writes a fully materialised database,
holding no write lock, so the app keeps serving.

The `uploads/` tree may also contain `<collection>/<record-id>/variants/`
directories holding write-once sharp resize variants generated on first
request (see `src/server/uploads/variant-cache.server.ts`). They are
regenerable derived bytes, keyed by source content hash, width, format and
quality; including them in backups is harmless, and deleting the whole
`variants/` tree is safe — variants regenerate lazily.

Every archive is verified before it is published: `PRAGMA integrity_check`, a
table-count floor, a zip CRC read-back, and a sha256 of both the database and
the archive. A run that cannot verify its own output exits non-zero and leaves
nothing behind.

The database is snapshotted before the uploads tree. A file uploaded between
the two is an orphan in the archive, which is harmless and already reported by
the data-health page. The reverse order would be worse — a file deleted between
the two would be referenced by the database but missing from the archive.

The Levelrail host watchdog checks the live single replica, application
readiness, backup freshness and completed offsite upload receipts. The
in-app archive stays on the host. The offsite job logs a successful upload
only after both the encrypted archive and detached checksum reach the provider.

A recent local zip proves only that this script ran. It is not evidence of an
offsite copy; that needs the verified-success marker described under **Offsite
backups** above.

### Restoring

```bash
scripts/ieee-backup-export.sh restore <archive.zip> <target-dir>
```

The restore path verifies before it trusts: zip CRC, path containment, the
`portal.db` sha256 against the manifest, `PRAGMA integrity_check`,
`PRAGMA foreign_key_check`, the table-count floor, and the uploads file count
against the manifest. It refuses to write over an existing `portal.db` without
`--force`, so a rehearsal cannot clobber the thing it is rehearsing for.

**Rehearse this before you need it.** A backup nobody has restored is a
hypothesis. Restore the newest archive to a scratch directory and boot the app
against it.

#### Restoring a sealed Levelrail archive

The offsite archives are encrypted and authenticated, not zip files. Verify
integrity as root, then unseal into a scratch directory:

```bash
sudo /home/drvij/bin/levelrail-backup.sh --verify
python3 /home/drvij/bin/levelrail-seal.py unseal \
  /home/drvij/backups/levelrail/levelrail-YYYY-MM-DD.tar.gz.enc /tmp/restore.tar.gz
mkdir -p /tmp/restore && tar -xzf /tmp/restore.tar.gz -C /tmp/restore
```

`--verify` already runs `quick_check` on every database inside the archive (the
2026-12-05 run: 7 databases, 251 uploads). A live restore is an operator action:

1. Take a fresh copy of the current production volume first.
2. Stop the `ieee-prod` app (Levelrail), extract `portal.db` and `uploads/` from
   the archive into `app-ieee-prod-data`, and start the app.
3. Verify `/healthz` (`database: ok`, correct build fingerprint) and a few real
   pages.

This is a **data** restore: every write after the archive timestamp is lost.
Never restore by starting an old container or an old Dokploy volume; those hold
pre-cutover state and would strand later writes.

### Archive verification

Two scripts write backups with two formats, and one verifier now reads both:
`src/server/jobs/backup-verify.ts`.

| Writer | Format | Where |
| --- | --- | --- |
| `src/server/jobs/backup.ts` (in-app daily job) | `ieee-<env>-<stamp>.tar.gz` | `BACKUP_HOST_DIR` |
| `scripts/ieee-backup-export.sh` | `ieee-sqlite-<stamp>.zip` + `.sha256` | `IEEE_BACKUP_DIR` |

The format does **not** change in this branch. A fleet with two archive shapes on
disk and one reader is worse than one shape with a recorded verification, so the
churn is deferred until a rollout story exists for both copies (see the operator
steps in `docs/release-checklist.md`).

The verifier reads the member list without extracting (`tar -tvzf`, or a zip's
central directory) and refuses:

- an absolute path, a `..` segment, a backslash or a drive letter;
- a symlink, hardlink or device member;
- more than 50,000 members or 16 GiB uncompressed (a decompression bomb);
- a sidecar sha256 that does not match the archive;
- zero or more than one `portal.db`, or more than one `manifest.json`;
- a listing line it cannot parse. A line it cannot read is a reason to refuse, not
  to guess the size.

A restore **never extracts by name**. It resolves each member through
`isSafeMemberPath` and refuses the archive if any member fails.

### Database and uploads coherence

A backup is two pieces that drift: `portal.db` and the uploads tree. The
in-app manifest now records `referencedFiles`, the number of snapshot rows whose
file column points at a stored upload (`backup.ts` reads the columns from the
snapshot's own schema, so a new image column is counted without a code change).

`checkCoherence` compares that with the files the archive actually contains:

| Situation | Result | Why |
| --- | --- | --- |
| files ≥ rows | pass, reported as orphans | the writer snapshots the database first, then the uploads tree; a file written in between has no row, and the data-health page already reports orphans |
| rows > files | **fail** | the database points at something the archive does not contain; pages break after a restore |

The one-sided rule is deliberate. An orphan is harmless; a missing file is not.

### Offsite backups

The nightly Levelrail backup uploads the sealed archive and its checksum.
The watchdog accepts the backup log entry written after both provider uploads
complete and checks the corresponding archive against the freshness budget.
Archive creation alone leaves this check pending. The watchdog opens or updates
the GitHub issue when the set of failures changes and closes it on recovery.

The interface is the **marker**, not any particular store or tool: whatever
copies the archive offsite writes the same JSON after its own verification check,
which operators and backup verification tooling can inspect. Restic is one possible mechanism and is *not*
the one in use (see "Current host state" below).

**Two kinds of evidence, two cadences.** A full read-back is expensive — the daily
archive is about 98 MB, and reading it back every day would push ~98 MB/day through
Backblaze B2, against a free egress allowance of roughly three times the data
stored per day. Requiring that daily would either trip the quota or force the
check to be disabled, which is how the old "recent zip" check came to exist. So:

| Evidence | File | Written when | Watchdog budget |
| --- | --- | --- | --- |
| `upload` | `ieee-offsite-<stamp>.json` | after each verified remote PUT (provider response, or a HEAD/stat that matches size and checksum) | 31 h, checked every run |
| `drill` | `ieee-offsite-drill-<stamp>.json` | after a full read-back and a restore | 90 days, only when `IEEE_OFFSITE_REQUIRE_DRILL=1` |

The daily question is "is the copy being replaced?", which cheap metadata answers
correctly: a stored SHA-256, an object version or an ETag that matches the archive
already proves the object matches. The
slower question — "would a restore work?" — belongs to a drill on its own schedule,
not to every run.

After each upload:

```bash
scripts/backup-offsite-verify.sh --mode upload \
  --archive  <the local archive> \
  --target   b2:ieee-offsite \
  --remote-sha256 <the store's sha256, when it reports one>
```

After a read-back drill (manual or on a slow cron):

```bash
scripts/backup-offsite-verify.sh --mode drill \
  --archive  <the local archive> \
  --target   b2:ieee-offsite \
  --read-back <a copy fetched back FROM the target> \
  --restore-checked
```

`--target` must be offsite storage, never a local path. Upload mode refuses a
checksum that disagrees with the archive; drill mode refuses a read-back that does
not match and requires `--restore-checked`. A marker looks like:

```json
{
  "version": 1,
  "kind": "upload",
  "verifiedAt": "2026-11-24T03:10:00Z",
  "archiveSha256": "<64 hex>",
  "archiveName": "ieee-sqlite-2026-11-24T024000Z.zip",
  "target": "b2:ieee-offsite",
  "bytes": 97823114,
  "proof": "metadata",
  "remoteSha256": "<64 hex>"
}
```

Markers are append-only: each is evidence for one run, and rotation does not
rewrite them. The upload marker verifier checks that the newest marker is within the configured
age budget. The current Levelrail host watchdog uses the completed-upload log.

How the copy job gets the archive back depends on the store. A drill fetches one
archive back from the target into a scratch directory and restores it; the tool
that moved the bytes does not matter, only that the read-back matches the stored
checksum and the restore was exercised. The `--restic-snapshot` flag exists for a
Restic target and is optional everywhere else.
`tests/unit/server/ops-offsite-marker.test.ts` pins both verdicts, including the
regressions "a recent local archive with no marker fails" and "a fresh drill cannot
mask a stale upload".

**Levelrail host evidence.** The nightly timer and hourly watchdog run on
the Oracle server. Use a full remote read-back and isolated restore to verify
the encrypted bundle after confirming its checksum and authentication.


### Staging backups

The isolated staging database and uploads are part of the host Levelrail backup
set. The staging application uses disposable payment and mail fixtures for
acceptance. Keep production credentials and live attendee activity out of
staging.

### Rollback

Record the live image digest and SQLite schema before deployment. CD waits for
readiness and the expected build fingerprint. Select a rollback image only
after verifying it can open the live database. Schema v3 requires a compatible
image. Before reverting to v2, authorize a database restore and account for
writes made after the recovery archive was taken.

## Edge caching

Public HTML is served with a shared-cache directive so a CDN can absorb repeat
traffic without waking the Node process:

```text
Cache-Control: public, s-maxage=300, stale-while-revalidate=300
```

The policy lives in `src/server/http/cache.ts` and is applied by the
`publicCacheMiddleware` in `src/root.tsx`. It is deliberately conservative:

- **Path allow-list.** Only the routes listed in that module are cacheable. A new
  route is not cached until it is added there, so a mistake costs a cache hit,
  never correctness.
- **Session cookie.** A request carrying `SESSION_COOKIE_NAME` is never given the
  shared directive. `server.mjs` instead stamps those responses
  `Cache-Control: private, no-store` (after the static mounts, before React
  Router), so a signed-in document can never land in a browser's heuristic
  cache entry; route handlers that set their own directive still override it.
- **200 only.** Redirects, error-boundary responses and 5xx are never pinned.
- **Documents only.** `*.data` requests and `/api/*` are excluded.

This is safe because the public document carries no user state: authentication
lives in `AuthProvider`, which calls `/api/session` after hydration. The HTML a
signed-out visitor receives is identical for every visitor.

### Cloudflare

Cloudflare's default cache level does not cache HTML, so `s-maxage` alone leaves
`cf-cache-status: DYNAMIC`. To actually use the edge, add a Cache Rule for the
public hostnames:

| Field | Value |
| --- | --- |
| When incoming requests match | `URI Path` in `/`, `/about`, `/contact`, `/pricing`, `/events`, `/societies`, `/full-execom`, `/infinia`, `/flagships` — or a `starts_with` test per prefix |
| Then | Eligible for cache, Edge TTL *Use cache-control header if present* |

Do **not** add a catch-all rule. `/my-events`, `/register/*`, `/payment/*`,
`/ticket/*`, `/c/*`, `/admin/*`, `/api/*` and `/auth/*` must stay uncached; the
allow-list in `cache.ts` already refuses to mark them, and a broad Cache Rule
would override that.

`/files/*` is served with `public, max-age=300, s-maxage=3600`. Filenames are
generated UUIDs, but visibility is re-checked at the origin on every request
so an unpublish takes effect within that window; a year-long immutable cache
would keep a hidden record's file edge-visible long after it was taken down.

### In-process cache

`src/server/public/cache.server.ts` memoises the public readers for 30 seconds.
This is the layer that matters when the edge is cold or not configured at all:
better-sqlite3 is synchronous, so every query on a render blocks the event loop
for its full duration. The TTL matches `s-maxage`, so an admin who publishes an
event sees it on the public site within the same half-minute the CDN already
imposes. The admin UI reads through `/api/*`, which is never cached, so an editor
always sees their own write immediately.
