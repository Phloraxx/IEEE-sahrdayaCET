# Security Architecture

## Trust boundary

The app server is the security boundary. It serves the public site, `/api/*` and
the admin UI from one process, and that process owns the only SQLite connection.
There is no second API service to hide behind, so every route must be safe when
called directly with curl, without the React UI.

The database is not a private implementation detail either: `sqlite/schema.sql`
holds the constraints that keep invariants true when a request bypasses the
service that normally owns a transition.

## Enforcement layers

Security is layered so that a mistake in one place does not become an exploit:

### 1. Session and capability checks

`src/server/auth/session.server.ts` resolves the opaque session cookie to a
user. `src/server/authz/capabilities.ts` maps the account role plus the user's
active workspace assignments to capabilities, and
`src/server/workspace/service.ts` supplies society/event scope. Routes call
`requireApiUser` or `getSessionUser` themselves; there is no ambient "logged in
for the whole app" assumption.

Workspace assignment authority is decided against a target that is derived from
the database, never from the request: `resolveAssignmentTarget` reads the
society row or the event row and takes `events.society_id` as the event's
society. The client's `societyId` is read only for a `society` scope grant, and
`branch`/`society` grants reject a stray scope id instead of silently dropping
it. The grant policy that follows is: an actor may delegate a role only in the
scope their own authority covers, so a branch assignment covers every target, a
society assignment covers that society's events, and assignments held in one
society never compose into authority over another society's event. A
non-admin may not create an assignment for themselves; administrators are
exempt because they already hold every capability. Revocation derives its
target from the stored row and does not use the self-grant rule, so a manager
can still resign. The decision is made inside the write transaction, after
re-reading the actor's assignments, so a revocation that commits first cannot
authorize the grant.

The check-in staff assignment grants the desk only. Grant a separate registration assignment for roster access. A society or event assignment never grants the branch ledger. Apply finance checks before filtering and counting rows as well as when projecting results. Each ticket resend rechecks the operator and registration inside the transaction and records an audit entry. A queued email is not evidence of delivery.

### 2. Typed public readers & admin catalog (no generic records surface)

The retired generic records endpoint and its former policy modules are gone. The rules they enforced now live at the two remaining
read/write surfaces:

- public and page reads go through typed loaders in `src/server/public/*.server.ts`,
  which query SQLite directly and carry the publication predicates and field
  projections (an anonymous caller cannot read drafts or internal
  approval/finance fields);
- admin catalog writes (`societies`, `execom`, `events`) go through the workspace
  route actions into `src/server/admin/catalog.ts`, whose per-collection policy in
  `src/server/admin/catalog-policy.ts` keeps the field allow-lists, the
  `publicRead` predicate (`events` are public only when published/completed),
  `publicOmit`/`publicFields` projections, and `scopedRead` predicates built from
  the caller's own assignments — never from the request. Every field is validated
  against the live schema; there is no SQL text from the client;
- uploads enforce strict directory containment plus symlink checks (`src/server/uploads/paths.ts`) and streamed byte limits (`src/server/http/api.ts`).

There is no endpoint that enumerates a table generically, so a missing field
allow-list cannot become a read/write bypass.

### 3. Command routes

Operations that reserve capacity, consume a coupon, create a ticket, change
payment state, or touch several linked rows are dedicated commands, not CRUD.
They run inside `withTransaction` and re-check their invariants inside it.

### 4. Schema constraints

`sqlite/schema.sql` is the last line: foreign keys, CHECK constraints, unique
indexes and triggers must keep counters, ticket/payment state and ownership
coherent even if a future route forgets a check. `tests/integration-db.mjs`
exercises the constraints against a fresh database.

## Audit trail

Every privileged mutation appends one `admin_audit_log` row in the same
transaction as the change:

- command routes call `audit()` (`src/server/audit.ts`);
- generic collection creates, edits and deletes, and image uploads, call
  `auditCollectionWrite()` (`src/server/admin/audit-collection.ts`), recording `<entity>.<kind>`, the entity
  id, event/registration links, and only the changed columns.

The table is readable only with `reports.view`, scoped by the caller's
assignments. `google_sub` is redacted. A delete is audited before the row
disappears because `event_id`/`registration_id` are foreign keys with
`ON DELETE SET NULL`; the delete row keeps `entity_id` and its before-image.

## Authentication

Browser authentication is a Google OAuth flow started at `/auth/google`. The
server performs the code exchange, signs the OAuth state with `APP_SECRET`, and
sets an opaque session token in a `__Host-` cookie (`Secure`, `HttpOnly`,
`SameSite=Lax`, `Path=/`).

The database stores only `sha256(token)`, so a database leak does not hand out
live sessions. Logout deletes the row. The browser never receives a readable
credential, and no session token is rendered into the SSR document.

User role changes cannot be performed through generic user updates. Admins use
the `role` intent on `/admin/people`, which is capability-checked and audited.

