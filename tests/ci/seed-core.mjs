/**
 * Shared seed machinery.
 *
 * Two datasets use this module:
 *
 *   - `tests/ci/seed.mjs`         the release gate (`release-gate*.sqlite`)
 *   - `tests/ci/seed-browser.mjs` the Playwright browser suite (`browser*.sqlite`)
 *
 * The contract they share is deliberately small: take a schema file, apply it
 * exactly the way the app does (one transaction, `PRAGMA user_version`), and
 * refuse to write anywhere the filename does not name the dataset. The seed
 * files own their rows; this file owns the safety.
 *
 * Why a filename guard: a mistyped `*_DATA_DIR` must not be able to delete an
 * application database. The app creates a missing SQLite file on boot, so
 * "point the tests at the wrong directory" is otherwise a silent way to test an
 * empty site (see `assert-seeded.mjs`).
 */

import Database from "better-sqlite3";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

/** The `PRAGMA user_version` this build expects (src/lib/db.server.ts). */
export const SCHEMA_VERSION = 4;

/**
 * Resolve the run directory for a dataset.
 *
 * The explicit env var wins so CI (runner temp) and a developer can keep the
 * run; otherwise a fresh temporary directory is created, which is what makes
 * the suite hermetic by default.
 */
export function resolveDataDir(envName, tmpPrefix, tmpBase = tmpdir()) {
  return process.env[envName]?.trim() || mkdtempSync(join(tmpBase, tmpPrefix));
}

/**
 * Refuse a database path that is not named for the dataset.
 *
 * `pattern` is anchored on the basename, so `/tmp/x/release-gate.sqlite` passes
 * while `/app/data/portal.db` and `/tmp/x/browser-copy.sqlite` both fail for
 * the release gate.
 */
export function assertDatasetPath(dbPath, basenamePattern, label) {
  if (!basenamePattern.test(dbPath)) {
    throw new Error(
      `refusing to write ${dbPath}: the ${label} database must be named ${basenamePattern}`,
    );
  }
}

/** Create the directory, remove previous database sidecars, and return the path. */
export function prepareDatabasePath(dataDir, filename, basenamePattern, label) {
  assertDatasetPath(filename, basenamePattern, label);
  const dbPath = join(dataDir, filename);
  mkdirSync(dataDir, { recursive: true });
  for (const suffix of ["", "-wal", "-shm", "-journal"]) rmSync(`${dbPath}${suffix}`, { force: true });
  mkdirSync(dirname(resolve(dataDir, "uploads")), { recursive: true });
  return dbPath;
}

/** Open the database with the pragmas the app uses. */
export function openSeededDatabase(dbPath) {
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  return db;
}

/** Apply `sqlite/schema.sql` as one transaction, stamped with the schema version. */
export function applySchema(db, schemaFile) {
  const schema = readFileSync(schemaFile, "utf8");
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(schema);
    db.pragma(`user_version = ${SCHEMA_VERSION}`);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** Fail the seed if the result is internally inconsistent. */
export function assertSeedHealthy(db) {
  const integrity = db.pragma("integrity_check", { simple: true });
  if (integrity !== "ok") throw new Error(`seeded database fails integrity_check: ${String(integrity)}`);
  const violations = db.pragma("foreign_key_check");
  if (violations.length) throw new Error(`seeded database has ${violations.length} foreign-key violations`);
}

/** `new Date(seedTime + days)` as ISO, the only clock the datasets use. */
export function isoFrom(now, offsetDays = 0, offsetMinutes = 0) {
  return new Date(now.getTime() + offsetDays * 86_400_000 + offsetMinutes * 60_000).toISOString();
}

/** The schema file at the repository root, independent of the caller's cwd. */
export function schemaPath() {
  return resolve(import.meta.dirname, "../../sqlite/schema.sql");
}
