# IEEE Sahrdaya — contributor and agent contract

This file is the operational contract for humans and coding agents working in this repository. Keep it aligned with the actual architecture and deployment workflow.

## Current architecture

- React 19 + React Router 7 Framework Mode (SSR), TypeScript, Vite 8.3, Tailwind CSS 4
- TanStack Query for browser-side query caching only
- better-sqlite3 as the single application database, owned by the app server
- Docker Compose service topology for local runs, deployed by Levelrail in production/staging as single-replica stop-first containers (`deploy.stop_first_default=true`); Cloudflare in front. Dokploy was retired on 2026-12-05.

The application has **one** runtime service per environment: the `web` app server.
It owns HTML, SSR, `/api/*`, authentication, file serving, and the SQLite
database. There is no separate backend process.

Administrative pages are server-first: each route's `loader` resolves the
caller, applies the capability rule and reads SQLite; each write is a named
intent on that route's `action`. The administrative browser API is retired — do
not reintroduce one.

The pre-SQLite backend (PocketBase) was removed from the repository on
2026-12-01. Its last tree, including hooks, migrations and the Compose service,
is preserved by the git tag `legacy/pocketbase-final` — that tag, not a file on
`main`, is the rollback reference. The `<project>_pb_data` volume still exists on
the production host and must never be deleted as a side effect of a tidy-up; a
database rollback is a restore from backup, not a swap back to that service.

## Non-negotiable boundaries

1. `/api/*` belongs to the app server. It is served from `src/routes/api.*.ts`, which dispatch into `src/server/*`. There is no second API process and no proxy to one. The remaining routes are interaction islands (certificate studio and rendering, attendance sessions, scan desk, attendee registration/payment, uploads, the payment webhook, session lookup) — not a general data API for pages.
2. Browser authentication is an opaque session token in an HttpOnly `__Host-` cookie. The browser never holds a readable credential, and logout is a server-side delete.
3. Public SSR reads use `src/server/public/*.server.ts`, which query SQLite directly. There is no credential-free HTTP client and no internal API base URL.
4. Never expose the session token to JavaScript, and never put a signing key in the browser bundle.
4a. Every administrative page goes through `requireWorkspace` in `src/server/admin/guard.ts` (capability, plus `{ scope: "branch" }` for branch-wide destinations). A page must not re-implement the gate.
5. There is no generic records endpoint: no browser surface enumerates a table. Administrative writes are intents on the workspace route's `action`, dispatched into `src/server/admin/catalog.ts` (catalog rows) or the domain command module that owns the transition. Every catalog and command mutation appends an `admin_audit_log` row in the same transaction.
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
src/routes/admin.*            the administrative workspaces and their sub-routes
src/server/admin/guard.ts     the one administrative gate and AppError→HTTP mapping
src/server/admin/catalog.ts   field allow-lists and audit for catalog rows
src/server/admin/operations.ts barrel re-exporting operations-{read,manual,commands,cancellation,shared}.ts (event feed, manual registration, registration/waitlist/refund commands, cancellation decisions); DTOs in operations-types.ts
src/server/admin/service.ts    barrel re-exporting service-{registrations,payments,health,users,events,shared}.ts (admin read/write services)
src/server/                   application server: auth, authz, registration, payments,
                              attendance, certificates, notifications, collections
src/server/public/            public credential-free SSR readers (direct SQLite)
src/server/http/              shared HTTP helpers and the public cache policy
src/lib/db.server.ts          the single SQLite connection and statement cache
src/server/auth/identity.server.ts user and session repositories
src/server/jobs/backup-worker.mjs isolated SQLite snapshot and upload inventory
sqlite/schema.sql             the only schema source of truth
src/lib/db-migrate.server.ts  schema version, forward migrations, boot refusals
scripts/ieee-backup-export.sh     database + uploads backup and restore
scripts/backup-offsite-verify.sh  verified-offsite-copy marker (watchdog reads it)
scripts/levelrail-restore-drill.sh weekly remote read-back, decrypt and SQLite check
scripts/ieee-ops-watchdog.sh      host watchdog: disk, containers, backups, offsite, drill
scripts/audit/                    docs checker + payload measurement (CI / release gate)
.opencode/skill/                  project skills (ops-watchdog, repo-docs)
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

