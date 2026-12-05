# IEEE Sahrdaya — contributor and agent contract

This file is the operational contract for humans and coding agents working in this repository. Keep it aligned with the actual architecture and deployment workflow.

## Current architecture

- React 19 + React Router 7 Framework Mode (SSR), TypeScript, Vite 8.3, Tailwind CSS 4
- TanStack Query for browser-side query caching only
- better-sqlite3 as the single application database, owned by the app server
- Docker Compose service topology for local/staging, deployed by Levelrail as blue-green containers; Cloudflare in front. A small standalone Traefik still fronts a few non-IEEE host routes. Dokploy was removed on 2026-12-05 (see the deployment contract).

The application has **one** runtime service per environment: the `web` app server.
It owns HTML, SSR, `/api/*`, authentication, file serving, and the SQLite
database. There is no separate backend process.

The pre-SQLite backend (PocketBase) was removed from the repository on
2026-12-01. Its last tree, including hooks, migrations and the Compose service,
is preserved by the git tag `legacy/pocketbase-final` — that tag, not a file on
`main`, is the rollback reference. The `<project>_pb_data` volume still exists on
the production host and must never be deleted as a side effect of a tidy-up; a
database rollback is a restore from backup, not a swap back to that service.

## Non-negotiable boundaries

1. `/api/*` belongs to the app server. It is served from `src/routes/api.*.ts`, which dispatch into `src/server/*`. There is no second API process and no proxy to one.
2. Browser authentication is an opaque session token in an HttpOnly `__Host-` cookie. The browser never holds a readable credential, and logout is a server-side delete.
3. Public SSR reads use `src/server/public/*.server.ts`, which query SQLite directly. There is no credential-free HTTP client and no internal API base URL.
4. Never expose the session token to JavaScript, and never put a signing key in the browser bundle.
5. Ordinary single-record CRUD goes through the policy-gated collection surface (`/api/records/:name`). Use a dedicated command route only for a real transaction, privileged command, webhook, or server-only integration. Every collection create, edit and delete must append an `admin_audit_log` row in the same transaction.
6. `sqlite/schema.sql` is the only schema source of truth. A change to an existing table needs a forward step in `src/lib/db-migrate.server.ts` and a `SCHEMA_VERSION` bump; the database is upgraded in place, never rebuilt.
7. Financial, ticket, capacity, coupon, role, and check-in invariants must remain correct when the React UI is bypassed.
8. Staging and production databases, files, OAuth configuration, encryption keys, payment secrets, and domains are isolated.
9. Do not edit application source on the deployment host. Source changes go through Git/GitHub and the repository branch workflow.
10. Do not manually replace a Levelrail-managed app with a temporary Compose file or container under the same service name, and do not start a second copy of the production app. It would run jobs and live mail against the production database.

## Source-of-truth map

```text
src/routes.ts                 route ownership
src/root.tsx                  document shell/providers/global metadata + cache middleware
src/routes/                   React Router HTML/resource routes, including /api/*
src/server/                   application server: auth, authz, registration, payments,
                              attendance, certificates, notifications, collections
src/server/public/            public credential-free SSR readers (direct SQLite)
src/server/http/              shared HTTP helpers and the public cache policy
src/lib/db.server.ts          the single SQLite connection and statement cache
sqlite/schema.sql             the only schema source of truth
src/lib/db-migrate.server.ts  schema version, forward migrations, boot refusals
scripts/ieee-backup-export.sh     database + uploads backup and restore
scripts/backup-offsite-verify.sh  verified-offsite-copy marker (watchdog reads it)
scripts/ieee-ops-watchdog.sh      host watchdog: disk, containers, backups, offsite
scripts/audit/                    staging audit harness (fixtures, HTTP/API, UI, axe)
.opencode/skill/                  project skills (staging-audit, ops-watchdog, repo-docs)
src/features/                 feature UI
src/components/               shared UI
src/server/readiness.server.ts  what /healthz reports; fail = 503
src/server/build-identity.server.ts  commit/tree baked into the image and reported by /healthz
src/server/integrations.server.ts    which outbound integrations may act here
src/server/jobs/backup-verify.ts     safe archive inspection + db/media coherence
src/server/jobs/offsite-marker.ts    verified-offsite-copy marker interface
Dockerfile                    app server build + Node 22 SSR runtime
docker-compose.yml            production/staging service topology
.github/workflows/ci.yml      automated quality gates
.github/workflows/cd.yml      CI-gated Levelrail deployment + post-deploy verification
```

