# Architecture

## Runtime topology

```text
Internet
  │
Cloudflare
  │
Levelrail Caddy :8088  (Traefik only for www/Dusk/bijoy host routes)
  │
  └── /* and /api/* ─► React Router app server :3000
                            │
                            ├── portal.db   (SQLite, WAL, Levelrail volume)
                            └── uploads/    (same volume)
```

There is one deployable service and two pieces of persistent state per
environment. The app server owns HTML, SSR, `/api/*`, authentication, file
serving, and the database.

The pre-SQLite backend was removed from the repository on 2026-12-01 and its
frozen volumes are unused. The app server does not read from them and has no
dependency edge to them.

## Web service

React Router v7 Framework Mode owns HTML routes, SSR loaders, metadata/resource routes, the React UI, and the `/api/*` namespace.

Public SSR loaders read SQLite directly through `src/server/public/*.server.ts`. Those queries encode the visibility rules as `WHERE` clauses, so the rule that used to live in collection config now lives next to the query and there is no second path to the data.

The browser calls the same origin for everything. Administrative pages are server-rendered: the route's `loader` resolves the caller, applies the capability rule and reads SQLite directly, so the page arrives with its data. The browser is never the authorization boundary and no longer fetches an administrative read model over HTTP.

A handful of interaction islands keep dedicated endpoints because their DOM is genuinely imperative and their data is polled or paged by the component itself: the certificate studio and registry rendering, attendance sessions, the scan desk, registration/payment for attendees, uploads, and the payment webhook. Everything else is a loader or an action.

The database is opened as one process-wide connection in WAL mode. better-sqlite3 is synchronous, so the event loop is the write queue — that is what makes a single connection faster than a pool, and it is also why the process must not be scaled to more than one replica.

## Application server

The app server owns:

- Google OAuth and the session cookie;
- authorization and capability checks (`src/server/authz/`);
- SQLite persistence, schema, indexes, constraints and triggers;
- file storage and serving (`/files/*`, `/api/uploads/*`);
- transactional commands (`withTransaction` in `src/lib/db.server.ts`);
- payment and notification integrations;
- bounded privileged diagnostics on `/admin/settings`, which renders derived issues and counts instead of exposing full operational collections.

Sessions are opaque random tokens in an HttpOnly `__Host-` cookie. Only the
sha256 of the token is stored, so logout is a `DELETE` and a database leak does
not hand out live sessions. The browser never holds a readable credential.

User and session queries live in `src/server/auth/identity.server.ts` and share
the transaction queue in `src/lib/db.server.ts`. The backup worker opens its own
read-only connection for the snapshot and scans uploads off the HTTP thread.

Sessions, uploads and the database all live on host bind mounts, so a container replacement never moves state.

## Request ownership

`/api/*` belongs to the app server, served from `src/routes/api.*.ts`, which
dispatch into `src/server/*`.

There is no proxy for `/api`. A leftover proxy entry shadows the app's own
routes — that is the dev-time mirror of the production Traefik bypass that broke
the cutover once already.

## Administrative workspaces

The shell reads the session and current assignments on the server. The destination list is a convenience. Each route enforces access again. Per-account cookies hold theme, sidebar width, density, queue filters and recent paths. Treat them as untrusted input. Resolve recent paths and own activity against current scope before returning names. Command search at `/admin/find` runs on demand.

The principal destinations are listed below.

| Destination | What it answers |
| --- | --- |
| `/admin` | the overview: attention queue, live events, recent audit |
| `/admin/events` | the catalogue; `/admin/events/new` starts a draft |
| `/admin/events/:id` | one event: overview, closeout, attendees, attendance, payments, coupons, certificates, team, activity, settings — one loader selects the active tab |
| `/admin/events/registrations` | filtered queue, bulk delivery and matching CSV |
| `/admin/registrations/:id` | the same detail from search, queues and finance |
| `/admin/events/certificates` | certificate registry and exports |
| `/admin/people` | accounts, the committee directory, workspace appointments |
| `/admin/finance` | the branch ledger and its exceptions |
| `/admin/societies` (legacy `/admin/website` alias) | Societies directory and public profiles |
| `/admin/settings` | database consistency, record counts, integration state |

`/admin/check-in` remains a destination of its own because the scan desk is a camera tool, not a report. The retired addresses (`/admin/dashboard`, `/admin/payments`, `/admin/registrations`, `/admin/certificates`, `/admin/execom`, `/admin/users`, `/admin/access`, `/admin/data-health`) are 301 redirects served by `src/routes/admin.legacy-redirect.ts`.

