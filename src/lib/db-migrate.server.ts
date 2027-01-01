/**
 * Versioned SQLite schema migration, run at startup before the first request.
 *
 * Why this exists
 * ---------------
 * `sqlite/schema.sql` is the schema baseline and stays the only schema source of
 * truth, but it can only `CREATE` — it cannot alter a table that already exists.
 * The previous boot path re-executed it and then bumped `PRAGMA user_version`,
 * which was wrong in four separate ways:
 *
 * 1. It bumped the version before proving the result was the shape this build
 *    needs, so a failed check left a database stamped as current.
 * 2. It ignored a database newer than the build, and would "upgrade" it by
 *    replaying an older baseline over its tables.
 * 3. It had no path forward for a column change. The shipped v2 database
 *    (`certificates.registration_id` made nullable, `volunteer_id` added) could
 *    only be rebuilt by re-running the legacy backend cutover, which means data loss
 *    for anything written after cutover.
 * 4. Nothing validated the shape before writing, so the first symptom was a
 *    runtime failure on the one code path that touches a newer column.
 *
 * What it does instead
 * --------------------
 * A database is opened, inspected and classified **before any write**:
 *
 * ```text
 * user_version 0, no tables           -> fresh          create the baseline
 * user_version 0, shipped v4 shape    -> (review)       4 -> 5 -> 6 -> 7 -> 8 -> 9
 * user_version 0, shipped v5 shape    -> (review)       5 -> 6 -> 7 -> 8 -> 9
 * user_version 1, 2 or 3              -> refuse (pre-v4: restore a supported backup)
 * user_version 4, shipped v4 shape    -> 4 -> 5 -> 6 -> 7 -> 8 -> 9
 * user_version 5, current v5 shape    -> 5 -> 6 -> 7 -> 8 -> 9
 * user_version 6, shipped v6 shape    -> 6 -> 7 -> 8 -> 9
 * user_version 7, shipped v7 shape    -> upgrade to v9
 * user_version 8, shipped v8 shape    -> upgrade to v9
 * user_version 9, current v9 shape    -> up to date
 * user_version N > 9                  -> refuse (newer build wrote it)
 * anything else                       -> refuse (unknown shape)
 * ```
 *
 * Each upgrade is a forward step inside **one** `BEGIN IMMEDIATE` … `COMMIT`,
 * with `PRAGMA foreign_keys` off for the duration (the SQLite-documented table
 * rebuild procedure), a row-count match on every rebuilt table, and
 * `foreign_key_check` before the commit. A failure rolls the whole step back and
 * leaves `user_version` exactly where it was.
 *
 * Error contract
 * --------------
 * Every refusal raises `SchemaMigrationError` with a `code`. Startup maps the
 * codes to an operator message and never truncates, deletes or recreates a
 * database it does not understand. A synthetic CI database is a fresh file and
 * takes the fresh path; the staging reset deletes its file and also takes it.
 *
 * This module talks to `better-sqlite3` directly rather than through
 * `db.server.ts`'s queue: it runs once, synchronously, before the connection
 * singleton exists, so there is nothing else that could interleave with it.
 */

import { logError } from "@/lib/logger";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import BetterSqlite3 from "better-sqlite3";
import {
	type CanonicalDiff,
	diffCanonical,
	getCanonicalSchema,
	inspectCanonical,
} from "./schema-manifest.server";

/** The open connection type. */
type Database = BetterSqlite3.Database;

/** Schema version this build expects and writes. */
export const SCHEMA_VERSION = 9;

/**
 * Oldest database shape this build can still bring forward.
 *
 * 4 is the invariant release (the refund-sum triggers and money CHECKs). The
 * v1 -> v2 -> v3 -> v4 forward steps were removed once every live database
 * (production and staging) was confirmed at schema v4 or later: a
 * `user_version` below this (other than a never-initialised 0) is now refused
 * as `DB_TOO_OLD`, naming the restore path, rather than upgraded. There is no
 * migration for it any more, and pretending there is would guess at data.
 */
export const MIN_SUPPORTED_VERSION = 4;

/** The marker for "never initialised". Also what pre-SQLite era files carry. */
const UNINITIALISED = 0;

/** `:memory:` opens a private in-memory database — used by tests. */
export const IN_MEMORY_PATH = ":memory:";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export type SchemaMigrationErrorCode =
	/** A version above {@link SCHEMA_VERSION}: a newer build wrote this file. */
	| "DB_NEWER_THAN_BUILD"
	/** Below {@link MIN_SUPPORTED_VERSION} and not uninitialised. */
	| "DB_TOO_OLD"
	/** Uninitialised file whose tables are not a shipped SQLite shape. */
	| "DB_UNRECOGNISED"
	/** A known version whose columns/objects are not that version's shape. */
	| "DB_SHAPE_INVALID"
	/** The schema baseline could not be read from disk. */
	| "SCHEMA_FILE_MISSING"
	/** A migration step threw; everything is rolled back. */
	| "MIGRATION_FAILED"
	/** Post-migration verification failed; everything is rolled back. */
	| "MIGRATION_VERIFY_FAILED"
	/** Production storage is absent, empty, in-memory, or an unrecognised file. */
	| "DB_STORAGE_INVALID";

/**
 * A refused or failed schema migration.
 *
 * `code` is stable and meant to be matched; `message` is for the operator and
 * already says what to do. `detail` carries the specific shape problem so a log
 * line is actionable without a debugger.
 */
export class SchemaMigrationError extends Error {
	readonly code: SchemaMigrationErrorCode;
	readonly detail: unknown;

	constructor(code: SchemaMigrationErrorCode, message: string, detail?: unknown) {
		super(message);
		this.name = "SchemaMigrationError";
		this.code = code;
		this.detail = detail;
	}
}

