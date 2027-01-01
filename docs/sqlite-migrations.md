# SQLite schema migrations

How the application database is brought to the schema the running build expects,
what it refuses to touch, and what an operator does when it refuses.

`sqlite/schema.sql` is still the only schema source of truth. This page covers
the layer around it: `src/lib/db-migrate.server.ts`, reached through
`src/lib/db.server.ts`.

## Production storage is never invented

`new Database(path)` creates the file *and* its parent directory. That makes a
missing bind mount look like a working empty portal, so with
`DEPLOY_ENV=production` the app refuses to open storage it did not find populated:

| `SQLITE_PATH` | Result |
| --- | --- |
| `:memory:` | refuse `DB_STORAGE_INVALID` (`in_memory`) |
| Nothing at the path | refuse `DB_STORAGE_INVALID` (`missing`); no directory is created |
| A zero-byte file | refuse `DB_STORAGE_INVALID` (`empty`) |
| A file that is not a SQLite database, or has no tables | refuse `DB_STORAGE_INVALID` (`unrecognised`) |
| A SQLite file this build does not recognise | refuse `DB_SHAPE_INVALID` / `DB_UNRECOGNISED` |
| A populated pre-v4 database (v1, v2 or v3) | refuse `DB_TOO_OLD`; restore a backup taken from a supported build (schema v4 or later) with `scripts/restore-backup.ts` |

The guard runs before any connection pragma, so a wrong file keeps its
`journal_mode`, its `synchronous` level and its bytes. The probe connection is
always closed. The file is then opened with `fileMustExist`, so a path that
changes between the check and the open is an error, not a new empty database.

Staging, local development and tests are unchanged: they create the directory and
the file, which is what the staging reset and the synthetic suites rely on.

### Provisioning a new database is a separate action

An empty production database is only ever created deliberately:

```bash
# Dry run: says what it would do.
SQLITE_PATH=/srv/ieee/data/portal.db npx tsx scripts/init-database.ts

# Create it.
SQLITE_PATH=/srv/ieee/data/portal.db npx tsx scripts/init-database.ts --apply
```

The script requires the parent directory to exist (a missing directory is a
missing mount), refuses anything already at the path that is not an empty file, and refuses `:memory:`. It creates an **empty** database. If the path should hold data, use `scripts/restore-backup.ts`.

## What happens at boot

The first database call opens the file and, before any statement from a
repository can run, `migrateSchema()` classifies it from `PRAGMA user_version`
and `sqlite_master` alone — no writes until the plan is decided:

| File | Plan |
| --- | --- |
| No tables (or only unrelated ones) | **create**: apply `schema.sql`, stamp the version |
| `user_version = 1`, `2` or `3` (any shape) | refuse `DB_TOO_OLD`: restore a backup from a supported build |
| `user_version = 4`, exactly the v4 shape | **upgrade**: `v4 → v5 → v6 → v7 → v8 → v9` in one transaction |
| `user_version = 4`, not the v4 shape | refuse `DB_SHAPE_INVALID` |
| `user_version = 5`, exactly the v5 shape | **upgrade**: `v5 → v6 → v7 → v8 → v9` (adds `rate_buckets`) in one transaction |
| `user_version = 5`, shape mismatch (incl. blog tables retained) | refuse `DB_SHAPE_INVALID` |
| `user_version = 6`, shipped v6 shape | **upgrade**: `v6 → v7 → v8 → v9` in one transaction |
| `user_version = 7`, shipped v7 shape | **upgrade**: `v7 → v8 → v9` in one transaction |
| `user_version = 8`, shipped v8 shape | **upgrade**: `v8 → v9` adds empty festival referral and interest tables |
| `user_version = 9`, current v9 shape | **none**: already current |
| `user_version = 0`, already a v4 shape | **review**: upgrade, then stamp |
| `user_version = 0`, already the v5 shape | **review**: `v5 → v6 → v7 → v8 → v9`, then stamp |
| `user_version = 0`, already the v6 shape | **review**: `v6 → v7 → v8 → v9`, then stamp |
| `user_version = 0`, already the v7 shape | **review**: `v7 → v8 → v9`, then stamp |
| `user_version = 0`, already the v8 shape | **review**: `v8 → v9`, then stamp |
| `user_version = 0`, already the v9 shape | **review**: stamp only (rows untouched) |
| `user_version = 0`, this app's tables but no named shape | refuse `DB_UNRECOGNISED` |
| `user_version > 9` | refuse `DB_NEWER_THAN_BUILD` |
| Any other file with tables of its own | refuse `DB_UNRECOGNISED` |