Every workspace route follows the same shape:

```text
loader  → requireWorkspace(request, capability, { scope }) → server module → SQLite
action  → named intent → domain command → SQLite, then revalidate this route
```

`requireWorkspace` is the single gate (`src/server/admin/guard.ts`): a session is not workspace access, and a workspace is not a capability. `scope: "branch"` is required by the destinations that belong to the branch as a whole. Domain refusals are `AppError`s, which `withAppErrors` maps to the HTTP status the service chose rather than a 500.

Writes are named commands, never row edits: `save`, `workflow`, `cancel`, `archive`, `recompute`, `command` (registration), `manual`, `cancellation-decision`, `role`, `membership`, `assignment-create`, `assignment-deactivate`, `society-save`, `society-visibility`, `execom-save`, `execom-delete`.

## Collection reads versus commands

There is no generic records endpoint (that surface and its server modules were retired in PR305). Public and page reads are typed SSR loaders over `src/server/public/*.server.ts`, which query SQLite directly and apply the publication/visibility rules there; attendee and payment pages read through the same server modules. Nothing browser-facing can enumerate a table generically.

Administrative writes go through the workspace action into `src/server/admin/catalog.ts` (`createCatalogRecord`, `updateCatalogRecord`, `deleteCatalogRecord`), which keeps the field allow-lists, the branch-wide rules for structural fields, the upload columns and the audit row in one place.

The response is **camelCase**: `projectRow()` renames each projected column with `wireKey()`
(`max_capacity` → `maxCapacity`), which is the same naming the filter grammar, sort and write
bodies already accept (`resolveColumn()`). Only column *names* are renamed. Columns a client
reads as structured values must be declared in the collection's `jsonColumns` (`events`:
`form_template`, `eligible_semesters`, `eligible_programmes`, `requirements`, `coupons`) and are
parsed once at that boundary; nothing inside any other value is rewritten. Columns the reader may
not see are removed *before* renaming, so a projection is never widened by the response mapping.
An admin editor is hydrated from its route loader (`getEventForEditor`), so it cannot render before it has the stored row; a save posts the whole payload it displayed, and the server writes only the columns it allows.

Use a dedicated command route when an operation must enforce cross-table state invariants inside `withTransaction`:

| Command | Why it is not ordinary CRUD |
| --- | --- |
| Event registration | capacity, coupon, ticket/payment state and counters commit together |
| Coupon set sync | multiple coupon records must reconcile atomically |
| User role change | the collection surface intentionally forbids role mutation |
| Manual payment confirmation | registration/payment state, ticket issuance, audit metadata, and notification outbox eligibility move together |
| Provider payment transition | webhook, reconciliation poll and attendee refresh share one transaction: provider state, ticket, ledger and outbox rows commit together and never regress a confirmed payment |
| Payment expiry release | re-reads the row under the write lock and appends its audit row in the same transaction as the release; the provider status read it may rest on is opt-in (`PAYGATE_STATUS_READ`) and only an affirmative provider answer can release an initialised reservation |

The provider transition matches each delivery to the live registration and
payment ID. Pending, expiry and cancellation events cannot change a captured
amount or a refund. A matching paid delivery can repair a missing capture or
its status. Money received after the seat is released enters manual review.
Signed event IDs deduplicate deliveries inside the transaction. Signature
timestamps limit the delivery window, and the provider's paid timestamp
records capture time. Neither timestamp orders financial state transitions.

A retried create reuses the stored idempotency identity. Once the provider
authoritatively reports the session `expired` or `cancelled`, that id is
recorded as `previousPaymentId` and the replacement attempt is posted with a
new key, so a retry can never replay a dead session indefinitely. A replay that
is already `paid` keeps its payment ID for settlement. Each replacement uses the
snapshot returned by the previous conditional write. A lost race stops the retry.

Reconciliation prioritizes unpolled sessions and then the least recently polled.
Failed reads back off exponentially up to five minutes. The single scheduler
keeps these scheduling hints in memory and reconstructs its queue from SQLite
on restart. Failed reads never authorize a seat release.

Finance approves attendee requests for an explicit amount in paise. Approval
adds a queued refund against a collected payment. Finance can record an external submission or a failed attempt and can retry
after a recorded failure. The balance remains outstanding until confirmed
external evidence is recorded with the approved amount and reference. Finance
can also approve an amount for a cancelled event or late payment under review. The payment ledger
tracks partial and full completion, and the registration changes to refunded
only when its recorded collection has been returned in full. An approved
attendee cancellation releases the seat when the approved refund is recorded.
A standalone partial refund leaves the registration status intact.