## Routing and SSR

Route ownership is explicit in `src/routes.ts`.

Public content that should rank must be server-rendered and have a stable leaf URL. Published events use `/events/:slug`; event slugs are immutable after creation. Societies also have stable crawlable leaf routes. The public blog was removed on 2026-11-22 and must not be reintroduced without a product decision.

The public document is anonymous: authentication is resolved in the browser by
`AuthProvider`, which calls `/api/session` after hydration. That is what lets
`src/server/http/cache.ts` mark public pages as shared-cacheable. Do not render
user state into the SSR document — it would make the cache unsafe and the page
uncacheable.

Authenticated/admin reads happen in the browser and are authorized per request by
the app server.

## Backend change rules

Choose the enforcement layer by intent:

- API access control → the capability checks in `src/server/authz/` plus the route's own `requireApiUser`.
- Record/state-transition invariant → a CHECK constraint or trigger in `sqlite/schema.sql`, or the service module that owns the transition.
- Multi-record all-or-nothing operation → `withTransaction` in `src/lib/db.server.ts`.
- New field/table/index/constraint → `sqlite/schema.sql`. A change to an existing table is a forward step in `src/lib/db-migrate.server.ts` plus a `SCHEMA_VERSION` bump there; a version bump alone does not alter a table. See `docs/sqlite-migrations.md`.

Current transactional/privileged command areas include event registration, coupon sync, user role changes, payment confirmation, ticket/check-in operations, attendance, certificates, and payment reconciliation.

When adding or changing a command, test the failure path as carefully as the success path. Partial writes are not acceptable.

## Authentication and roles

Account roles are stored on `users.role`:

```text
user
chair
content
admin
```

- `user` can access their own protected records plus public data.
- `chair` is scoped to societies they chair.
- `content` has elevated editorial capabilities; the public blog product was removed on 2026-11-22.
- `admin` has administrative access and privileged commands.

Workspace assignments use the simplified capability roles `Organizer`,
`Finance`, `Registration Staff`, `Check-in Staff`, and `Content Editor`.
Assignments are branch-, society-, or event-scoped as appropriate. Historical
role codes remain readable and are normalized to compatible storage aliases;
organizational titles stay in Execom/assignment metadata and do not grant
permissions by themselves.

Generic user updates must not be able to change `role`; use the dedicated admin role command.

Google OAuth is the normal production login path. Password auth is not a normal end-user login flow. The isolated staging database has OAuth disabled by default so it cannot reuse production OAuth credentials; configure a separate staging OAuth client or disposable test account before authenticated acceptance.

## Registration/payment/check-in invariants

Treat event registration as a transaction, not generic CRUD.

A valid registration flow must keep capacity, coupon consumption, registration state, ticket/payment state, and counters coherent. Cancelled registrations must not occupy capacity or be resurrected by an unrelated payment callback. Check-in must validate the ticket/registration/event state and reject duplicates/invalid tickets.

Paid-event webhook handling must fail closed when its required secret is absent or invalid.

## UI and design expectations

Preserve the existing page-specific visual language instead of flattening the site into a generic component theme.

- Public IEEE surfaces use the IEEE blue/slate system and existing expressive typography/motion.
- The Events page intentionally uses playful handwritten annotations and editorial layouts.
- Admin surfaces use the scoped `.vh-admin` design system.
- Respect `prefers-reduced-motion`.
- Do not make critical information hover-only or color-only.
- Keep touch targets usable on mobile.
- Keep the homepage identity and every homepage section visible without JavaScript (see "Homepage cold-load behaviour" in `DESIGN.md`).

See `DESIGN.md` for the current design contract.