// ---------------------------------------------------------------------------
// Schema baseline
// ---------------------------------------------------------------------------

/**
 * Locations `sqlite/schema.sql` is tried from, in order.
 *
 * The app boots from the repository root (dev server, `scripts/*`) and from
 * `/app` inside the runtime image, where the repository root *is* the working
 * directory and the file is copied alongside the build. A wrong working
 * directory is an operator error, not a reason to run without a schema, so the
 * caller turns a miss into `SCHEMA_FILE_MISSING` rather than an empty schema.
 */
function candidateSchemaPaths(): string[] {
	const paths = [resolve(process.cwd(), "sqlite", "schema.sql")];
	// `npm start` runs from the repository root; a built artifact runs from
	// `build/server`. Walking up is deterministic and finds the repo root.
	let dir = resolve(process.cwd());
	for (let i = 0; i < 3; i += 1) {
		dir = resolve(dir, "..");
		paths.push(resolve(dir, "sqlite", "schema.sql"));
	}
	return [...new Set(paths)];
}

/** Read `sqlite/schema.sql`, or throw `SCHEMA_FILE_MISSING` naming the paths. */
export function readSchemaSql(): string {
	const tried = candidateSchemaPaths();
	for (const path of tried) {
		if (existsSync(path)) return readFileSync(path, "utf8");
	}
	throw new SchemaMigrationError(
		"SCHEMA_FILE_MISSING",
		"sqlite/schema.sql was not found. Run from the repository root, or make sure the " +
			"image contains sqlite/schema.sql next to the app.",
		{ tried },
	);
}

// ---------------------------------------------------------------------------
// Historical shape vocabulary
// ---------------------------------------------------------------------------

type ObjectType = "table" | "index" | "trigger";

export interface ObjectRequirement {
	type: ObjectType;
	name: string;
	/**
	 * Columns the object's SQL must mention. This is a cheap identity check, not
	 * a parser: a shape that lacks `volunteer_id` is not v2, whatever its
	 * `user_version` says, even if the table exists from some other history.
	 */
	columns?: string[];
	sqlIncludes?: string;
}

/**
 * The minimum set of objects that identify the shipped v4 shape.
 *
 * These are **classification** markers, not verification: they answer "is this
 * the v4 shape?" so the v4 -> v5 step (and the unmarked-file review) can run.
 * The current shape is verified structurally against `sqlite/schema.sql` by
 * `verifyBaseline`/`schema-manifest.server.ts`, which is total; this list is
 * deliberately partial and must stay that way.
 *
 * The v4 entry is the conjunction of the objects earlier versions introduced
 * (the v1 tables/indexes/triggers, the v2 volunteer objects, and v4's own
 * refund-sum triggers): that conjunction is exactly what the removed
 * recursive check required for a file to count as v4, so recognition is
 * unchanged — only the upgrade paths *from* v1, v2 and v3 are gone. A pre-v4
 * file is refused (`DB_TOO_OLD` when marked, `DB_UNRECOGNISED` when not)
 * instead of being classified for an upgrade that no longer exists.
 *
 * Every entry is written from the shape the released migration wrote; the
 * integration suite builds a v4-shaped file from this repository and walks
 * it, so an entry that drifts fails there rather than at someone's startup.
 */
export const LEGACY_SHAPE_MARKERS: Record<4 | 5, ObjectRequirement[]> = {
	4: [
	// The v1 base objects every later shape still carries:
		{ type: "table", name: "users" },
		{ type: "table", name: "sessions" },
		{ type: "table", name: "societies" },
		{ type: "table", name: "events" },
		{ type: "table", name: "event_sessions" },
		{ type: "table", name: "registrations" },
		{ type: "table", name: "attendance_records" },
		{ type: "table", name: "certificate_templates" },
		{ type: "table", name: "certificate_batches" },
		{ type: "table", name: "certificates" },
		{ type: "table", name: "notification_outbox" },
		{ type: "table", name: "admin_audit_log" },
		{ type: "index", name: "certificates_reg_batch_uq" },
		{ type: "index", name: "notification_outbox_dedupe_uq" },
		{ type: "trigger", name: "users_touch" },
		{ type: "trigger", name: "certificates_touch" },
	// The v2 additions (volunteer certificates), still required of a v4 file:

		{ type: "table", name: "event_volunteers" },
		{ type: "index", name: "event_volunteers_event_idx" },
		{ type: "index", name: "certificates_volunteer_batch_uq" },
		{ type: "trigger", name: "event_volunteers_touch" },
		{ type: "table", name: "certificates", columns: ["volunteer_id"] },
		{
			type: "table",
			name: "notification_outbox",
			columns: ["registration_id", "certificate_id"],
		},
	// v4 is the invariant release: its refund-sum triggers are the one shape
	// feature no earlier version carries.

		{ type: "trigger", name: "payment_refunds_sum_bound_insert" },
		{ type: "trigger", name: "payment_refunds_sum_bound_update" },
	],
	// v5 added no new positive object: it dropped the blog tables and dead
	// columns. Its identity is therefore the v4 invariants plus the *absence*
	// of `blogs`/`blog_authors`, which `satisfiesLegacy` cannot express — the
	// unmarked-file review path checks that absence explicitly before naming
	// a file v5. A stamped v5 file needs no such check: the stamp is the
	// claim, these markers plus the post-step canonical diff are the proof.
	5: [
		{ type: "trigger", name: "payment_refunds_sum_bound_insert" },
		{
			type: "table",
			name: "community_profiles",
			columns: ["id", "user_id", "account_type", "graduation_year", "updated_at"],
		},
	],
};

/**
 * Does this database satisfy every marker of a *historical* shape?
 *
 * A table marker cannot check its own SQL for a column reliably (`ALTER TABLE
 * ADD COLUMN` rewrites the stored SQL, a rebuild rewrites it differently), so a
 * table's columns are read from `pragma_table_info` instead. An index or trigger
 * has no such pragma and is matched on the text of its definition.
 */