Staging and production use separate OAuth redirect/origin configuration. A
working staging login is not proof that production OAuth is configured.

## Private fields

- Execom records are readable for the directory, but `email` and `phone` are
  omitted from public responses (`publicOmit`, with the staff capability as the
  bypass).
- Events omit the approval trail, finance sign-off, attendance snapshot and
  legacy coupon column from public responses.
- Ticket lookup returns only the minimum ticket/event state. Raw registration
  and payment-ledger collections are not browser-readable; workspace callers use
  the capability-filtered registration and payment projections.
- `GET /files/...` serves only records that are publicly visible: an
  unpublished/deleted event or hidden society is 404 at the origin. There is no
  separate staff variant of this route. Responses use a short revalidated cache
  (`max-age=300`, `s-maxage=3600`), so unpublishing takes effect within that
  window instead of a year; already-downloaded copies cannot be revoked.
- A stored upload is opened with `O_NOFOLLOW` and `fstat`ed on the same
  descriptor, so a symlink planted after the path check is not followed. The
  uploads root may itself be a symlink (a host mount); nothing below it may.

## Event registration, payment, and check-in integrity

Registration is a transactional command. Capacity, coupon usage, registration
state, ticket/payment state, and counters must remain coherent if a request
fails midway or is retried.

Security-sensitive invariants include:

- closed, full, ended or out-of-window events cannot reserve seats;
- cancelled registrations do not occupy capacity or get resurrected by a
  payment callback;
- paid registrations that are cancelled are surfaced for finance review instead
  of silently becoming a free seat;
- payment confirmation rejects missing or invalid webhook signatures when the
  integration is enabled;
- a payment whose webhook was lost can be confirmed by a bounded, validated
  provider status read on the reconciliation pass or the attendee refresh, so a
  confirmed payment never depends on webhook delivery alone;
- provider status reads are opt-in per environment (`PAYGATE_STATUS_READ`).
  Verify the configured key against the merchant GET route with a generated
  payment identifier before activation. Use synthetic fixtures to exercise
  successful payment states;
- a reservation that holds a provider payment session is never released on
  local clock alone: only an affirmative provider answer may end it. An outage,
  a timeout, a rate limit, a 401/403 and **a 404** all keep the reservation,
  because each can mean the path, the key scope or the provider's retention is
  wrong rather than that the payment is gone;
- manual confirmation is admin-only, rejects cancelled/non-pending
  registrations, and records the confirming admin and timestamp;
- generic registration PATCH requests cannot rewrite payment, amount, provider
  or ticket fields;
- coupon expiry and max-use rules are enforced server-side;
- ticket/check-in validation rejects invalid state and duplicate check-ins
  (the second scan is a 409, not a second attendance row).

IEEE discounts require an unexpired verification on the attendee’s account.
A branch administrator records the membership evidence and expiry in Users.
Attendee profile claims are retained separately for registration forms.
Revocation of membership verification affects new quotes and registrations.
Existing payments continue to use the booked amount.

Membership identifiers, expiry and the operator's evidence note are stored in
the audit row's `before`/`after` JSON, which the record projection never
returns; the projected `note` is a fixed sentence. The `actor` expansion on
audit rows returns id and name only, so a scoped organizer reading their own
audit slice does not receive colleagues' email addresses.

Google sign-in uses the stored subject once an account is linked. A new
subject cannot acquire a linked account through its email address. Establish
a pre-seeded administrator’s Google identity under the regular user role
before an existing administrator grants the privileged role or active staff assignment. The application
retains existing roles and assignments when checking sign-in eligibility.

Pricing preview and booking share a coupon attempt limit per account and
event. Both return the same public response for invalid and exhausted codes.
Assignment start and end bounds are checked before a grant is written.

Public verification still reports revoked certificates. Every rendered
download checks credential status before reading the render cache. The public
token permits download while the credential is active, and the internal
render capability protects the raw rendering endpoints.

## Bearer capability URLs: ticket QR and certificate links (S-03)

`registrations.ticket_id`, the `/ticket-qr/:ticketId` image and a certificate's
`verification_token` are bearer capabilities: whoever holds the value can view
the ticket / render the certificate, and none of them expire. This is a
deliberate, recorded acceptance for the printed case — a ticket printed days
before an event, or a certificate printed for a wall, must keep working at the
door / for a verifier with no account and no network round-trip to a rotation
service. The cost is the standard one: a photographed or forwarded QR is as
good as the original until check-in, and check-in's duplicate rejection means
the first presenter wins (the scan desk already surfaces duplicates as a
distinct result rather than a second attendance row).

Expiry/rotation was designed here but deferred (see below) because every
variant that *revokes* a printed artifact breaks a legitimate holder who did
nothing wrong. What is implementable without breaking printed tickets, in
order, when this is picked up:

1. **Holder-initiated ticket rotation (no migration).** From My Events, the
   authenticated owner regenerates `ticket_id` (same generator as issuance) in
   one transaction with an `admin_audit_log` row. The old id stops resolving
   immediately — that is the point — and the holder is warned at rotation
   time that printed copies of the old QR will no longer scan. Tickets never
   rotated are unaffected, so this is backward compatible by construction.
2. **Day-bound signed QR payloads for the desk (no migration).** New QRs encode
   `ticketId + day + HMAC(secret, ticketId|day)` instead of the raw id. The
   scan desk accepts a valid signed payload for today (±1 day for clock skew
   on desk devices) *and* continues to accept raw legacy ids forever, so
   already-printed tickets keep working while photographed new QRs die at
   midnight. Needs desk-device clock/scanner testing before rollout; that is
   the reason it is not in this pass.
3. **Certificate token rotation (migration).** `verification_token` rotation
   on re-issue, following the schema contract (`sqlite/schema.sql` + forward
   step in `src/lib/db-migrate.server.ts` + `SCHEMA_VERSION` bump): legacy
   tokens stay valid (backfill nothing), a rotated credential's old render
   links 404, and verify-by-credential-id — the printed, public existence
   check — is deliberately never expired, because expiry there would break
   every printed certificate's QR.
4. **Duplicate-scan alerting (no migration).** Record duplicate check-in
   attempts for the same ticket in the audit log so a raced/shared QR is
   visible to organisers after the event.

Deferred in this pass: items 1–4 are each small, but they touch the check-in
desk workflow (scanners, day boundaries, holder UX in My Events) and must be
accepted with a real event-day rehearsal, not landed alongside unrelated
mail/rate-limit/audit changes. Until then the posture is: bearer tickets are
transferable by design, check-in rejects duplicates, and rotation is the
recorded next step — not an oversight.

Never trust a disabled button as the enforcement layer.

## Browser response hardening

React Router document responses set the browser policy directly so it is not
lost when the reverse proxy changes:

- CSP with a per-response nonce and no `unsafe-inline` in `script-src`;
  `style-src` still allows inline because the UI uses runtime style attributes;
- HSTS in production, frame denial (`frame-ancestors 'none'` and
  `X-Frame-Options: DENY`), `X-Content-Type-Options: nosniff`, a strict-origin
  referrer policy and a restrictive Permissions-Policy;
- upload routes apply an Origin/Sec-Fetch-Site guard: a cross-site origin is
  403 before the file is read.

## Secret handling

Integration secrets live in the Levelrail app environment for the environment
that uses them. They are server-only and must never reach the browser bundle.

- Payment webhook signatures are verified over the raw body before parsing.
- Mail delivery is centrally guarded and fails closed when `MAIL_DELIVERY_MODE`
  is unset or invalid. `live` is rejected outside production; staging uses
  `disabled`, `allowlist` or `redirect`, and redirected mail is labelled.
- The certificate renderer is rate-limited and capability-scoped.
- CD holds no long-lived deploy secret: it exchanges the job OIDC identity for a
  short-lived Levelrail deploy token (CI trust on `ieee-prod`), and the control
  plane URL is a repository variable. Staging uses a separate dev-only OIDC trust
  and deploys the CI-verified image digest.
- The deploy endpoint (`deploy.drbijoy.in`) is a Cloudflare Tunnel hostname whose
  WAF rule allows only the CI deployment paths/methods for production and staging; the control plane stays bound
  to `127.0.0.1:8080`. Cloudflare Access is not used because the action cannot
  send its service-token headers. The tunnel's ingress list is remote-managed in
  Cloudflare; the local `cloudflared` config is not authoritative.

Do not echo webhook values or store them in repository files.

## Deployment isolation

Staging and production never share database files, uploads, encryption keys,
OAuth applications, payment secrets or domains. Staging is marked
`noindex, nofollow` at the web response layer.

`/api` is served by the app server. PocketBase was retired on 2026-11-23: its
containers are stopped, its volumes are archived unused, and it must not be
restarted or mapped to the public host (including its `/_/` path).

The canonical runtime is the digest-pinned image on the Levelrail app. Do not
shadow a service with a manually created container or temporary Compose file
using the same service identity: that can serve stale or unreviewed code while
appearing healthy.

## Release security gate

Before production, complete the security-relevant items in
`docs/release-checklist.md`:

- exact release-candidate CI success;
- seeded CI lanes green (`release-gate` + `browser-extended`: HTTP/API,
  admin routes, UI and axe against a synthetic database, including the
  audit-row checks), and staging `/healthz` all-ok on the release digest;
- production OAuth/integration configuration review;
- a fresh database + uploads backup with `scripts/ieee-backup-export.sh`, and a
  confirmed restore;
- post-deploy login and safe authenticated verification.

## Festival access

[INFINIA controls](infinia-staging.md) require branch-wide event publication capability and the admin role on reads and writes. Draft saves compare session owner and version; attendee access is session scoped. Only explicitly released text is public. Workshop assignment does not grant entry.