## Important commands

```bash
bun install --frozen-lockfile
bun run lint
bun run typecheck
bun run test
bun run build
node scripts/generate-gallery-derivatives.mjs --check
scripts/check-no-runtime-data.sh
bun run test:e2e
scripts/audit/run-staging-audit.sh
```

Local backend/web:

```bash
docker compose -f docker-compose.local.yml up --build
PORT=3000 bun run dev
```

## Testing contract

A change is not complete until it can survive a fresh SQLite database.

`bun run test:integration` runs three suites against real databases:
`tests/integration-db.mjs` checks repository methods and schema invariants,
`tests/integration-migrate-schema.mjs` checks forward migrations, and
`tests/integration-storage-guard.mjs` checks production storage safeguards.

CI runs `checks`, `integration`, and the compiled HTTP/Chromium `release-gate`
on pushes to `main` or `dev` and on pull requests. PRs into `main` validate the
arm64 container without publishing it. Only `main` publishes the web image by
commit tree. Run `bun run test:e2e` locally when the change touches browser
behaviour; CI runs the deterministic release gate.

Put backend authorization and transaction assertions in the integration suites. Browser E2E should cover SSR/navigation/SEO/guards and user-visible integration behavior.

Runtime application data is never source. `sqlite/schema.sql` is; `portal.db`,
its `-wal`/`-shm`/`-journal` sidecars, dumps and backups are not. `.gitignore`
and `.dockerignore` keep new ones out of Git and out of the image, and
`scripts/check-no-runtime-data.sh` fails if one is already in the index (for
example after `git add -f`). It reads tracked names only — never file contents —
and needs no history, so it works on a shallow checkout. If it fires, remove the
path from the index with `git rm --cached`, not from the working tree.

For regressions found on staging, add a test when practical before declaring the fix complete.

## Branch and deployment contract

There are two deliberate lanes:

```text
main        → CI → CD → production (Levelrail rolls out the arm64 image digest)
local worktree → Levelrail image auto-update or scripts/deploy-local.sh --staging → staging
```

`main` requires a pull request, resolved review conversations, and green
`checks`, `integration`, and `release-gate` checks from GitHub Actions.
Neither `main` nor `dev` can be deleted or force-pushed under the branch rules.

Production CD reacts to successful CI from a push to this repository's `main`.
It verifies that the tested SHA is still the current `main` head, pins it to
`deploy/production`, retags the CI-published image, and asks Levelrail to roll
the pinned digest out to `ieee-prod` blue-green (the official Levelrail GitHub
Action, OIDC, no long-lived deploy secret). It then verifies that `/healthz`
reports the tested release's build fingerprint. A `dev` push runs CI but deploys
nothing.

CD requires repository variable `LEVELRAIL_API_URL` and a CI trust on the app:

```text
lrail apps ci trust add ieee-prod --provider github \
  --repo Phloraxx/IEEE-sahrdayaCET --ref refs/heads/main
```

The Levelrail control plane must be reachable over HTTPS from GitHub. Without
both, CD fails before moving the production tag, so nothing is promoted without
a deploy path.

Staging follows the `:production` tag through Levelrail image auto-update
(5-minute poll), so a promoted release reaches staging without a second deploy
call. It can also be deployed from the machine you are working on with
`./scripts/deploy-local.sh --staging`, which builds the checked-out commit and
health-gates it.

The Levelrail apps and their persistence are distinct:

```text
production app:  ieee-prod     volumes app-ieee-prod-data (/app/data), app-ieee-prod-backups
staging app:     ieee-staging  volume app-ieee-staging-data (/app/data)
frozen legacy volumes: ieee-rewrite-i9ir8q_pb_data, ieee-dev-staging_pb_data (unused)
```

Application data lives in the Levelrail volumes above; production backup copies
stay on the host. Do not attach either app to a retired Dokploy project.

The `Production` GitHub environment only accepts `main`. Privileged CD runs
must also validate the triggering event, repository, and branch before doing
any work.