A `queued` approval can be corrected (a compare-and-set on its id and amount)
or withdrawn before anything is sent. A `failed` attempt can be closed after
the operator records why it failed. A `submitted` transfer is never cancelled
locally: it may already have left the bank and must be resolved with provider
evidence. Withdrawal tombstones the approval's idempotency key, marks a linked
attendee request `withdrawn`, and leaves collected and refunded money
untouched. A stale screen cannot recreate or confirm a withdrawn approval
because the commands carry the approval id they observed.

Event refund policy text and request deadlines are preserved on new paid registrations. Finance determines
the authorized amount using the applicable terms and payment evidence. The
application enforces the remaining collected balance, including any previously
recorded refunds, and records the approval separately from completion.
Historical refund totals stay on their original ledger rows. Reports use ledger
collections and refunds, including when the registration status differs.

Event cancellation closes registrations and releases active seats and
waitlist offers in one transaction. Collected and refunded amounts stay on
the ledger. Remaining paid balances are sent to finance review for a policy
and amount decision. Cancellation notices are queued through the notification outbox. Existing provider sessions can still report late money
for review without restoring a seat. Manual unpaid registrations are staff
holds. Staff release them through the cancellation command.

Locking attendance takes a snapshot of the required session counts for
confirmed registrants. Normal scans can continue. The certificate audience
uses the snapshot until an authorized organizer reopens qualification.
An older lock without a snapshot must be reopened and locked again.

## Audit trail

Every privileged mutation appends one row to `admin_audit_log` inside the same
transaction as the change:

- command routes (publication, registration, payments, certificates, check-in,
  role changes) call `audit()` from `src/server/audit.ts`;
- admin catalog writes (`src/server/admin/catalog.ts`) and image uploads record `admin_audit_log` rows via
  `auditCollectionWrite()` (`src/server/admin/audit-collection.ts`), which records `<entity>.<kind>`, the
  entity id, the event/registration links, and only the changed columns in
  `before`/`after`. A delete is audited before the row disappears, because
  `event_id` and `registration_id` are foreign keys with `ON DELETE SET NULL`.

The admin dashboard's activity feed reads the same table. `google_sub` is
redacted, and the table is readable only with `reports.view`, scoped by the
caller's assignments.

## Schema ownership

`sqlite/schema.sql` is the reproducible baseline and the only schema source of
truth. It is idempotent: it creates missing objects. `src/lib/db-migrate.server.ts`
applies it at boot and owns the version marker (`PRAGMA user_version`), the
forward migrations between versions, and the refusals for a database it cannot
place — see `docs/sqlite-migrations.md`.

The file only creates. Altering an existing column — a type, a `NOT NULL`, a
CHECK — needs a forward step in the migration module, which rebuilds the table in
one transaction; a version bump alone does not do it.

Production storage is not created by the app. With `DEPLOY_ENV=production` a
missing, empty or non-database `SQLITE_PATH` is refused before anything opens it,
so a lost bind mount fails the boot instead of serving an empty portal; a new
database is created only by `scripts/init-database.ts`.

A fresh database file must become a usable backend from `schema.sql` alone.
`tests/integration-db.mjs` proves it by building the previous schema version,
booting it through the real path, and exercising every repository method on the
upgraded file.


## Authentication

The browser starts a Google OAuth flow at `/auth/google`; the server performs the
code exchange and sets an opaque session cookie. `AuthProvider` then calls
`/api/session` after hydration to learn who the user is.

That ordering is deliberate: it keeps the SSR document anonymous, which is what
lets `src/server/http/cache.ts` mark public pages as shared-cacheable. Rendering
user state into the document would make the cache unsafe and the page
uncacheable.

SSR public reads never impersonate a user. Admin loaders authorize private SSR reads per request.

New account roles are `user`, `execom`, and `admin` on `users.role`. Execom
gets the published schedule, check-in and a limited roster, not administrative
edits. Event → Team delegates check-in to a user at one event only. Only admins
can correct attendance. Historical `chair` and `content` accounts and legacy
scoped assignments remain readable until explicitly reviewed. A change to a
non-admin role retires active assignments and invalidates sessions. Committee
titles are separate from account access. See [Branch Desk operations](branch-desk.md).