Private admin documents render from server loaders. Authorize every loader, resource and command independently. Keep personalized documents outside the public cache.

## Backend change rules

Choose the enforcement layer by intent:

- API access control → the capability checks in `src/server/authz/` plus the route's own `requireApiUser`.
- Record/state-transition invariant → a CHECK constraint or trigger in `sqlite/schema.sql`, or the service module that owns the transition.
- Multi-record all-or-nothing operation → `withTransaction` in `src/lib/db.server.ts`.
- New field/table/index/constraint → `sqlite/schema.sql`. A change to an existing table is a forward step in `src/lib/db-migrate.server.ts` plus a `SCHEMA_VERSION` bump there; a version bump alone does not alter a table. See `docs/sqlite-migrations.md`.

Boot verifies more than `user_version`: a current database must match
`sqlite/schema.sql` structurally. `verifyBaseline` diffs the live database
against a reference built from the schema file — every table, column, index
(including partial/unique predicates), trigger, foreign key and `CHECK`
expression — and refuses a mismatch as `DB_SHAPE_INVALID`. Extra objects and
columns are tolerated, not fatal. `LEGACY_SHAPE_MARKERS` only classifies shipped v4/v5 shapes so the
forward ladder (v4 → v5 → v6) can run; pre-v4 files are refused
(`DB_TOO_OLD`/`DB_UNRECOGNISED`). Do not extend it to describe the current shape.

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
- `chair` and `content` carry only legacy baseline access (`chair` grants `workspace.view`); scoped society and event permissions come from active rows in `organization_assignments`.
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
Apply authenticated provider updates through the shared payment transaction.
Finance approval can queue a refund. A collected balance changes only when
verified external refund evidence is recorded. The schema enforces
`refunded_paise <= collected_paise` and the sum of `processed` refunds, so any
command that zeroes a collected amount must first refuse or reverse a payment
that has refunds on record; it cannot zero it underneath an in-flight refund.

A payment create retry reuses the stored idempotency identity. A provider
session that is authoritatively `expired` or `cancelled` is recorded as
`previousPaymentId`, and only then does a replacement attempt get a new key; a
`paid` replay is never replaced. Do not randomise the key per request.

A `queued` refund approval may be corrected or withdrawn; a `submitted`
transfer may not be cancelled locally. Withdrawal changes no collected or
refunded money. Every confirmed registration (including a free one) queues its
ticket in the same transaction that confirms it.

Free self-service registrations confirm without a payment transition, so
`createRegistration` must enqueue the ticket itself. Permanent mail failures
stop after one attempt; transient SMTP/network failures keep their backoff.

## UI and design expectations

Preserve the existing page-specific visual language instead of flattening the site into a generic component theme.

- Public IEEE surfaces use the IEEE blue/slate system and existing expressive typography/motion.
- The Events page intentionally uses playful handwritten annotations and editorial layouts.
- Admin surfaces use the scoped `.desk` design system.
- Respect `prefers-reduced-motion`.
- Do not make critical information hover-only or color-only.
- Keep touch targets usable on mobile.
- Keep the homepage identity and every homepage section visible without JavaScript (see "Homepage cold-load behaviour" in `docs/design.md`).

See `docs/design.md` for the current design contract.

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
```

Local backend/web:

```bash
docker compose -f docker-compose.local.yml up --build
PORT=3000 bun run dev
```

## Testing contract

A change is not complete until it can survive a fresh SQLite database.

`bun run test:integration` runs four suites against real databases:
`tests/integration-db.mjs` checks repository methods and schema invariants,
`tests/integration-migrate-schema.mjs` checks forward migrations,
`tests/integration-storage-guard.mjs` checks production storage safeguards, and
`tests/integration-remediation.mjs` checks the payment-attempt, refund,
waitlist, last-admin and cross-connection regressions.

CI runs `checks`, `integration`, and the compiled HTTP/Chromium `release-gate`
on pushes to `main` and on pull requests. PRs into `main` validate the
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
candidate worktree → scripts/deploy-local.sh --staging → isolated staging
```

`main` requires a pull request, resolved review conversations, and green
`checks`, `integration`, and `release-gate` checks from GitHub Actions.
`main` cannot be deleted or force-pushed under the branch rules.