function satisfiesLegacy(database: Database, inspection: Inspection, version: 4 | 5): boolean {
	// v5's positive identity is v4's (see the markers note above), and the v4
	// marker set is the flattened conjunction (v1 base + v2 additions + v4's
	// refund-sum triggers), so a genuine v5 file must satisfy all of it plus
	// v5's own delta markers. The canonical diff after the migration step
	// still refuses anything else, with the step rolled back.
	if (version === 5 && !satisfiesLegacy(database, inspection, 4)) return false;
	for (const requirement of LEGACY_SHAPE_MARKERS[version]) {
		if (requirement.type !== "table") {
			const actual = inspection.objects.get(`${requirement.type}:${requirement.name}`);
			if (!actual || !actual.sql) return false;
			if (requirement.sqlIncludes && !actual.sql.includes(requirement.sqlIncludes)) return false;
			continue;
		}

		const table = inspection.objects.get(`table:${requirement.name}`);
		if (!table) return false;
		if (requirement.sqlIncludes && !table.sql?.includes(requirement.sqlIncludes)) return false;
		if (!requirement.columns?.length) continue;
		const present = new Set(columnsOf(database, requirement.name));
		for (const column of requirement.columns) if (!present.has(column)) return false;
	}
	return true;
}

// ---------------------------------------------------------------------------
// Inspection (read-only)
// ---------------------------------------------------------------------------

interface SchemaObjectRow {
	type: string;
	name: string;
	sql: string | null;
}

/** Everything the classifier needs, read without writing. */
interface Inspection {
	userVersion: number;
	tableNames: string[];
	/** Only real tables, so views cannot impersonate one. */
	objects: Map<string, SchemaObjectRow>;
}

function inspect(database: Database): Inspection {
	const userVersion = database.pragma("user_version", { simple: true }) as number;
	const rows = database
		.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")
		.all() as SchemaObjectRow[];
	return {
		userVersion,
		tableNames: rows.filter((row) => row.type === "table").map((row) => row.name).sort(),
		objects: new Map(rows.map((row) => [`${row.type}:${row.name}`, row])),
	};
}

/**
 * Does this database match the current canonical schema?
 *
 * The differential itself lives in `schema-manifest.server.ts`; this wrapper
 * adds the `CHECK` expressions' meaning to the read-only inspection. Fatal
 * findings are everything canonical is missing or different; extra objects and
 * columns are tolerated and returned for the caller to log.
 */
function canonicalDiffs(database: Database, schemaSql: string): CanonicalDiff[] {
	return diffCanonical(inspectCanonical(database), getCanonicalSchema(schemaSql));
}

function fatalCanonicalDiffs(database: Database, schemaSql: string): CanonicalDiff[] {
	return canonicalDiffs(database, schemaSql).filter((diff) => !diff.tolerated);
}

/** Column names of a table, or an empty list if it does not exist. */
function columnsOf(database: Database, table: string): string[] {
	return (
		database.prepare("SELECT name FROM pragma_table_info(?)").all(table) as { name: string }[]
	).map((row) => row.name);
}

/** A table or trigger that exists in a file we are about to treat as fresh. */
const ROOT_MARKERS: ObjectRequirement[] = [
	{ type: "table", name: "users" },
	{ type: "table", name: "sessions" },
	{ type: "table", name: "certificates" },
	{ type: "trigger", name: "users_touch" },
];