Each step runs as `BEGIN IMMEDIATE … COMMIT` with `PRAGMA foreign_keys = OFF`
around it, `PRAGMA foreign_key_check` before the commit, and a row count compared
before any table is dropped. A failure rolls back and leaves `user_version`
exactly where it was, so the next boot reaches the same conclusion.

Every refusal is a `SchemaMigrationError` with a `code`. The process must not
serve requests against a database it cannot prove it understands, so a refusal is
a startup failure.

The `v1 → v2`, `v2 → v3` and `v3 → v4` forward steps were removed once every
live database (production and staging) was confirmed at schema v4 or later.
A pre-v4 database — marked `user_version` 1–3, or unmarked with a pre-v4
shape — is refused with no write (`DB_TOO_OLD` when marked,
`DB_UNRECOGNISED` when not), and the refusal names the restore path:
restore a backup taken from a supported build (schema v4 or later) with
`scripts/restore-backup.ts`. What those steps built is now simply what the
current schema carries. Version 4 made the financial and registration
invariants the database's:

- `payments.refunded_paise <= collected_paise`;
- `discount_paise = max(0, base_fee_paise - final_fee_paise)` on both
  `payments` and `registrations` (an admin override above list price is legal);
- paise columns must be integers, not REAL;
- `registration_status` and `payment_status` are `NOT NULL`;
- `registrations_active_uq` counts `pending`/`confirmed` as active;
- two triggers reject a set of `processed` refunds that would exceed
  `collected_paise`.

Version 3 added event cancellation notices with an event target on the
outbox, and a waitlist index that counts waiting and offered rows as active.
Version 2 added volunteers as certificate owners. All three versions'
objects are part of the current baseline; only their upgrade steps are gone.

Version 5 removes the retired blog tables (`blogs`, `blog_authors` — the
public blog was removed by product decision in 2026-11) and twelve columns
production evidence showed as all-NULL or never referenced by application code
(the events approval-note pair, the legacy `events.coupons` JSON column,
`execom.assignment_id`, `payments.hold_expires_at`, three `payment_attempts`
provider-error columns, two `payment_webhook_events` timestamp columns,
`organization_assignments.source_execom`, `community_profiles.verified_by`).
Populated legacy columns that are merely unread are kept. The step was proven
before deployment by migrating a copy of the current production backup: counts
and money sums identical, `integrity_check` ok, 0 foreign-key violations.

An older image refuses a version-4 database. If rollout fails after the
migration commits, use an image that supports version 4. Recovering with an
older image requires restoring a tested pre-migration backup and reconciling any
subsequent production writes before reopening service.


## Adding a schema version

1. Add the object to `sqlite/schema.sql`. Purely additive changes (a new table, a
   new index, a new nullable column on a **new** table) need nothing else: the
   file is `CREATE IF NOT EXISTS`, so a current database is left alone.
2. A change to an existing table — a type, a nullability, a CHECK — needs a
   forward step in `src/lib/db-migrate.server.ts`: a rebuild written once,
   copying every row and comparing counts, run inside `inStep()`. Take the
   new table definition from `sqlite/schema.sql`, so there is only one
   definition of it.