## Architecture decision: Better Auth, Drizzle and Zod deferred

The recorded stack preference names Better Auth, Drizzle and Zod. All three were
evaluated against this codebase and deliberately deferred; this note exists so
the decision is not re-litigated (or silently drifted from) on the next pass.

- **Better Auth — deferred.** The custom Google OAuth + opaque-session
  implementation (`src/server/auth/google.server.ts`,
  `src/server/auth/session.server.ts`) is competent — PKCE, signed state,
  sha256-hashed tokens at rest, sliding expiry with an absolute cap — and
  Better Auth would have to reproduce those semantics, including the test
  surface, to save a few hundred lines. It would not replace the capability
  model in `src/lib/capabilities.ts` / `src/server/authz/capabilities.ts`,
  which is the actual authorization system. Revisit if a second identity
  provider is ever required.
- **Drizzle — deferred.** Adopting it means rewriting the raw SQL issued
  through `src/lib/db.server.ts` across roughly ninety server files — a
  funded project, not a cleanup. The single-writer better-sqlite3 process
  makes hand-written SQL safe here, and the migration ladder plus schema
  verification pin the shape. Revisit only with a rewrite budget.
- **Zod — may come at HTTP boundaries later.** Field validation is currently
  hand-rolled per caller. If adopted, it should land only at the HTTP/form
  boundary (the `api.*` routes and admin actions), replacing per-caller
  guards route by route; internal domain types stay as they are.

## Public rendering and SEO

Searchable content has stable HTML routes, including:

- `/events/:slug`
- `/societies/:slug`

The blog was removed on 2026-11-22; its rows remain in the database but no route,
API collection, admin screen or sitemap entry exposes them.

Event slugs are backfilled for old records, generated on create, uniquely indexed, and immutable afterwards. Production generates dynamic sitemap/robots resources. Non-production document responses are `noindex, nofollow`.

## Environment isolation

Each deployed environment has separate:

- Levelrail app and release history;
- `portal.db` and uploads volumes;
- `APP_SECRET` (the OAuth state signing key);
- OAuth redirect/application configuration;
- payment/webhook secrets;
- public domain.

The app must not fall back to a production database path. Missing or incorrect
configuration is an error, not a reason to couple staging to production.

Staging is the isolated Levelrail app `ieee-staging` with its own data directory,
domain, secrets, and disabled production integrations. It follows the promoted
`ieee-prod` image tag and must never share production state or credentials.

## Deployment ownership

The canonical production deployment is the digest-pinned image on the
`ieee-prod` Levelrail app; `docker-compose.yml` is the service topology used for
local runs and staging deploys.

Do not create a temporary Compose file, fallback container or second app with the
same service name. Docker can then route traffic to a healthy but stale container
while the canonical deployment appears correct on disk.

Source changes belong in Git/GitHub and are deployed through CI-gated CD. See `docs/deployment.md`.

## Branch deployment model

```text
main            → CI → CD → Levelrail deploys the arm64 image digest (stop-first single replica)
candidate worktree → scripts/deploy-local.sh --staging → isolated staging
```

CD reacts only to successful CI from a push to this repository's `main`, verifies the tested SHA is still the
branch head and asks Levelrail to roll the pinned digest out to `ieee-prod`.
The `deploy/production` branch records the last release that passed readiness,
origin fingerprint and public content checks.

Staging is not in CD. It follows the `:production` tag through Levelrail image
auto-update, or `./scripts/deploy-local.sh --staging` builds the checked-out
commit and deploys it to `ieee-staging` for unmerged work. `dev` is the staging
source branch, but a push there only runs CI.

## Infinia showcase and independent Altair archive

Public SSR /infinia and /infinia/:year use curated src/lib/infinia.ts and src/lib/flagships.ts data and the scoped InfiniaShowcase component, independent of the database. The hub ends with a newest-first, server-rendered Infinia/Altair timeline using FLAGSHIP_TIMELINE and canonical edition hrefs, also shared with the sitemap. Edition leaves retain their own year-specific content. Missing years return 404. Legacy /flagships, /flagships/infinia and valid Infinia edition paths issue 301 redirects to canonical showcase routes. /flagships/altair and its 2023/2022 leaves retain their existing archive.