Production CD reacts to successful CI from a push to this repository's `main`.
It verifies that the tested SHA is still the current `main` head, retags the CI-published image, and asks Levelrail to roll
the pinned digest out to `ieee-prod` using single-replica stop-first replacement
(the official Levelrail GitHub Action, OIDC, no long-lived deploy secret). It then verifies that `/healthz`
reports the tested release's build fingerprint and checks public content before
advancing `deploy/production`.

CD requires repository variable `LEVELRAIL_API_URL` and a CI trust on the app:

```text
lrail apps ci trust add ieee-prod --provider github \
  --repo Phloraxx/IEEE-sahrdayaCET --ref refs/heads/main
```

The Levelrail control plane must be reachable over HTTPS from GitHub. Without
both, CD fails before moving the production tag, so nothing is promoted without
a deploy path.

Staging runs an independently selected candidate through
`./scripts/deploy-local.sh --staging`. Production tags never move staging.
Compiled release-gate tests use an isolated database and a local PayGate
fixture. Run staging acceptance when a change needs its real proxy or
integration configuration.

The Levelrail apps and their persistence are distinct:

```text
production app:  ieee-prod     volumes app-ieee-prod-data (/app/data), app-ieee-prod-backups
staging app:     ieee-staging  volume app-ieee-staging-data (/app/data)
frozen legacy volumes: ieee-rewrite-i9ir8q_pb_data, ieee-dev-staging_pb_data (unused historical volumes)
```

Application data lives in the Levelrail volumes above; production backup copies
stay on the host. Dokploy was removed on 2026-12-05 (recovery backups remain under `/home/drvij/ieee-backups/dokploy-*20261205*`); never attach an app to retired containers or project names.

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

Production `ieee-prod` is limited to `2Gi` memory (`2Gi` swap) and `2` CPUs,
with `NODE_OPTIONS=--max-old-space-size=1536`. The limits live on the Levelrail
app spec so a rollout keeps them; `docker update` is only a live stop-gap.
`scripts/levelrail-restore-drill.sh` runs weekly from the host crontab and its
marker freshness is part of the watchdog. See `docs/deployment.md`.

The retired backend's volumes are frozen and unused. Nothing starts that service,
nothing routes to it, and the app does not read from it; do not add a dependency
edge from `web` to it, and do not treat starting it as a rollback.

Staging must not act on production integration credentials. Paid registration
initiation requires `PAYGATE_SANDBOX=true`, and `live` mail is refused outside
production. Separating the remaining OAuth and relay credentials is operator work
listed in `docs/release-checklist.md` § 10.

Staging is configured with `DEPLOY_ENV=staging`, `SITE_URL=https://staging.ieeesahrdaya.com`, `noindex`, a staging-only encryption key, and disabled production integrations. Its initial data is a scrubbed snapshot of production; it diverges independently after creation.

If staging or production serves stale code, inspect running container provenance before changing application code. A container created from a temporary Compose file can shadow the canonical service even when it is healthy.

Never point staging at the production SQLite database (`portal.db`) or production uploads, and never copy production OAuth, payment, SMTP, or other integration secrets into staging.

If a container's provenance is unclear, `docker exec <container> cat /app/build/git-commit` names the commit it was built from, and `/healthz` reports a fingerprint of it.

## Production release gate

Do not call a release production-ready only because public routes return 200.

Before future production releases:

1. develop and validate accepted work on a candidate branch and staging;
2. review the PR diff against `main`;
3. resolve any conflicts intentionally in the production PR;
4. get full CI green on the exact release candidate;
5. deploy staging and verify it serves the new digest healthy (`/healthz` build fingerprint matches the release tree) plus any authenticated acceptance the change specifically needs — HTTP/API, every admin route, UI/rails/mobile and axe coverage lives in the seeded CI lanes (`release-gate`, `browser-extended`);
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
- `docs/design.md`
- `docs/product.md`
- `docs/architecture.md`
- `docs/security-architecture.md`
- `docs/deployment.md`
- `docs/release-checklist.md`
- `.opencode/skill/*/SKILL.md` for repeatable procedures

Do not commit secrets, production credentials, private backup locations, deployment tokens, or temporary server workarounds into documentation.