3. Bump `SCHEMA_VERSION` there, raise `MIN_SUPPORTED_VERSION` only when every
   live database is confirmed at the new floor, and add the new version's
   classification markers to `LEGACY_SHAPE_MARKERS` (the *next* version's
   markers are only needed once that shape becomes historical; the current
   shape is verified from `schema.sql` and needs no list). When a version
   drops below the floor, delete its step and its recognition path together
   and leave a refusal that names the restore path. Add a pre-flight if the
   new constraint could reject an existing row, so the refusal names the
   row instead of failing mid-copy.
4. Extend `tests/fixtures/schema-shapes.mjs` and run
   `bun run test:integration`. `tests/integration-migrate-schema.mjs` proves the
   round trip, row-for-row money preservation and the refusal cases on synthetic
   data; CI runs it only if it is wired into `test:integration` (see the note at
   the end of this page).

### What verifies a current database

Boot does not trust `user_version` alone. `verifyBaseline()` diffs the live
database against a reference built by executing `sqlite/schema.sql` into a
private `:memory:` database (`src/lib/schema-manifest.server.ts`) and compares:

- every table, column (type, nullability, primary key, default), foreign key and
  normalised `CHECK (…)` expression;
- every index and trigger definition, including a partial index's `WHERE`
  clause, because that predicate *is* a capacity or money invariant.

Anything canonical that is missing or different is fatal `DB_SHAPE_INVALID`.
Extra objects and columns are tolerated (reported, not refused): a rollback image
against a newer database must not brick boot. Do not add a hand-maintained list of
"required columns" for the current version — the schema file is the list. The
`LEGACY_SHAPE_MARKERS` list only *classifies* whether a file is the shipped
v4 shape, so the remaining forward step can run.

## What the migration does not do

- It never deletes, truncates or recreates a database. A database it does not
  understand is named in the error and left alone.
- It does not rebuild a database from an archive. A fresh database comes from
  `sqlite/schema.sql`; this layer only moves
  a database that already exists from one version to the next.

## Operator procedures

**Inspect a database without changing it.** `inspectDatabaseFile(path)` opens the
file read-only and returns the plan a boot would follow. It is safe on a backup:

```bash
SQLITE_PATH=/path/to/portal.db bun -e '
  const m = await import("./src/lib/db-migrate.server.ts");
  console.log(JSON.stringify(m.inspectDatabaseFile(process.env.SQLITE_PATH), null, 2));
'
```

**A refused boot.** The log line says which code. Do not edit the file by hand:

| Code | What to do |
| --- | --- |
| `DB_NEWER_THAN_BUILD` | A newer build wrote this file. Deploy that build, or restore a backup taken before it. |
| `DB_TOO_OLD` | A pre-v4 file (the v1–v3 upgrade steps were removed). Restore a backup taken from a supported build (schema v4 or later) with `scripts/restore-backup.ts`. |
| `DB_SHAPE_INVALID` | The version marker and the tables disagree. Restore a backup. |
| `DB_UNRECOGNISED` | Not a shape any release produces. Restore a backup. |
| `MIGRATION_FAILED` / `MIGRATION_VERIFY_FAILED` | The step rolled back; the file is unchanged. Report the error with the log line. |
| `SCHEMA_FILE_MISSING` | The working directory has no `sqlite/schema.sql`. Fix the deployment, not the database. |
| `DB_STORAGE_INVALID` | Production storage is missing, empty, in memory, or not a database. Check `SQLITE_DATA_DIR` points at `portal.db`, restore a backup, or — only for a genuinely new environment — run `scripts/init-database.ts`. |

**Before a release that bumps the version.** Take a backup with
`scripts/ieee-backup-export.sh`, restore it into a scratch directory with
`scripts/restore-backup.ts`, and run the inspection command against the restored
copy. Never point staging at the production `portal.db`. In CD, a
`SCHEMA_VERSION` change also runs `scripts/migration-rehearsal.sh` before the
production pin moves: it boots the candidate image against a scratch DB
stamped with the pinned production version (`--from-version`, which CD
passes) and verifies `user_version`, integrity and row counts; a rehearsal
whose scratch DB is already current fails closed instead of passing vacuously.

