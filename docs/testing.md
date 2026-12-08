# Browser test contract

Two Playwright lanes and one release gate. All of them are hermetic: a fresh
SQLite database from `sqlite/schema.sql`, a loopback fake Google/PayGate
provider, no `.env`, no `/tmp` fixture files, and no reuse of a server that is
already listening. A run that cannot build its fixtures fails; it does not skip.

```bash
node tests/ci/browser-lane.mjs --lane=contract   # required, every PR (~2 min)
node tests/ci/browser-lane.mjs --lane=extended   # scheduled / pre-production
node tests/ci/browser-lane.mjs --lane=all        # local, everything (~3 min)
node tests/ci/release-gate.mjs                   # compiled HTTP + browser gate
```

`node tests/e2e/prepare.mjs` creates `tests/e2e/tmp/run-current/browser.sqlite`
and `fixtures.json`; `playwright.config.ts` starts the compiled app against that
directory with `reuseExistingServer: false`. It refuses a remote
`PLAYWRIGHT_BASE_URL` unless `E2E_ALLOW_REMOTE=1`. One worker on purpose: the
specs mutate and the app owns one SQLite file; a second worker would be a race,
not a speed-up.

## Fixtures and skips

Every precondition is a named row in `tests/ci/seed-browser.mjs` and appears in
`fixtures.json`. A spec reads the manifest through `tests/e2e/support/fixtures.ts`.

- **Required fixture missing → the test fails.** `requireFixture()` names the
  missing row and points at the seed.
- **Skip is reserved for the documented expected-failure set below.** There are
  no environment-dependent skips: `E2E_SQLITE_PATH`, `E2E_*_FIXTURE` and
  `/tmp/*.json` are no longer inputs. `E2E_KEEP=1` only keeps the run directory
  for debugging.

## Specification classes

| Class | Specs |
|---|---|
| Mandatory release gate | `release-gate-browser`, `release-gate-first-paint`, `release-gate-http`, `release-gate-workflows` (unchanged, run by `playwright.release-gate.config.ts`) |
| Extended deterministic regression | `admin-gate`, `admin-pages`, `admin-writes`, `collection-policy`, `registration-body`, `upload-validation`, `workspace-scope`, `attendance-v2`, `attendance-qualification`, `certificate-registry`, `certificate-verification`, `coupon-redemption`, `event-audience`, `event-detail-programme`, `event-setup-flow`, `member-pricing`, `my-events`, `payment-page`, `societies-directory`, `society-detail-profile`, `ticket-lifecycle`, `verification-event-polish`, `workspace-personas`, `auth-session`, `seo`, `smoke` |
| Browser-specific acceptance | `certificate-editor-real-interactions`, `certificate-template-studio`, `event-closeout` — every test in these files is `test.fixme` while the app defect named in the file is open |
| Performance / motion | `flagship-stories`, `home-first-paint`, `home-narrative`, `public-audit-polish`, `public-reduced-motion` |
| Optional env-dependent | none. The four `/tmp` fixture specs were moved onto the manifest; no spec needs an environment variable to decide whether it can run |
| Obsolete | none left. The stale assertions in `seo` (HSTS), `verification-event-polish` (`event-facts`/`event-artwork`) and `public-reduced-motion` (`data-home-execom-static`) were corrected against the current UI instead of deleted |
| Redundant | the viewport loops in `public-discovery`, `society-discovery-polish`, `support-navigation-polish` and `public-audit-polish` overlap, and `smoke`'s three "page loads" cases duplicate `release-gate-browser`. They are kept as cheap smoke coverage and are not in the required lane's critical set |

Lanes: `contract` is the extended regression set minus motion/visual specs;
`extended` is motion, visual storytelling, viewport sweeps and the
expected-failure acceptance specs. Mandatory release gate stays in its own job.

## Expected failures (app defects, not environment)

These are `test.fixme(..., reason)` so they stay visible and runnable when the
app is fixed. They are not counted as passed and not silently skipped.

1. **Event closeout payload absent** — `admin.events.$id.tsx` renders the
   Closeout tab only when the operations API returns `operations.closeout`, but
   `getEventOperations` (`src/server/admin/operations.ts`) never returns it. The
   client types and `event-closeout-panel.tsx` still describe it.
   `event-closeout.e2e.ts`.
2. **Certificate template artwork save** — `updateCertificateTemplate` posts
   multipart (`layout` + `renderBase`) while
   `src/routes/api.certificate-templates.$id.ts` reads JSON only, and
   `updateTemplate` has no artwork path. The Save always answers
   `400 INVALID_BODY`. `certificate-template-studio.e2e.ts` and
   `certificate-editor-real-interactions.e2e.ts`.

## Defects found and fixed while making the suite honest

Each was reproduced by a seeded test before the fix.

- Event creation from the admin UI sent no `slug`; the API required one, so
  every "New event" save failed `MISSING_FIELD slug`. The slug is now derived
  once at create time (`src/server/admin/catalog.ts`).
- Deleting a draft event failed `409 IN_USE`: the delete audit row referenced
  the deleted event through a foreign key. Delete audit rows no longer set
  `event_id`/`registration_id` (`src/server/records/audit.ts`).
- `branchCapabilities` included event-scoped assignments, so event finance
  could see and open the branch payment desk. It now includes only legacy-role
  and branch-scoped capabilities (`src/server/workspace/service.ts`).
- The certificate registry filtered on the literal `"all"` and omitted
  `verificationUrl`, so it showed no rows and no Verify link
  (`src/server/certificates/registry.ts`).
- The certificate delivery API returned `recipients` while the client reads
  `certificates`, crashing the panel with `Cannot read properties of undefined
  (reading 'filter')` (`src/server/certificates/delivery.ts`).
- The attendance qualification banner read `qualification.version` that the
  API never returned, and the "Add attendance session" dialog defaulted its end
  time to the start, which the server rejects (`src/server/attendance/service.ts`,
  `src/features/admin/events/attendance-session-panel.tsx`).
- Ticket requirements were passed to a normalizer that only accepts arrays, so
  every ticket said "No special items" even with stored requirements
  (`src/lib/event-requirements.ts`).

## Adding a test

1. Add the row it needs to `tests/ci/seed-browser.mjs` and expose it in
   `fixtures.json`; extend `tests/ci/assert-seeded.mjs` if it is a new marker.
2. Read it with `requireFixture()`; never open the database from a spec and
   never read a file outside the run directory.
3. Sign in with `signInAs(context, email)`; the helper installs the app's own
   `__Host-ieee_session` encoding.
4. Put the file in the lane it belongs to in `tests/ci/browser-lane.mjs`, and
   add it to the class table above.