Dokploy was removed on 2026-12-05. Its control plane, PostgreSQL, Compose
records, PayGate Swarm specs, preview service, webhook secrets, project networks
and `/etc/dokploy` metadata are gone; recovery copies are under
`/home/drvij/ieee-backups/dokploy-*20261205*`. Do not reinstall it or start a
container under the old project names: it would run production jobs and live mail
against the old host database. The standalone Traefik container remains for a few
non-IEEE host routes; its config lives under `/etc/dokploy/traefik` only for
historical reasons.

## Environment and container safety

The canonical production deployment is the published image digest on the
`ieee-prod` Levelrail app; `docker-compose.yml` is the service topology used for
local runs and by `scripts/deploy-local.sh`.

The web service reads its database from a bind mount, not from another container:
`SQLITE_DATA_DIR` provides `/app/data/portal.db` and `UPLOADS_HOST_DIR` provides
`/app/data/uploads`. They are separate mounts and can drift, so back them up
together — see `docs/deployment.md` § Backup and rollback.

`GET /healthz` returns 503 when database readiness fails. An unhealthy job
runner or overdue backup is diagnostic. The response publishes a build
fingerprint that both deploy lanes compare against the release they shipped.
Keep its body free of paths, hosts, error strings and commit SHAs; reasons belong
on the admin data-health page.

The retired backend's volumes are frozen and unused. Nothing starts that service,
nothing routes to it, and the app does not read from it; do not add a dependency
edge from `web` to it, and do not treat starting it as a rollback.

Staging must not act on production integration credentials. Paid registration
initiation requires `PAYGATE_SANDBOX=true`, and `live` mail is refused outside
production. Separating the remaining OAuth and relay credentials is operator work
listed in `docs/release-checklist.md` § 10.

Staging is configured with `DEPLOY_ENV=staging`, `SITE_URL=https://staging.ieeesahrdaya.com`, `noindex`, a staging-only encryption key, and disabled production integrations. Its initial data is a scrubbed snapshot of production; it diverges independently after creation.

If staging or production serves stale code, inspect running container provenance before changing application code. A container created from a temporary Compose file can shadow the canonical service even when it is healthy.

Never point staging at the production `pb_data` volume or the production `portal.db`, and never copy production OAuth, payment, SMTP, or other integration secrets into staging.

If a container's provenance is unclear, `docker exec <container> cat /app/build/git-commit` names the commit it was built from, and `/healthz` reports a fingerprint of it.

## Production release gate

Do not call a release production-ready only because public routes return 200.

Before future production releases:

1. develop and validate accepted work on `dev`/staging;
2. review the `dev` → `main` production diff;
3. resolve any `main`/`dev` divergence intentionally in the production PR;
4. get full CI green on the exact release candidate;
5. deploy staging and run `scripts/audit/run-staging-audit.sh` (HTTP/API, every admin route, UI/rails/mobile, axe) plus any authenticated acceptance the change specifically needs;
6. verify enabled production integrations and OAuth configuration;
7. take a fresh production backup with `scripts/ieee-backup-export.sh` and confirm it restores, and confirm the newest offsite verification marker is fresh (`.opencode/skill/ops-watchdog/SKILL.md`);
8. merge to `main` and let CI-gated CD deploy;
9. perform post-deploy health, public-route, login, and safe authenticated checks — CD has already verified the build identity, so a green CD run means the new image is serving.

See `docs/release-checklist.md` for the detailed procedure.

## Documentation contract

Architecture, security, deployment, and product behavior changes are incomplete until the relevant documentation is updated in the same branch. Follow `.opencode/skill/repo-docs/SKILL.md` and run `node scripts/audit/check-docs.mjs`; it checks live-doc links, stale deployment claims and referenced commands.

Primary docs:

- `README.md`
- `AGENTS.md`
- `DESIGN.md`
- `PRODUCT.md`
- `docs/architecture.md`
- `docs/security-architecture.md`
- `docs/deployment.md`
- `docs/release-checklist.md`
- `.opencode/skill/*/SKILL.md` for repeatable procedures

Do not commit secrets, production credentials, private backup locations, deployment tokens, or temporary server workarounds into documentation.