**PR migration rehearsal.** For a version increase CI boots the candidate with
DDL and version from the target branch. If migration-sensitive code changes
without a version change, `scripts/ci-rehearsal-source.sh` instead selects the
immediate predecessor from the target branch’s first-parent history. Both DDL
and version come from the same commit. Missing history, a downgrade or a change
to `sqlite/schema.sql` without a bump blocks the review. The real container
boot, forward-only check and integrity verification remain mandatory.

**Staging and synthetic CI.** A fresh file takes the *create* path. The staging
reset deletes its database, so it is a fresh file too. Nothing here requires
special handling on either. `DEPLOY_ENV` unset also counts as non-production, so a
laptop or a unit test is never held to the production storage rule.

**A database the cutover wrote but never stamped.** `user_version = 0` on a
database that already holds the current tables is recognised from the tables and
stamped in one transaction; the rows are copied nowhere and nothing is recreated.
An unmarked file that is outside the recognized v4 and current shapes is refused instead,
because no supported version can be named for it — pre-v4 shapes are refused,
not upgraded.

## Tests

- `tests/integration-migrate-schema.mjs` — every plan above, on synthetic
  fixtures; the v4 → v5 upgrade's row preservation (including the sha256
  money fingerprint and the sums before/after); the pre-v4 refusals (marked
  and unmarked, with no write); the other refusal cases; rollback of a
  failing v4 → v5 step; the read-only pre-flight; and the connection-queue cases.
- `tests/integration-remediation.mjs` — the boot verifier refuses a missing
  table (inside and outside the old marker subset), column, index, index
  predicate, trigger and refund trigger, a dropped money CHECK, weakened
  nullability and a weakened foreign key; an equivalent definition still boots,
  and an extra object is tolerated.
- `tests/integration-storage-guard.mjs` — production refuses a missing path, an
  empty file, `:memory:` and a non-database without creating or changing
  anything; a populated unmarked database is stamped, not emptied; staging
  still creates; provisioning refuses to run over data.
- `tests/integration-db.mjs` — builds a v4 fixture and exercises the boot path,
  every repository, and the database's rejection of invalid money and
  NULL/duplicate registration state.
- `tests/fixtures/schema-shapes.mjs` — the shipped v1 (and v2-seeded)
  shapes, so the pre-v4 refusals have a starting point that is not the
  current file.
- `tests/unit/lib/schema-manifest.test.ts` — normalisation, nested CHECK
  extraction, the canonical diff and the tolerated extra object.

`bun run test:integration` runs all four: `integration-db.mjs`,
`integration-migrate.mjs`, `integration-migrate-schema.mjs` and
`integration-storage-guard.mjs`. The CI `integration` job runs the same script,
so a suite added here is covered without a second workflow edit.

## Branch Desk: v6 → v7

This step widens the `users.role` and `notification_outbox.kind` checks and adds
`announcements` and a nullable `notification_outbox.announcement_id`. The two
constrained tables are copied transactionally by column name. Unknown columns,
indexes and triggers on these tables require review before the step can complete.
A rollback to v6 requires a verified pre-upgrade backup, not a version edit.
See [Branch Desk operations](branch-desk.md) for cutover checks.

## Festival editions: v7 → v8

The v8 extension in `sqlite/schema.sql` adds five empty tables: editions, content, drafts, tracks and assignments, plus release and session indexes. It does not backfill, change payment rows or enable registration. Keep the v8 delimiter until there are no supported migrations using it. Existing v7 rows and the triggering audit actor are retained. Rehearse against the actual v7 schema, not a v8 database stamped as v7. Never decrement `user_version`; see the [staging runbook](infinia-staging.md) for recovery.