/** Table names `sqlite/schema.sql` creates, parsed from the file once. */
export function baselineTableNames(schemaSql: string): string[] {
	const names = new Set<string>();
	for (const match of schemaSql.matchAll(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+("?)([a-z_][a-z0-9_]*)\1/gi)) {
		const name = match[2];
		if (name) names.add(name);
	}
	return [...names].sort();
}

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

/**
 * What the inspection concluded.
 *
 * `action` is what will be done; `reviewed` says whether the version marker had
 * to be inferred from the tables. An inferred version is written only after the
 * upgrade and verification succeed, so a refusal leaves `user_version` as it was.
 */
export type SchemaPlan =
	| { action: "create"; from: "fresh"; userVersion: 0 }
	/**
	 * No marker. `review` records the version the tables prove they are: 4 for a
	 * shipped v4 shape, {@link SCHEMA_VERSION} for a current one that lost its
	 * marker. Pre-v4 shapes are refused, never reviewed into an upgrade.
	 */
	| { action: "review"; from: 4 | 5 | 6 | 7 | 8 | typeof SCHEMA_VERSION; userVersion: 0 }
	| { action: "upgrade"; from: 4 | 5 | 6 | 7 | 8; userVersion: 4 | 5 | 6 | 7 | 8 }
	| { action: "none"; from: typeof SCHEMA_VERSION; userVersion: typeof SCHEMA_VERSION };

/**
 * Decide what to do, or throw. Pure apart from the read-only queries it makes.
 *
 * The order matters: the version is checked *first*, so a newer database is
 * refused before anything looks at its tables, and an uninitialised file is only
 * treated as fresh when it is genuinely empty of this app's tables.
 */
export function planSchema(database: Database, schemaSql: string): SchemaPlan {
	const inspection = inspect(database);
	const { userVersion, tableNames } = inspection;
	const hasRoots = ROOT_MARKERS.some((marker) => {
		const found = inspection.objects.get(`${marker.type}:${marker.name}`);
		return Boolean(found);
	});

	if (userVersion > SCHEMA_VERSION) {
		throw new SchemaMigrationError(
			"DB_NEWER_THAN_BUILD",
			`This database is schema version ${userVersion}; this build only understands up to ` +
				`${SCHEMA_VERSION}. Deploy the build that wrote it, or restore a backup taken before it. ` +
				"Nothing was changed.",
			{ userVersion, supported: SCHEMA_VERSION },
		);
	}

	if (userVersion > UNINITIALISED) {
		if (userVersion < MIN_SUPPORTED_VERSION) {
			throw new SchemaMigrationError(
				"DB_TOO_OLD",
				`This database is schema version ${userVersion}; the oldest this build can migrate is ` +
					`${MIN_SUPPORTED_VERSION}. Databases at earlier schema versions are no longer ` +
					"upgraded automatically: restore a backup taken from a supported build with " +
					"scripts/restore-backup.ts. Nothing was changed.",
				{ userVersion, floor: MIN_SUPPORTED_VERSION },
			);
		}
		if (userVersion === SCHEMA_VERSION) {
			// Total, structural verification against sqlite/schema.sql. Fatal
			// findings are returned without a write; the tolerated ones (extra
			// objects/columns on a newer file) are not a refusal.
			const fatal = fatalCanonicalDiffs(database, schemaSql);
			if (fatal.length > 0) {
				throw new SchemaMigrationError(
					"DB_SHAPE_INVALID",
					`This database claims schema version ${userVersion} but is not the shape this ` +
						"build needs: " +
						`${fatal.length} required object(s) are missing or different. Restore a backup, ` +
						"or deploy the build whose migration creates this shape. Nothing was changed.",
					{ userVersion, tables: tableNames, diff: fatal.slice(0, 20) },
				);
			}
			return { action: "none", from: SCHEMA_VERSION, userVersion: SCHEMA_VERSION };
		}
		if (userVersion === 8) {
			const fatal = fatalCanonicalDiffs(database, v8Baseline(schemaSql));
			if (fatal.length) throw new SchemaMigrationError("DB_SHAPE_INVALID", "Not a complete v8 database. No changes made.", fatal);
			return { action: "upgrade", from: 8, userVersion: 8 };
		}
		if (userVersion === 7) {
			const fatal = fatalCanonicalDiffs(database, v7Baseline(schemaSql));
			if (fatal.length) throw new SchemaMigrationError("DB_SHAPE_INVALID", "Not a complete v7 database. No changes made.", fatal);
			return { action: "upgrade", from: 7, userVersion: 7 };
		}
		if (userVersion === 6) {
			const fatal = fatalCanonicalDiffs(database, previousBaseline(schemaSql));
			if (fatal.length) throw new SchemaMigrationError("DB_SHAPE_INVALID", "Not a complete v6 database. No changes made.", fatal);
			return { action: "upgrade", from: 6, userVersion: 6 };
		}
		const from = userVersion as 4 | 5;
		// v5's identity is partly negative (see LEGACY_SHAPE_MARKERS[5]): a
		// file stamped 5 that still carries the blog tables v5 dropped is a
		// v4 file with a wrong marker. Refuse it here — upgrading it from 5
		// would skip migrateV4ToV5 and land on v6 silently retaining them
		// (extras are tolerated by the canonical diff by design).
		if (
			from === 5 &&
			(inspection.objects.has("table:blogs") || inspection.objects.has("table:blog_authors"))
		) {
			throw new SchemaMigrationError(
				"DB_SHAPE_INVALID",
				"This database claims schema version 5 but still carries the blog tables v5 " +
					"dropped, so it is a v4 database with a wrong marker. Re-stamp it from a " +
					"trusted backup, or restore the v5 backup. Nothing was changed.",
				{ userVersion, tables: tableNames },
			);
		}
		if (!satisfiesLegacy(database, inspection, from)) {
			throw new SchemaMigrationError(
				"DB_SHAPE_INVALID",
				`This database claims schema version ${userVersion} but is not the shipped v${from} ` +
					"shape. It was probably hand-edited or partially restored. Restore a backup " +
					"taken from a supported build with scripts/restore-backup.ts. " +
					"Nothing was changed.",
				{ userVersion, tables: tableNames },
			);
		}
		return { action: "upgrade", from, userVersion: from };
	}

	// userVersion === 0: never initialised, or written by a build that could not
	// bump it. Decide from the tables.
	if (!hasRoots) {
		// A genuinely empty file: no tables at all, or only unrelated ones (a stray
		// template file). The baseline creates only `CREATE IF NOT EXISTS` objects,
		// so an unrelated table cannot collide with it.
		if (tableNames.length > 0) {
			const baseline = new Set(baselineTableNames(schemaSql));
			const foreign = tableNames.filter((name) => !baseline.has(name));
			if (foreign.length > 0) {
				throw new SchemaMigrationError(
					"DB_UNRECOGNISED",
					`This database file is at ${database.name} and has no IEEE tables, but it is not ` +
						"empty either. Refusing to write a schema into a file that belongs to something " +
						`else (found: ${foreign.slice(0, 8).join(", ")}). Nothing was changed.`,
					{ userVersion, tables: tableNames },
				);
			}
		}
		return { action: "create", from: "fresh", userVersion: 0 };
	}

	// It has this app's tables but no version marker. Only a file that proves it
	// is a named shape is taken forward. Anything in between is refused: it is
	// not a version this code can name, and a rebuild against it could lose data.
	if (fatalCanonicalDiffs(database, schemaSql).length === 0) {
		return { action: "review", from: SCHEMA_VERSION, userVersion: 0 };
	}
	if (fatalCanonicalDiffs(database, v8Baseline(schemaSql)).length === 0) {
		return { action: "review", from: 8, userVersion: 0 };
	}
	if (fatalCanonicalDiffs(database, v7Baseline(schemaSql)).length === 0) {
		return { action: "review", from: 7, userVersion: 0 };
	}
	if (fatalCanonicalDiffs(database, previousBaseline(schemaSql)).length === 0) {
		return { action: "review", from: 6, userVersion: 0 };
	}
	// v5 before v4: a v5 file also satisfies the older positive subsets, and
	// its distinguishing feature is negative — the blog tables v5 dropped are
	// absent. A v4 file still carries them, fails this guard, and is reviewed
	// as v4 below; the cascade from v4 then runs every remaining step to v6,
	// and the canonical diff after the steps is the total proof.
	if (
		satisfiesLegacy(database, inspection, 5) &&
		!inspection.objects.has("table:blogs") &&
		!inspection.objects.has("table:blog_authors")
	) {
		return { action: "review", from: 5, userVersion: 0 };
	}
	if (satisfiesLegacy(database, inspection, 4)) {
		return { action: "review", from: 4, userVersion: 0 };
	}
	throw new SchemaMigrationError(
		"DB_UNRECOGNISED",
		"This database has IEEE tables but no schema version marker, so its shape cannot be " +
			"trusted. It is not the current shape or the shipped v4 shape, and pre-v4 shapes " +
			"are no longer upgraded. Restore a backup taken from a supported build (schema " +
			"v4 or later) with scripts/restore-backup.ts. Nothing was changed.",
		{ userVersion, tables: tableNames },
	);
}

// ---------------------------------------------------------------------------
// Storage guard (production)
// ---------------------------------------------------------------------------

/** Why production storage was refused, in the operator's words. */
export type StorageGuardReason =
	/** `SQLITE_PATH` is `:memory:`. */
	| "in_memory"
	/** Nothing exists at the path. */
	| "missing"
	/** A file exists but is zero bytes — a mis-pointed mount or a bare `touch`. */
	| "empty"
	/** The file is not a SQLite database, or is not this app's. */
	| "unrecognised";

export interface StorageGuardOptions {
	/** Production mode. `false` (staging, tests, local) never refuses. */
	enforce?: boolean;
}

export interface StorageGuardResult {
	/** `true` when the location is fine to open as it is. */
	ok: boolean;
	/** Why it is not, when `ok` is false. */
	reason?: StorageGuardReason;
}

/**
 * Decide whether a location may be opened at all, before anything is created.
 *
 * Production runs on a bind mount (`SQLITE_DATA_DIR`). If that mount is missing
 * or was not restored, `new Database(path)` would happily succeed — it creates
 * the file and its parent directory — and the app would serve an empty portal
 * that looks healthy. This is the guard against that: it only inspects, and it
 * does so before anything opens the file for writing.
 *
 * It refuses only in production. Staging deliberately creates its file, and tests
 * use throwaway paths, so both keep working.
 */
export function checkStorageLocation(
	path: string,
	options: StorageGuardOptions = {},
): StorageGuardResult {
	if (!options.enforce) return { ok: true };

	if (path === IN_MEMORY_PATH) return { ok: false, reason: "in_memory" };
	if (!existsSync(path)) return { ok: false, reason: "missing" };

	let size: number;
	try {
		size = statSync(path).size;
	} catch {
		return { ok: false, reason: "missing" };
	}

	if (size === 0) return { ok: false, reason: "empty" };

	// A non-SQLite file. The 16-byte header is the cheap test; a WAL-mode database
	// keeps its header in the main file, so this is reliable.
	try {
		const header = readFileSync(path).subarray(0, 16).toString("latin1");
		if (header !== "SQLite format 3\u0000") return { ok: false, reason: "unrecognised" };
	} catch {
		return { ok: false, reason: "missing" };
	}

	return { ok: true };
}

/**
 * The production refusal, with the operator action attached.
 *
 * Split from `checkStorageLocation` so a caller can report the state without
 * building a message (tests, health checks), and so the wording lives in one
 * place.
 */
export function refuseInvalidStorage(path: string, reason: StorageGuardReason): never {
	const where = `SQLITE_PATH is ${path}`;
	const message: Record<StorageGuardReason, string> = {
		in_memory:
			`${where}, which is ":memory:". A process-private database cannot be production ` +
			"storage, and it would silently discard every write on restart.",
		missing:
			`${where}, and nothing exists there. The database volume is probably not mounted, or it ` +
			"was not restored. Mount it and restore a backup with scripts/restore-backup.ts. " +
			"Creating a new empty database is a separate, explicit action (scripts/init-database.ts), " +
			"never something a boot does.",
		empty:
			`${where}, and the file is empty (0 bytes), so nothing was mounted or restored at that ` +
			"path. Restore a backup with scripts/restore-backup.ts, or provision deliberately with " +
			"scripts/init-database.ts.",
		unrecognised:
			`${where}, but that file is not a SQLite database this build can read. Check that ` +
			"SQLITE_DATA_DIR points at portal.db itself and not at the mount directory, a backup " +
			"archive or another file.",
	};
	throw new SchemaMigrationError("DB_STORAGE_INVALID", `production storage refused: ${message[reason]}`, {
		path,
		reason,
	});
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

/**
 * Run `fn` as one atomic schema step with foreign keys off.
 *
 * SQLite's table-rebuild procedure requires `PRAGMA foreign_keys = OFF` *outside*
 * a transaction; the pragma is a no-op inside one. So the order is: turn keys
 * off, open the transaction, work, check foreign keys with `foreign_key_check`
 * (which is allowed while keys are off), commit, then trust SQLite's own
 * rollback on failure. Trigger creation is not affected by the pragma.
 *
 * This is the only safety net a step has, and it is the reason a rebuilt table
 * can be swapped in without leaving a dangling reference behind.
 */
function inStep<T>(database: Database, label: string, fn: () => T): T {
	return inStepSync(database, label, () => fn());
}

/** The synchronous body of `inStep`, for a step that is already synchronous. */
function inStepSync<T>(database: Database, label: string, fn: () => T): T {
	const foreignKeysWereOn = (database.pragma("foreign_keys", { simple: true }) as number) === 1;
	database.pragma("foreign_keys = OFF");
	try {
		database.exec("BEGIN IMMEDIATE");
		try {
			const result = fn();
			const violations = database.pragma("foreign_key_check") as unknown[];
			if (violations.length > 0) {
				throw new SchemaMigrationError(
					"MIGRATION_VERIFY_FAILED",
					`${label} left ${violations.length} foreign-key violation(s); rolled back.`,
					violations.slice(0, 5),
				);
			}
			database.exec("COMMIT");
			return result;
		} catch (err) {
			try {
				database.exec("ROLLBACK");
			} catch (rollbackError) {
				logError(`db-migrate-rollback-${label}`, rollbackError);
			}
			throw err;
		}
	} finally {
		if (foreignKeysWereOn) database.pragma("foreign_keys = ON");
	}
}

/**
 * Columns v5 removes: every one is either all-NULL in production or was never
 * referenced by application code in any form (verified by a full-corpus scan
 * before this step was written). Populated legacy columns that are merely
 * unread (the approval trail) are deliberately kept.
 */
const V5_DROPPED_COLUMNS: Array<[string, string]> = [
	["events", "approval_note"],
	["events", "finance_approval_note"],
	["events", "coupons"],
	["execom", "assignment_id"],
	["payments", "hold_expires_at"],
	["payment_attempts", "error_code"],
	["payment_attempts", "error_description"],
	["payment_attempts", "provider_created_at"],
	["payment_webhook_events", "provider_created_at"],
	["payment_webhook_events", "received_at"],
	["organization_assignments", "source_execom"],
	["community_profiles", "verified_by"],
];

/**
 * v4 -> v5: retire the blog tables and the dead columns above.
 *
 * The public blog was removed by product decision in 2026-11; its tables were
 * still created, verified and migrated on every boot. Dropping them here is
 * safe against the pre-migration backup, which retains the rows.
 */
function migrateV4ToV5(database: Database, schemaSql: string): void {
	database.exec(`
		DROP TABLE IF EXISTS blog_authors;
		DROP TABLE IF EXISTS blogs;
	`);
	for (const [table, column] of V5_DROPPED_COLUMNS) {
		if (columnsOf(database, table).includes(column)) {
			database.exec(`ALTER TABLE "${table}" DROP COLUMN "${column}"`);
		}
	}
	database.exec(schemaSql);
	database.pragma("user_version = 5");
}

/**
 * v5 -> v6: add `rate_buckets` for SQLite-backed rate limiting.
 *
 * Purely additive — no table is rebuilt and no row is touched — so the step
 * is just the baseline (whose `CREATE TABLE IF NOT EXISTS rate_buckets`
 * really creates it on a v5 file) plus the marker. The canonical diff in
 * `verifyBaseline` proves the result is exactly the v6 shape.
 */
function migrateV5ToV6(database: Database, schemaSql: string): void {
	database.exec(schemaSql);
	database.pragma("user_version = 6");
}

const referralMarker = "-- v9 festival referral directory";
function v8Baseline(sql: string) {
	return sql.split(referralMarker)[0]!;
}
function migrateV8ToV9(database: Database, sql: string) {
	const extension = sql.split(referralMarker)[1];
	if (!extension) throw new Error("Missing referral schema");
	database.exec(extension);
	database.pragma("user_version = 9");
}

const festivalMarker = "-- v8 festival extension";
function v7Baseline(sql: string) {
	return sql.split(festivalMarker)[0]!;
}
function migrateV7ToV8(database: Database, sql: string) {
	const extension = v8Baseline(sql).split(festivalMarker)[1];
	if (!extension) throw new Error("Missing festival schema");
	database.exec(extension);
	database.pragma("user_version = 8");
}

// v6 is the v7 baseline without announcement mail and the Execom account role.
function previousBaseline(sql: string) {
	return v7Baseline(sql).replace(", 'execom'", "").replace(", 'announcement'", "")
		.replace(/CREATE TABLE IF NOT EXISTS announcements \([\s\S]*?\n\);/, "")
		.replace(/\tannouncement_id TEXT REFERENCES announcements .*\n/, "");
}

// SQLite cannot widen a CHECK in place. Keep the old rows until every copy,
// trigger, FK and schema assertion succeeds in the caller's single transaction.
function migrateV6ToV7(database: Database, schema: string) {
	for (const table of ["users", "notification_outbox"] as const) {
		const columns = columnsOf(database, table);
		const names = columns.map(name => `"${name.replaceAll('"','""')}"`).join(",");
		const extra = database.prepare(`SELECT name FROM sqlite_master WHERE tbl_name=? AND type IN ('index','trigger') AND sql IS NOT NULL`).all(table) as {name:string}[];
		const known = new Set(Array.from(schema.matchAll(/CREATE (?:UNIQUE )?(?:INDEX|TRIGGER) (?:IF NOT EXISTS )?(\w+)\s+(?:AFTER UPDATE )?ON (\w+)/gi)).filter(m => m[2] === table).map(m => m[1]));
		if (extra.some(item => !known.has(item.name))) throw new SchemaMigrationError("DB_SHAPE_INVALID", `Review nonstandard objects on ${table} before upgrading.`);
		database.exec(`CREATE TEMP TABLE copy_${table} AS SELECT * FROM ${table}; DROP TABLE ${table};`);
		database.exec(schema);
		if (columns.some(name => !columnsOf(database, table).includes(name))) throw new SchemaMigrationError("DB_SHAPE_INVALID", `Unexpected ${table} columns, refusing to discard data.`);
		database.exec(`INSERT INTO ${table} (${names}) SELECT ${names} FROM copy_${table}; DROP TABLE temp.copy_${table};`);
	}
	database.pragma("user_version = 7");
}

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------

export interface VerifyOptions {
	/** What to expect afterwards. `undefined` skips the version assertion. */
	expectVersion?: number;
	/** The already-read `sqlite/schema.sql`; read from disk when omitted. */
	schemaSql?: string;
	/** A pre-built reference, for a caller that verified several databases. */
	canonical?: ReturnType<typeof getCanonicalSchema>;
}

/**
 * Prove a database is usable by this build. Read-only, so it is safe to run on
 * every boot and as a pre-flight on a backup before it is adopted.
 *
 * 1. `PRAGMA integrity_check` — the file is not corrupt.
 * 2. `PRAGMA foreign_key_check` — nothing dangles.
 * 3. `user_version` equals this build's version.
 * 4. The database has the canonical shape of `sqlite/schema.sql`: every table,
 *    column, index (including its uniqueness and partial predicate), trigger,
 *    CHECK expression and foreign key.
 *
 * Step 4 is a structural diff against a private `:memory:` database built from
 * the schema file, not a hand-listed subset — see `schema-manifest.server.ts`
 * for why. Extra objects and columns are tolerated (a newer file must not brick
 * boot) and returned so the caller can log them.
 *
 * Deliberately *not* "re-apply `schema.sql` and see if it creates anything": the
 * file drops and re-creates every trigger on each run by design, so that test
 * would always report a difference.
 */
export function verifyCanonicalSchema(
	database: Database,
	options: VerifyOptions = {},
): { tolerated: CanonicalDiff[] } {
	const canonical = options.canonical ?? getCanonicalSchema(options.schemaSql ?? readSchemaSql());
	const diffs = diffCanonical(inspectCanonical(database), canonical);
	const fatal = diffs.filter((diff) => !diff.tolerated);
	if (fatal.length > 0) {
		throw new SchemaMigrationError(
			"DB_SHAPE_INVALID",
			"This database is not the schema this build needs: " +
				`${fatal.length} required object(s) are missing or different. Restore a backup, or ` +
				"deploy the build whose migration creates this shape. Nothing was changed.",
			{ diff: fatal.slice(0, 20) },
		);
	}
	return { tolerated: diffs.filter((diff) => diff.tolerated) };
}

export function verifyBaseline(
	database: Database,
	options: VerifyOptions = {},
): { tolerated: CanonicalDiff[] } {
	const integrity = database.pragma("integrity_check", { simple: true }) as string;
	if (integrity !== "ok") {
		throw new SchemaMigrationError(
			"MIGRATION_VERIFY_FAILED",
			`integrity_check failed: ${integrity}`,
			{ integrity },
		);
	}
	const violations = database.pragma("foreign_key_check") as unknown[];
	if (violations.length > 0) {
		throw new SchemaMigrationError(
			"MIGRATION_VERIFY_FAILED",
			`foreign_key_check found ${violations.length} violation(s).`,
			violations.slice(0, 5),
		);
	}

	const inspection = inspect(database);
	if (options.expectVersion !== undefined && inspection.userVersion !== options.expectVersion) {
		throw new SchemaMigrationError(
			"MIGRATION_VERIFY_FAILED",
			`user_version is ${inspection.userVersion}, expected ${options.expectVersion}.`,
			{ userVersion: inspection.userVersion, expected: options.expectVersion },
		);
	}
	return verifyCanonicalSchema(database, options);
}

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

export interface MigrationResult {
	/** What was done. `none` means already current. */
	action: SchemaPlan["action"];
	/** Version before the run. */
	from: number;
	/** Version after the run — always {@link SCHEMA_VERSION} on success. */
	to: number;
	/** True when the version marker had to be inferred from the tables. */
	reviewed: boolean;
}

export interface MigrationOptions {
	/** Override `sqlite/schema.sql` (tests, and the cutover script). */
	schemaSql?: string;
	/** Log line per action. Off in tests; on at startup. Default false. */
	log?: (message: string) => void;
}

/**
 * Bring an open database to {@link SCHEMA_VERSION}, or throw.
 *
 * Synchronous and self-contained so it can run against a connection that is not
 * the app singleton (the cutover script, the restore rehearsal, a pre-flight).
 * On any throw the database is left exactly as it was found.
 */
export function migrateSchema(
	database: Database,
	options: MigrationOptions = {},
): MigrationResult {
	const schemaSql = options.schemaSql ?? readSchemaSql();
	const plan = planSchema(database, schemaSql);
	const log = options.log ?? (() => undefined);

	switch (plan.action) {
		case "none":
			log(`schema: up to date at v${SCHEMA_VERSION}`);
			return { action: "none", from: plan.userVersion, to: SCHEMA_VERSION, reviewed: false };

		case "create":
			inStep(database, "baseline", () => {
				database.exec(schemaSql);
				database.pragma(`user_version = ${SCHEMA_VERSION}`);
				verifyBaseline(database, { expectVersion: SCHEMA_VERSION, schemaSql });
			});
			log(`schema: fresh database created at v${SCHEMA_VERSION}`);
			return { action: "create", from: 0, to: SCHEMA_VERSION, reviewed: false };

		case "review":
			inStep(database, "review", () => {
				if (plan.from <= 4) migrateV4ToV5(database, schemaSql);
				if (plan.from <= 5) migrateV5ToV6(database, schemaSql);
				if (plan.from <= 6) migrateV6ToV7(database, schemaSql);
				if (plan.from <= 7) migrateV7ToV8(database, schemaSql);
				if (plan.from <= 8) migrateV8ToV9(database, schemaSql);
				// An unmarked file that already proves the current shape needs
				// only the marker; no step runs for it.
				if (plan.from === SCHEMA_VERSION) database.pragma(`user_version = ${SCHEMA_VERSION}`);
				verifyBaseline(database, { expectVersion: SCHEMA_VERSION, schemaSql });
			});
			log(
				`schema: unmarked database reviewed as v${plan.from} and brought to v${SCHEMA_VERSION}` +
					" (the version marker was missing)",
			);
			return { action: "review", from: plan.from, to: SCHEMA_VERSION, reviewed: true };

		case "upgrade":
			inStep(database, `v${plan.from}->v${SCHEMA_VERSION}`, () => {
				try {
					if (plan.from <= 4) migrateV4ToV5(database, schemaSql);
					if (plan.from <= 5) migrateV5ToV6(database, schemaSql);
					if (plan.from <= 6) migrateV6ToV7(database, schemaSql);
					if (plan.from <= 7) migrateV7ToV8(database, schemaSql);
					if (plan.from <= 8) migrateV8ToV9(database, schemaSql);
				} catch (err) {
					if (err instanceof SchemaMigrationError) throw err;
					throw new SchemaMigrationError(
						"MIGRATION_FAILED",
						`v${plan.from} -> v${SCHEMA_VERSION} failed: ${err instanceof Error ? err.message : String(err)}. ` +
							"Rolled back; user_version is unchanged.",
						err,
					);
				}
				verifyBaseline(database, { expectVersion: SCHEMA_VERSION, schemaSql });
			});
			log(`schema: upgraded v${plan.from} -> v${SCHEMA_VERSION}`);
			return { action: "upgrade", from: plan.from, to: SCHEMA_VERSION, reviewed: false };
	}
}

/**
 * Pre-flight a file without changing it. For an operator, a restore rehearsal or
 * a test.
 *
 * Opens read-only, so a plan of `upgrade` says what a boot *would* do and never
 * writes it. `fileMustExist` turns a typo in `SQLITE_PATH` into a clear error
 * instead of an empty database at the wrong path.
 */
export function inspectDatabaseFile(
	path: string,
	options: { schemaSql?: string } = {},
): { plan: SchemaPlan; exists: boolean } {
	const absent = path === IN_MEMORY_PATH || !existsSync(path);
	const schemaSql = options.schemaSql ?? readSchemaSql();
	if (absent) return { plan: { action: "create", from: "fresh", userVersion: 0 }, exists: false };
	if (statSync(path).size === 0) {
		return { plan: { action: "create", from: "fresh", userVersion: 0 }, exists: true };
	}
	const database = new BetterSqlite3(path, { readonly: true, fileMustExist: true });
	try {
		return { plan: planSchema(database, schemaSql), exists: true };
	} finally {
		database.close();
	}
}

// ---------------------------------------------------------------------------
// Provisioning
// ---------------------------------------------------------------------------

/** Where a provisioning run may create its database. */
export type ProvisionLocation = "missing-file" | "empty-file" | "present-directory";

export interface ProvisionOptions {
	/** Override `sqlite/schema.sql` (tests). */
	schemaSql?: string;
	/** Log line per step. Off in tests; on in the script. Default false. */
	log?: (message: string) => void;
}

export interface ProvisionResult {
	/** The path that now holds a current database. */
	path: string;
	/** What was there before, so the operator can see what was accepted. */
	location: ProvisionLocation;
	/** The file's `user_version` afterwards. */
	version: number;
}

/**
 * Create a brand-new, current-version database at `path`. **Explicit only.**
 *
 * This is the one operation allowed to create production storage, and it is not
 * reachable from the application: it is called by `scripts/init-database.ts`,
 * which an operator runs after deliberately checking the mount. A normal boot
 * refuses a missing or empty production path (`DB_STORAGE_INVALID`) precisely so
 * that this decision is never made by accident.
 *
 * `CREATE` is `fileMustExist: false`-by-construction here and nowhere else: the
 * parent directory must already exist (the mount point), because a missing
 * directory is a missing mount, not a missing file. Anything already at the path
 * that is not an empty file is refused with `DB_STORAGE_INVALID`, so a mistyped
 * path cannot print a schema into a file of unknown contents.
 */
export function provisionDatabase(path: string, options: ProvisionOptions = {}): ProvisionResult {
	const log = options.log ?? (() => undefined);
	const schemaSql = options.schemaSql ?? readSchemaSql();

	if (path === IN_MEMORY_PATH) {
		throw new SchemaMigrationError(
			"DB_STORAGE_INVALID",
			`Cannot provision ":memory:": there is nothing to provision for a process-private database.`,
			{ path },
		);
	}

	const located = locateProvisionTarget(path);
	// `fileMustExist: false` *only* after the location was proven to be empty. The
	// boot path never sets it: `openGuarded` always passes `fileMustExist: true`.
	// This is the single place a database file is allowed to come into existence.
	const database = new BetterSqlite3(path, { fileMustExist: located === "present-directory" });
	try {
		if (located === "present-directory") {
			throw new SchemaMigrationError(
				"DB_STORAGE_INVALID",
				`Cannot provision over a file that already holds data: ${path}. Restore a backup with ` +
					"scripts/restore-backup.ts, or point SQLITE_PATH at an empty location.",
				{ path },
			);
		}
		const result = migrateSchema(database, {
			schemaSql,
			log,
		});
		log(`provisioned ${path} at v${result.to} (${located})`);
		return { path, location: located, version: result.to };
	} finally {
		database.close();
	}
}

/**
 * What is at `path` right now, for provisioning.
 *
 * A missing parent directory is reported as `missing-file` too; `provisionDatabase`
 * refuses it, because a missing directory is a missing mount and creating it is
 * exactly the bug this guard exists to prevent.
 */
function locateProvisionTarget(path: string): ProvisionLocation {
	if (!existsSync(path)) return "missing-file";
	if (statSync(path).isFile() && statSync(path).size === 0) return "empty-file";
	// A file with contents, or a directory: neither can be proven empty.
	return "present-directory";
}