Production sitemap lists only canonical Infinia URLs plus Altair URLs. Staging remains noindex. Local optimised media under public/media/infinia includes full-frame WebP images and a user-initiated WebM/VP9 film with an H.264 fallback with VTT descriptions. InfiniaHero and InfiniaScene render a three-film portrait introduction (Lantern Fest, RC car and flight) and one independent 2024 robot-football scene using distinct footage on the hub/2024 leaf. Each scene has a server-rendered corresponding poster, heading, description and native skip link. The existing framer-motion dependency links frame transforms/progress to scroll; CSS adds short sticky spans only on desktop viewports at least 850px tall after motion enhancement is allowed. The hero renders three curved-seam panels with rainbow typography and a rounded CTA. On enhanced tall desktops its side panels open outward and the centre panel widens via object-fit reframing. Each separate chapter keeps full-stage footage and a modest inset reveal. Mobile hero panels retain all three stills but mount only the RC video; desktop mounts its two companion videos, controlled by the same active/visible/pause lifecycle. Reduced motion also disables spectrum and hover animation; forced colours restore system text and borders. Workshops use two-column photo-led layouts; programme days use three image-led columns. No media derivatives or new runtime dependencies were introduced. The route-scoped hero preloads a self-hosted Latin Bricolage Grotesque WOFF2 (display optical size 96, weight 600–800) with font-display:swap. Only hero titles use it; the hub renders lowercase through CSS while preserving its semantic heading. The included OFL licence and source README document provenance. The portrait sources are exclusive to the hero and are not repeated as follow-up chapters. A passive, requestAnimationFrame-throttled viewport-centre check grants at most one stage playback. Sources mount lazily after entering a stage. Visibility, connection and reduced-motion changes suspend playback; manual pause persists; failed media retains the still. Videos play normally; no scroll seeking or input interception is used. The hero flight panel's time-update handler loops only the clear opening three seconds of the existing native 1080p SDR source. Robot football adds a metadata-free 1920×1080 WebM/H.264 derivative of the genuine 4K HLG original, tone-mapped to BT.709. The three other source videos are native 1080×1920 SDR derivatives. The actual shared Footer remains outside the Infinia wrapper. The full narrative highlights player remains user-initiated; the 2025 leaf uses exclusively its own photographs and no 2024 scenes.

No API, schema/data mutation, registration, financial, notification or email pathway is introduced. Shared navigation alone gains INFINIA rainbow text; experience styling is scoped. Source provenance and privacy exclusions are recorded in git history at `ebf9513f:docs/archive/infinia-showcase-20261004.md` (the archive was removed from the tree; see `docs/archive/README.md`).

Component sequencing and the performance/accessibility acceptance are archived in git history at `ebf9513f:docs/archive/infinia-playful-20261005.md`; the cinema, immersive and blue-canvas plans are historical.
## Public frontend performance (November 2026)

The staging audit measured the homepage at ~4.1 MB on a phone, 3.4 MB of it images, with two Execom portraits alone at ~1.68 MB, and a cold 1.6 Mbps / 4x-CPU LCP of 4.26 s on the H1 while TTFB was 0.26 s: the wordmark shipped as `opacity: 0` and waited for hydration.

- The homepage identity is server-rendered and opaque. `Hero` ships the `<h1>`/`<h2>` with no reveal hook; only the tagline and its three words rise into place through the CSS `hero-reveal` transform (opaque to opaque; `prefers-reduced-motion` shows the final state). `.hero-stage` paints its own background so the wordmark does not wait on the client-only star canvas.
- All homepage sections stay in the server document in document order. Images defer through native `loading="lazy"` / `decoding="async"` — no section, card or marquee copy is withheld from SSR or from no-JS visitors.
- Uploaded portraits and banners use the existing `?w=` variants through `buildSrcSet` with explicit `sizes` (home Execom carousel, `/full-execom`, society member cards, society banner, home lead artwork).
- The seven curated gallery photographs carry two checked-in derivatives each (`public/Events/<name>-320w.webp`, `-480w.webp`; 4:3 for their 166px/260px cards, 14 files, ~200 KB), generated and verified by `scripts/generate-gallery-derivatives.mjs` (`--check` validates presence, WebP signature and dimensions without requiring byte-identical encoders). Originals remain the `src`. No other static media has checked-in derivatives.

No server route, loader contract, collection policy, schema or deployment path changed.

## Festival boundary

The [INFINIA staging controls](infinia-staging.md) extend events, registrations and event sessions with edition scheduling, inventory and publishing. Shared pages use neutral discovery markup. Personal actions load through the no-store session endpoint; the uncached festival loader only projects released text. Sales checks run in the reservation transaction. No scheduled job is needed to switch editorial modes.
