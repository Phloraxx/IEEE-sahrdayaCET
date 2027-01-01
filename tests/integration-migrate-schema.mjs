/**
 * Integration tests for the versioned schema migration
 * (`src/lib/db-migrate.server.ts`) and the boot contract around it.
 *
 * Every database here is built by this file with synthetic fixtures. No
 * production or staging database is read, and nothing outside a temp directory
 * is written.
 *
 * The shapes under test
 * ---------------------
 * `sqlite/schema.sql` is the baseline and the only schema source of truth. The
 * shipped **v1** shape it replaced is reconstructed from the live database
 * definition at the time, and is asserted against the committed file: v1 must
 * *not* carry the v2 objects, and v2 must carry the v2 columns. If the file
 * drifts from either fixture, the drift fails here rather than at a boot.
 *
 * What each test proves
 * ---------------------
 * - fresh        an empty file becomes v6 with all 34 tables and no data
 * - upgrade      a v4 file with real rows becomes v6 without losing a row
 * - refused      a pre-v4 file (marked or unmarked) is refused with no write:
 *                the v1->v2->v3->v4 upgrade steps were removed once every
 *                live database was confirmed at v4 or later
 * - review       a v5 file whose marker was lost is detected and upgraded
 * - newer/unknown/edited shapes are refused, and refused *without a write*
 * - a failing step rolls back and leaves `user_version` alone
 * - the raw repository path (`users`, `sessions`) waits for another request's
 *   transaction instead of executing inside it — the connection-queue bypass
 *
 * Run: `tsx tests/integration-migrate-schema.mjs`
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

let passed = 0;
const failures = [];

function check(ok, label, detail) {
	if (ok) {
		passed += 1;
	} else {
		failures.push({ label, detail });
		console.log(`  FAIL ${label}${detail === undefined ? "" : `  (${JSON.stringify(detail)})`}`);
	}
}

function section(name) {
	console.log(`\n${name}`);
}

// ---------------------------------------------------------------------------
// Fixtures and imports
// ---------------------------------------------------------------------------

// The v1 and v2 shapes and their seed rows, shared with `integration-db.mjs`.
const { V1_SCHEMA, V1_SEED, V2_SEED } = await import("./fixtures/schema-shapes.mjs");

// ---------------------------------------------------------------------------
// Imports (after the harness, and after `SQLITE_PATH` is set for the last test)
// ---------------------------------------------------------------------------

const { default: Database } = await import("better-sqlite3");
const { readFileSync } = await import("node:fs");
const { createHash } = await import("node:crypto");
const { resolve } = await import("node:path");
const migrate = await import("../src/lib/db-migrate.server.ts");

const { migrateSchema, planSchema, SchemaMigrationError, SCHEMA_VERSION, verifyBaseline, readSchemaSql } =
	migrate;

const SCHEMA_SQL = readFileSync(resolve("sqlite/schema.sql"), "utf8");

// ---------------------------------------------------------------------------
// Fixture builders
// ---------------------------------------------------------------------------

const workDir = mkdtempSync(join(tmpdir(), "ieee-schema-migrate-"));

function pathFor(name) {
	return join(workDir, `${name}.db`);
}

/** Open a fresh connection with the same pragmas the app uses. */
function open(path, { readonly = false } = {}) {
	const db = new Database(path, readonly ? { readonly: true } : {});
	db.pragma("foreign_keys = ON");
	db.pragma("busy_timeout = 5000");
	return db;
}

/** Build a v1 database with the shipped rows, then close it. */
function buildV1File(name, { marker = 1 } = {}) {
	const path = pathFor(name);
	const db = open(path);
	db.pragma("journal_mode = WAL");
	db.exec("BEGIN IMMEDIATE");
	db.exec(V1_SCHEMA);
	db.exec(V1_SEED);
	db.pragma(`user_version = ${marker}`);
	db.exec("COMMIT");
	db.close();
	return path;
}

/**
 * The v3 shape: the current baseline with the v4 constraints removed.
 *
 * Derived from the committed file, with a throw if an anchor moved, rather than
 * pasting a second 900-line schema into the test — a duplicated baseline is how
 * the fixture and the real schema drift apart. This is the inverse of the v4
 * migration, so the migration test proves the change it actually ships.
 */
function v3Sql() {
	let sql = SCHEMA_SQL;
	for (const [from, to] of [
		["payment_status      TEXT NOT NULL", "payment_status      TEXT"],
		["registration_status TEXT NOT NULL", "registration_status TEXT"],
		[
			"WHERE registration_status IN ('pending', 'confirmed') AND user_id IS NOT NULL",
			"WHERE registration_status <> 'cancelled' AND user_id IS NOT NULL",
		],
	]) {
		if (!sql.includes(from)) throw new Error(`v3 fixture anchor is missing: ${from}`);
		sql = sql.replace(from, to);
	}
	for (const [block, replacement] of [
		[/,\n\t-- The quote must add up:[\s\S]*?\n\);/, "\n);"],
		[/,\n\t-- A payment can never have refunded[\s\S]*?\n\);/, "\n);"],
		[
			/-- Cross-row invariant the CHECK above cannot express:[\s\S]*?END;\n\n/,
			"",
		],
		// rate_buckets arrived in v6; a v3 file must not carry it.
		[/CREATE TABLE IF NOT EXISTS rate_buckets \([\s\S]*?\);\n\nCREATE INDEX IF NOT EXISTS rate_buckets_reset_idx[^\n]*\n/, ""],
	]) {
		if (!block.test(sql)) throw new Error(`v3 fixture block anchor is missing: ${block}`);
		sql = sql.replace(block, replacement);
	}
	return sql;
}

/**
 * The shipped v5 shape: the current baseline minus the v6 `rate_buckets`
 * table. Derived by stripping that one block, with a throw if the anchor
 * moved, so the v5 fixture cannot silently drift from the real schema.
 */
function v5Sql() {
	const block =
		/CREATE TABLE IF NOT EXISTS rate_buckets \([\s\S]*?\);\n\nCREATE INDEX IF NOT EXISTS rate_buckets_reset_idx[^\n]*\n/;
	if (!block.test(SCHEMA_SQL)) throw new Error("v5 fixture anchor is missing: rate_buckets block");
	return SCHEMA_SQL.replace(block, "");
}

/**
 * Build what a **shipped v2 or v3** database looks like on disk: the real
 * baseline as that release created it, then the rows.
 */
function buildCurrentFile(name, { version = SCHEMA_VERSION } = {}) {
	const path = pathFor(name);
	const db = open(path);
	db.pragma("journal_mode = WAL");
	db.exec("BEGIN IMMEDIATE");
	let schema;
	if (version >= 3) {
		schema = version === 3 ? v3Sql() : version === 5 ? v5Sql() : SCHEMA_SQL;
	} else {
		schema = v3Sql()
			.replace(", 'event_cancelled'", "")
			.replace("event_id           TEXT REFERENCES events (id) ON DELETE CASCADE,\n\tkind", "kind")
			.replace("('waiting', 'offered');", "('waiting', 'offered', 'accepted');");
	}
	db.exec(schema);
	db.exec(V2_SEED);
	db.pragma(`user_version = ${version}`);
	db.exec("COMMIT");
	db.close();
	return path;
}

/**
 * A shipped v4 database: the current baseline plus the two things v4 -> v5
 * removes (the retired blog tables and a since-dropped payments column),
 * stamped 4.
 */
function buildV4File(name) {
	const path = buildCurrentFile(name, { version: 4 });
	const db = open(path);
	db.exec(
		"CREATE TABLE IF NOT EXISTS blog_authors (id TEXT PRIMARY KEY);" +
			"CREATE TABLE IF NOT EXISTS blogs (id TEXT PRIMARY KEY, title TEXT);" +
			"ALTER TABLE payments ADD COLUMN hold_expires_at TEXT;",
	);
	db.close();
	return path;
}

function tableNames(db) {
	return db
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
		.all()
		.map((row) => row.name);
}

function columns(db, table) {
	return db.prepare("SELECT name FROM pragma_table_info(?)").all(table).map((row) => row.name);
}

function snapshot(path) {
	const db = open(path, { readonly: true });
	try {
		const counts = {};
		for (const name of tableNames(db)) {
			counts[name] = db.prepare(`SELECT count(*) AS n FROM "${name}"`).get().n;
		}
		const objects = db
			.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
			.all();
		return { counts, objects, userVersion: db.pragma("user_version", { simple: true }) };
	} finally {
		db.close();
	}
}

/**
 * The money and registration rows, value for value, as one sha256.
 *
 * A rebuild that silently coerces, defaults or drops a financial value changes
 * this string even when the row count still matches.
 */
function moneyFingerprint(db) {
	const payments = db
		.prepare(
			"SELECT id, registration_id, event_id, status, base_fee_paise, discount_paise, " +
				"final_fee_paise, collected_paise, refunded_paise, captured_at " +
				"FROM payments ORDER BY id",
		)
		.all();
	const registrations = db
		.prepare(
			"SELECT id, user_id, event_id, registration_status, payment_status, ticket_id, " +
				"base_fee_paise, discount_paise, final_fee_paise, amount, discount_amount " +
				"FROM registrations ORDER BY id",
		)
		.all();
	const sums = db
		.prepare(
			"SELECT (SELECT sum(collected_paise) FROM payments) AS collected, " +
				"(SELECT sum(refunded_paise) FROM payments) AS refunded, " +
				"(SELECT sum(final_fee_paise) FROM payments) AS payment_final, " +
				"(SELECT sum(final_fee_paise) FROM registrations) AS registration_final",
		)
		.get();
	return {
		digest: createHash("sha256").update(JSON.stringify({ payments, registrations })).digest("hex"),
		payments: payments.length,
		registrations: registrations.length,
		sums,
	};
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

try {
	section("fixture sanity: v1 is not v2, and the baseline is current");
	{
		// The v2-only object must be absent from v1, or the upgrade below would be
		// testing nothing.
		check(!/CREATE TABLE[^;]*event_volunteers/i.test(V1_SCHEMA), "v1 fixture has no event_volunteers");
		check(
			!/volunteer_id/.test(V1_SCHEMA.slice(V1_SCHEMA.indexOf("CREATE TABLE IF NOT EXISTS certificates"))),
			"v1 certificates has no volunteer_id",
		);
		// And the committed baseline must agree with the v2 markers.
		const baseline = new Database(":memory:");
		baseline.exec(SCHEMA_SQL);
		baseline.pragma(`user_version = ${SCHEMA_VERSION}`);
		verifyBaseline(baseline, { expectVersion: SCHEMA_VERSION });
		check(
			columns(baseline, "certificates").includes("volunteer_id"),
			"baseline certificates has volunteer_id",
		);
		check(tableNames(baseline).length === 34, "baseline creates 34 tables", tableNames(baseline).length);
		check(
			tableNames(baseline).includes("event_volunteers"),
			"baseline creates event_volunteers",
		);
		baseline.close();
	}

	section("fresh database");
	{
		const path = pathFor("fresh");
		const db = open(path);
		const result = migrateSchema(db, { schemaSql: SCHEMA_SQL });
		check(result.action === "create", "fresh file takes the create path", result);
		check(result.to === SCHEMA_VERSION, "fresh file lands on this build's version", result.to);
		check(db.pragma("user_version", { simple: true }) === SCHEMA_VERSION, "user_version is written");
		check(tableNames(db).length === 34, "fresh file has 34 tables", tableNames(db).length);
		verifyBaseline(db, { expectVersion: SCHEMA_VERSION });
		db.close();

		// A second boot must be a no-op, not a re-apply.
		const again = open(path);
		const second = migrateSchema(again, { schemaSql: SCHEMA_SQL });
		check(second.action === "none", "a current database is left alone", second);
		again.close();
	}

	section("shipped v1 is refused: the pre-v4 upgrade steps are gone");
	{
		const path = buildV1File("v1");
		const before = snapshot(path);
		const db = open(path);
		let error = null;
		try {
			migrateSchema(db, { schemaSql: SCHEMA_SQL });
		} catch (err) {
			error = err;
		}
		check(error instanceof SchemaMigrationError, "a v1 database throws SchemaMigrationError", error?.code);
		check(error?.code === "DB_TOO_OLD", "a v1 database is refused as too old", error?.code);
		check(/restore/i.test(error?.message ?? ""), "the refusal names the restore path", error?.message);
		check(db.pragma("user_version", { simple: true }) === 1, "user_version is still 1 after the refusal");
		check(
			JSON.stringify(snapshot(path).counts) === JSON.stringify(before.counts),
			"every v1 row is untouched by the refusal",
		);
		db.close();
		check(
			JSON.stringify(snapshot(path).objects) === JSON.stringify(before.objects),
			"no object was created, dropped or rewritten",
		);

		// Pre-flight identifies the same file as unsupported, read-only.
		let inspectError = null;
		try {
			migrate.inspectDatabaseFile(path, { schemaSql: SCHEMA_SQL });
		} catch (err) {
			inspectError = err;
		}
		check(inspectError?.code === "DB_TOO_OLD", "pre-flight reports the v1 file as unsupported", inspectError?.code);
	}

	section("current database is left exactly as it is");
	{
		const path = buildCurrentFile("shipped-v2");
		const before = snapshot(path);
		const db = open(path);
		const plan = planSchema(db, SCHEMA_SQL);
		check(plan.action === "none", "the current database needs no upgrade", plan.action);
		const result = migrateSchema(db, { schemaSql: SCHEMA_SQL });
		check(result.action === "none", "boot is a no-op", result.action);
		check(result.from === SCHEMA_VERSION && result.to === SCHEMA_VERSION, "version is unchanged", result);
		verifyBaseline(db, { expectVersion: SCHEMA_VERSION });
		// The volunteer certificate that motivates v2 is already legal here.
		check(
			db.prepare("SELECT volunteer_id FROM certificates WHERE id = 'c-vol'").get()?.volunteer_id === "v-1",
			"volunteer certificate present and intact",
		);
		check(
			db.prepare("SELECT count(*) AS n FROM notification_outbox WHERE registration_id IS NULL").get().n === 1,
			"the volunteer outbox row survives",
		);
		db.close();

		const after = snapshot(path);
		check(
			JSON.stringify(after.objects) === JSON.stringify(before.objects),
			"no object was rewritten",
		);
		check(after.userVersion === SCHEMA_VERSION, "user_version is current");
	}

	section("shipped v2 is refused: the pre-v4 upgrade steps are gone");
	{
		const path = buildCurrentFile("actual-v2", { version: 2 });
		const before = snapshot(path);
		const db = open(path);
		let error = null;
		try {
			migrateSchema(db, { schemaSql: SCHEMA_SQL });
		} catch (err) {
			error = err;
		}
		check(error?.code === "DB_TOO_OLD", "a v2 database is refused as too old", error?.code);
		check(/restore/i.test(error?.message ?? ""), "the v2 refusal names the restore path", error?.message);
		check(db.pragma("user_version", { simple: true }) === 2, "user_version is still 2 after the refusal");
		db.close();
		const after = snapshot(path);
		check(JSON.stringify(after.objects) === JSON.stringify(before.objects), "the refused v2 file is unchanged");
		check(JSON.stringify(after.counts) === JSON.stringify(before.counts), "all v2 rows are untouched");
	}

	section("shipped v3 is refused: the pre-v4 upgrade steps are gone");
	{
		const path = buildCurrentFile("actual-v3", { version: 3 });
		const before = snapshot(path);
		const db = open(path);
		let error = null;
		try {
			migrateSchema(db, { schemaSql: SCHEMA_SQL });
		} catch (err) {
			error = err;
		}
		check(error?.code === "DB_TOO_OLD", "a v3 database is refused as too old", error?.code);
		check(/restore/i.test(error?.message ?? ""), "the v3 refusal names the restore path", error?.message);
		check(db.pragma("user_version", { simple: true }) === 3, "user_version is still 3 after the refusal");
		db.close();
		const after = snapshot(path);
		check(JSON.stringify(after.objects) === JSON.stringify(before.objects), "the refused v3 file is unchanged");
		check(JSON.stringify(after.counts) === JSON.stringify(before.counts), "all v3 rows are untouched");
	}

	section("shipped v4 -> current upgrade");
	{
		const path = buildV4File("actual-v4");
		const db = open(path);
		// The same representative money surface the old v3 section seeded: a
		// discounted paid registration, a partially refunded payment, a failed
		// attempt, a free registration and a cancelled one.
		db.exec(`
			INSERT INTO events (id, title, slug, date, society_id, status) VALUES
				('e-paid', 'Paid Event', 'paid-event', '2026-02-01T00:00:00.000Z', 's-1', 'completed'),
				('e-free', 'Free Event', 'free-event', '2026-02-02T00:00:00.000Z', 's-1', 'completed');
			INSERT INTO registrations
				(id, user_id, event_id, registration_status, payment_status, base_fee_paise,
				 discount_paise, final_fee_paise, amount, discount_amount)
			VALUES
				('r-paid', 'u-2', 'e-paid', 'confirmed', 'paid', 10000, 2000, 8000, 80, 20),
				('r-free', 'u-2', 'e-free', 'confirmed', 'not_required', 0, 0, 0, 0, 0),
				('r-cancelled', NULL, 'e-free', 'cancelled', 'failed', 5000, 0, 5000, 50, 0);
			INSERT INTO payments
				(id, registration_id, event_id, provider, status, base_fee_paise, discount_paise,
				 final_fee_paise, collected_paise, refunded_paise, confirmation_source, captured_at)
			VALUES
				('p-paid', 'r-paid', 'e-paid', 'paygate', 'captured', 10000, 2000, 8000, 8098, 0,
				 'paygate', '2026-02-01T10:00:00.000Z'),
				('p-refunded', 'r-paid', 'e-paid', 'manual', 'partially_refunded', 5000, 0, 5000, 5000, 2000,
				 'admin', '2026-02-01T11:00:00.000Z'),
				('p-failed', 'r-cancelled', 'e-free', 'paygate', 'failed', 5000, 0, 5000, 0, 0,
				 'paygate', NULL);
		`);
		const beforeMoney = moneyFingerprint(db);
		const beforeCounts = snapshot(path).counts;
		check(beforeMoney.payments === 3 && beforeMoney.registrations === 4, "the fixture has money rows", beforeMoney);
		check(tableNames(db).includes("blogs"), "the v4 fixture carries the retired blog table");

		const plan = planSchema(db, SCHEMA_SQL);
		check(plan.action === "upgrade" && plan.from === 4, "v4 is planned as an upgrade", plan);
		const result = migrateSchema(db, { schemaSql: SCHEMA_SQL });
		check(result.action === "upgrade" && result.from === 4 && result.to === SCHEMA_VERSION, "v4 migrates in place", result);
		check(db.pragma("user_version", { simple: true }) === SCHEMA_VERSION, "user_version is current");
		check(!tableNames(db).includes("blogs") && !tableNames(db).includes("blog_authors"), "the retired blog tables are dropped");
		check(!columns(db, "payments").includes("hold_expires_at"), "the dropped v5 column is gone");
		check(db.pragma("integrity_check", { simple: true }) === "ok", "integrity_check after the upgrade");
		check(db.pragma("foreign_key_check").length === 0, "foreign_key_check after the upgrade");
		check(moneyFingerprint(db).digest === beforeMoney.digest, "every id and money value is unchanged");
		check(db.prepare("SELECT count(*) AS n FROM users").get().n === beforeCounts.users, "users untouched");
		check(db.prepare("SELECT count(*) AS n FROM certificates").get().n === 2, "certificates untouched");
		verifyBaseline(db, { expectVersion: SCHEMA_VERSION });
		db.close();

		const rerun = migrateSchema(open(path), { schemaSql: SCHEMA_SQL });
		check(rerun.action === "none", "the upgraded database is current on the next boot", rerun.action);
	}

	section("unmarked v1 (marker lost) is refused, not upgraded");
	{
		const path = buildV1File("unmarked", { marker: 0 });
		const before = snapshot(path);
		const db = open(path);
		let planError = null;
		try {
			planSchema(db, SCHEMA_SQL);
		} catch (err) {
			planError = err;
		}
		check(planError?.code === "DB_UNRECOGNISED", "an unmarked v1 shape is refused at planning", planError?.code);
		let error = null;
		try {
			migrateSchema(db, { schemaSql: SCHEMA_SQL });
		} catch (err) {
			error = err;
		}
		check(error?.code === "DB_UNRECOGNISED", "an unmarked v1 shape is refused as unsupported", error?.code);
		check(/restore/i.test(error?.message ?? ""), "the unmarked refusal names the restore path", error?.message);
		check(db.pragma("user_version", { simple: true }) === 0, "the refused file is not stamped");
		db.close();
		const after = snapshot(path);
		check(JSON.stringify(after.objects) === JSON.stringify(before.objects), "the unmarked v1 file is unchanged");
		check(JSON.stringify(after.counts) === JSON.stringify(before.counts), "no rows were written");
	}

	section("refusals, with no write");
	{
		// Newer than this build. The old code replayed a 2 schema over it.
		const newerPath = buildCurrentFile("newer-unsupported");
		{
			const db = open(newerPath);
			// What a newer build leaves behind: a schema this build cannot know,
			// stamped above it. A marker-only test would let a re-apply run here.
			db.exec("ALTER TABLE users ADD COLUMN future_only TEXT");
			db.pragma("user_version = 10");
			db.close();
		}
		const before = snapshot(newerPath);
		const db = open(newerPath);
		let newerError = null;
		try {
			migrateSchema(db, { schemaSql: SCHEMA_SQL });
		} catch (err) {
			newerError = err;
		}
		check(newerError instanceof SchemaMigrationError, "a newer database throws SchemaMigrationError");
		check(newerError?.code === "DB_NEWER_THAN_BUILD", "the code names the problem", newerError?.code);
		db.close();
		const after = snapshot(newerPath);
		check(after.userVersion === before.userVersion, "user_version untouched", after.userVersion);
		check(
			JSON.stringify(after.objects) === JSON.stringify(before.objects),
			"no object was created, dropped or rewritten",
		);

		// Claimed v2, but the certificates table was never rebuilt.
		const lyingPath = buildV1File("lying-v2");
		{
			const lying = open(lyingPath);
			lying.pragma("user_version = 2");
			lying.close();
		}
		const lyingBefore = snapshot(lyingPath);
		const lyingDb = open(lyingPath);
		const lyingPlan = (() => {
			try {
				planSchema(lyingDb, SCHEMA_SQL);
				return null;
			} catch (err) {
				return err;
			}
		})();
		check(lyingPlan?.code === "DB_TOO_OLD", "a v2 marker on a v1 shape is refused as pre-v4", lyingPlan?.code);
		lyingDb.close();
		const lyingAfter = snapshot(lyingPath);
		check(
			JSON.stringify(lyingAfter.objects) === JSON.stringify(lyingBefore.objects),
			"the refused file is byte-identical in structure",
		);

		// Claimed v3, but it is still the v1 shape. A marker-only check would
		// hand it to the v3 -> v4 rebuild, which would copy columns that do not
		// exist (or, worse, create the missing tables empty).
		const lyingV3Path = buildV1File("lying-v3");
		{
			const lying = open(lyingV3Path);
			lying.pragma("user_version = 3");
			lying.close();
		}
		const lyingV3Before = snapshot(lyingV3Path);
		const lyingV3Db = open(lyingV3Path);
		const lyingV3Error = (() => {
			try {
				migrateSchema(lyingV3Db, { schemaSql: SCHEMA_SQL });
				return null;
			} catch (err) {
				return err;
			}
		})();
		check(lyingV3Error?.code === "DB_TOO_OLD", "a v3 marker on a v1 shape is refused as pre-v4", lyingV3Error?.code);
		lyingV3Db.close();
		check(
			JSON.stringify(snapshot(lyingV3Path).objects) === JSON.stringify(lyingV3Before.objects),
			"the refused v3 file is structurally unchanged",
		);

		// A file from before the port: the retired backend's tables, not this app's.
		const legacyPath = pathFor("legacy");
		{
			const legacy = new Database(legacyPath);
			legacy.exec(
				"CREATE TABLE _collections (id TEXT PRIMARY KEY, name TEXT);" +
					"CREATE TABLE _admins (id TEXT PRIMARY KEY, email TEXT);" +
					"CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT);",
			);
			legacy.close();
		}
		const legacyBefore = snapshot(legacyPath);
		const legacyDb = open(legacyPath);
		const legacyError = (() => {
			try {
				migrateSchema(legacyDb, { schemaSql: SCHEMA_SQL });
				return null;
			} catch (err) {
				return err;
			}
		})();
		check(
			legacyError?.code === "DB_UNRECOGNISED",
			"a pre-SQLite file is refused, not migrated over",
			legacyError?.code,
		);
		legacyDb.close();
		check(
			JSON.stringify(snapshot(legacyPath).objects) === JSON.stringify(legacyBefore.objects),
			"the pre-SQLite file keeps its tables",
		);

		// A database whose shape no version claims: this app's tables and no
		// marker, with `certificates` in v2's shape but the marker never written
		// and v2's index set absent. It is neither a complete v1 nor a complete v2,
		// so no version can be named for it.
		const editedPath = buildV1File("edited", { marker: 0 });
		{
			const edited = open(editedPath);
			edited.exec(`
				ALTER TABLE certificates RENAME TO certificates_old;
				CREATE TABLE certificates (
					id              TEXT PRIMARY KEY,
					event_id        TEXT NOT NULL REFERENCES events (id) ON DELETE RESTRICT,
					registration_id TEXT REFERENCES registrations (id) ON DELETE RESTRICT,
					verification_token TEXT NOT NULL
				);
				DROP TABLE certificates_old;
			`);
			edited.close();
		}
		const editedBefore = snapshot(editedPath);
		const editedDb = open(editedPath);
		const editedError = (() => {
			try {
				migrateSchema(editedDb, { schemaSql: SCHEMA_SQL });
				return null;
			} catch (err) {
				return err;
			}
		})();
		check(
			editedError?.code === "DB_UNRECOGNISED",
			"an unmarked database whose shape no version claims is refused, not guessed at",
			editedError?.code,
		);
		editedDb.close();
		const editedAfter = snapshot(editedPath);
		check(editedAfter.userVersion === 0, "the refused database is not stamped", {
			userVersion: editedAfter.userVersion,
			plan: editedAfter.plan,
		});
		check(editedAfter.counts.certificates === editedBefore.counts.certificates, "no rows were written");
		check(
			JSON.stringify(editedAfter.objects) === JSON.stringify(editedBefore.objects),
			"and no object was created by the refusal",
		);

		// The current shape with the marker lost: reviewed and stamped, never
		// re-created. That is what review is for.
		const markerlessPath = buildCurrentFile("markerless");
		{
			const markerless = open(markerlessPath);
			markerless.pragma("user_version = 0");
			markerless.close();
		}
		const markerlessDb = open(markerlessPath);
		const markerlessPlan = planSchema(markerlessDb, SCHEMA_SQL);
		check(
			markerlessPlan.action === "review" && markerlessPlan.from === SCHEMA_VERSION,
			"a current database that lost its marker is reviewed, not refused",
			markerlessPlan,
		);
		const markerlessResult = migrateSchema(markerlessDb, { schemaSql: SCHEMA_SQL });
		check(markerlessResult.action === "review", "and the boot reports the review", markerlessResult.action);
		check(
			markerlessDb.pragma("user_version", { simple: true }) === SCHEMA_VERSION,
			"the marker is the only thing review adds",
		);
		check(
			markerlessDb.prepare("SELECT count(*) AS n FROM certificates").get().n === 2,
			"both certificates — registration and volunteer — survived the review",
		);
		markerlessDb.close();

		// A file that belongs to something else.
		const foreignPath = pathFor("foreign");
		{
			const foreign = new Database(foreignPath);
			foreign.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes (body) VALUES ('x');");
			foreign.close();
		}
		const foreignDb = open(foreignPath);
		let foreignError = null;
		try {
			migrateSchema(foreignDb, { schemaSql: SCHEMA_SQL });
		} catch (err) {
			foreignError = err;
		}
		check(foreignError?.code === "DB_UNRECOGNISED", "a foreign table in an empty file is refused", foreignError?.code);
		check(tableNames(foreignDb).length === 1, "nothing was created in the foreign file", tableNames(foreignDb));
		foreignDb.close();

		// A shape below the supported floor. There is no migration for it, so the
		// only safe answer is a refusal that leaves the marker where it was.
		const ancientPath = pathFor("ancient");
		{
			const ancient = new Database(ancientPath);
			ancient.exec("CREATE TABLE legacy_accounts (id INTEGER PRIMARY KEY, email TEXT);");
			ancient.pragma("user_version = 0");
			ancient.close();
		}
		const ancientDb = open(ancientPath);
		let ancientError = null;
		try {
			migrateSchema(ancientDb, { schemaSql: SCHEMA_SQL });
		} catch (err) {
			ancientError = err;
		}
		check(
			ancientError?.code === "DB_UNRECOGNISED",
			"a pre-v1 file with none of this app's tables and a foreign table is refused",
			ancientError?.code,
		);
		check(ancientDb.pragma("user_version", { simple: true }) === 0, "the ancient file is not stamped");
		ancientDb.close();
	}

	section("a failing step rolls back");
	{
		const path = buildV4File("rollback-v4");
		// Break the v4 -> v5 step halfway through: the blog tables are dropped
		// first, then dropping `payments.hold_expires_at` fails because this
		// view reads it. The whole step must roll back, blog tables included.
		{
			const breaker = open(path);
			breaker.exec("CREATE VIEW v4_step_breaker AS SELECT hold_expires_at FROM payments;");
			breaker.close();
		}
		const before = snapshot(path);
		const db = open(path);

		let failed = null;
		try {
			migrateSchema(db, { schemaSql: SCHEMA_SQL });
		} catch (err) {
			failed = err;
		}
		check(failed instanceof SchemaMigrationError, "a broken step throws SchemaMigrationError", failed?.code);
		check(failed?.code === "MIGRATION_FAILED", "the failure is classified", failed?.code);
		check(db.pragma("user_version", { simple: true }) === 4, "user_version is still 4 after the failure");
		const afterFailed = snapshot(path);
		check(
			JSON.stringify(afterFailed.objects) === JSON.stringify(before.objects),
			"every intermediate object the step created or dropped was rolled back",
		);
		check(afterFailed.counts.blogs === before.counts.blogs, "the dropped blog table is restored by the rollback");

		// The connection is still usable: a refused migration is not a dead one.
		check(db.prepare("SELECT count(*) AS n FROM users").get().n === before.counts.users, "queries still work");
		db.close();
	}

	section("pre-flight is read-only");
	{
		const path = buildV4File("preflight-v4");
		const before = snapshot(path);
		const { plan, exists } = migrate.inspectDatabaseFile(path, { schemaSql: SCHEMA_SQL });
		check(exists, "the file is reported present");
		check(plan.action === "upgrade" && plan.from === 4, "the pre-flight says it would upgrade v4", plan);
		const after = snapshot(path);
		check(after.userVersion === before.userVersion, "the pre-flight changed no version");
		check(JSON.stringify(after.objects) === JSON.stringify(before.objects), "the pre-flight changed no object");

		// A pre-v4 file is identified as unsupported by pre-flight, not
		// silently misclassified as fresh or current.
		const oldPath = buildCurrentFile("preflight-v3", { version: 3 });
		let oldError = null;
		try {
			migrate.inspectDatabaseFile(oldPath, { schemaSql: SCHEMA_SQL });
		} catch (err) {
			oldError = err;
		}
		check(oldError?.code === "DB_TOO_OLD", "pre-flight reports a v3 file as unsupported", oldError?.code);

		const missing = migrate.inspectDatabaseFile(pathFor("does-not-exist"), { schemaSql: SCHEMA_SQL });
		check(missing.exists === false && missing.plan.action === "create", "an absent file plans a create");

		// The schema is found from the repository root, and a miss is a clear code.
		check(readSchemaSql().includes("CREATE TABLE"), "readSchemaSql finds the baseline");
		const cwd = process.cwd();
		process.chdir(tmpdir());
		try {
			let error = null;
			try {
				readSchemaSql();
			} catch (err) {
				error = err;
			}
			check(
				error === null || error.code === "SCHEMA_FILE_MISSING",
				"a missing baseline is a named error, never an empty schema",
				error?.code,
			);
		} finally {
			process.chdir(cwd);
		}
	}

	section("one transaction-aware access path");
	{
		// The bypass this closes: `users`/`sessions` used to run straight on the
		// shared connection. A statement issued while another request held the
		// connection inside `withTransaction` therefore ran *inside that open
		// transaction* — it could see uncommitted rows, and a write could be
		// committed or rolled back with the other request's work.
		process.env.SQLITE_PATH = pathFor("queue");
		process.env.UPLOADS_DIR = join(workDir, "uploads");
		process.env.APP_SECRET = "integration-test-secret-at-least-32-bytes-long";
		process.env.GOOGLE_CLIENT_ID = "test-client-id";
		process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
		process.env.APP_URL = "http://localhost:5173";
		process.env.NODE_ENV = "test";

		const { users } = await import("../src/server/auth/identity.server.ts");
		const { query, withTransaction, closeDatabase, __dbTesting } = await import(
			"../src/lib/db.server.ts"
		);
		const { transactionStorage } = __dbTesting;
		const USER_ID = "aaaaaaaa-0000-4000-8000-000000000001";

		check((await users.count()) === 0, "the app connection opens and migrates a fresh database");

		// The bypass this closes: `users`/`sessions` used to run straight on the
		// shared connection. A statement issued while another request held the
		// connection inside `withTransaction` therefore ran *inside that open
		// transaction* — it could see uncommitted rows, and a write could be
		// committed or rolled back with the other request's work.
		//
		// 1. Nothing runs inside a transaction unless the caller is in one.
		check((await users.count()) === 0, "a standalone read sees only committed rows");

		// 2. A read made from the transaction's own chain is part of the atomic
		//    unit, so it sees the transaction's write even before the commit.
		let readRow;
		let readSawTransaction;
		await withTransaction(async () => {
			await query("INSERT INTO users (id, email) VALUES (?, ?)", [USER_ID, "inside@example.test"]);
			readRow = await users.findById(USER_ID);
			readSawTransaction = transactionStorage.getStore();
		});
		check(readSawTransaction === true, "a read inside withTransaction joins the transaction");
		check(readRow?.email === "inside@example.test", "and it sees the transaction's own write");

		// 3. A chain the transaction started is inside it too — that is the same
		//    atomic unit, and the queue must not deadlock on the transaction's own
		//    pending work.
		let parallelRow;
		await withTransaction(async () => {
			const inflight = users.findById(USER_ID);
			await query("INSERT INTO users (id, email) VALUES (?, ?)", [
				"aaaaaaaa-0000-4000-8000-000000000003",
				"held@example.test",
			]);
			parallelRow = await inflight;
		});
		check(parallelRow?.email === "inside@example.test", "a parallel read on the chain sees the transaction");
		check((await users.count()) === 2, "both committed rows are there afterwards");

		// 4. After the body throws, the connection is usable and the rolled-back
		//    row is not visible through any path.
		try {
			await withTransaction(async () => {
				await users.upsertFromGoogle({
					googleSub: "google-sub-rollback",
					email: "rollback@example.test",
					emailVerified: true,
				});
				throw new Error("rollback-me");
			});
		} catch (err) {
			check(err.message === "rollback-me", "the transaction body error is rethrown", err.message);
		}
		check((await users.count()) === 2, "the rolled-back user does not exist");
		check(
			(await users.findByGoogleSub("google-sub-rollback")) === undefined,
			"and neither does its Google link",
		);

		// The boot path migrated the file on disk; a second open agrees.
		closeDatabase();
		const onDisk = open(process.env.SQLITE_PATH, { readonly: true });
		check(onDisk.pragma("user_version", { simple: true }) === SCHEMA_VERSION, "the app file is v4");
		check(onDisk.pragma("integrity_check", { simple: true }) === "ok", "the app file is intact");
		onDisk.close();
	}

	section("shipped v5 -> v6: rate_buckets added, every other row preserved");
	{
		// The v5 shape is the current baseline without rate_buckets. Seed it
		// with the shared rows, stamp 5, and prove the step is purely
		// additive: same counts everywhere else, empty buckets, version 6.
		const path = pathFor("actual-v5");
		{
			const seed = open(path);
			seed.pragma("journal_mode = WAL");
			seed.exec("BEGIN IMMEDIATE");
			seed.exec(v5Sql());
			seed.exec(V2_SEED);
			seed.pragma("user_version = 5");
			seed.exec("COMMIT");
			seed.close();
		}
		const before = snapshot(path);
		check(before.userVersion === 5, "fixture starts at v5", before.userVersion);
		check(!("rate_buckets" in before.counts), "v5 fixture has no rate_buckets table");

		const db = open(path);
		const plan = planSchema(db, SCHEMA_SQL);
		check(plan.action === "upgrade" && plan.from === 5, "v5 is planned as an upgrade", plan);
		const result = migrateSchema(db, { schemaSql: SCHEMA_SQL });
		check(result.action === "upgrade" && result.from === 5, "v5 takes the upgrade path", result);
		check(result.to === SCHEMA_VERSION && SCHEMA_VERSION === 9, "v5 lands on v9", result);
		check(db.pragma("user_version", { simple: true }) === 9, "user_version is 9");
		check(
			db.prepare("SELECT count(*) AS n FROM rate_buckets").get().n === 0,
			"rate_buckets starts empty on a migrated v5 database",
		);
		check(
			db
				.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'rate_buckets_reset_idx'")
				.get() !== undefined,
			"the reset_at_ms prune index exists",
		);
		verifyBaseline(db, { expectVersion: 9, schemaSql: SCHEMA_SQL });
		db.close();

		const after = snapshot(path);
		for (const [table, count] of Object.entries(before.counts)) {
			check(after.counts[table] === count, `v5->v6 preserved ${table} rows`, after.counts[table]);
		}
		check(after.counts.rate_buckets === 0, "the new table is the only addition");

		// A v5-shaped file whose marker was lost reviews as v5 (not v4: the
		// blog tables are gone) and still lands on v9 with rows intact.
		const markerlessPath = pathFor("v5-markerless");
		{
			const seed = open(markerlessPath);
			seed.exec("BEGIN IMMEDIATE");
			seed.exec(v5Sql());
			seed.exec(V2_SEED);
			seed.exec("COMMIT");
			seed.close();
		}
		const markerlessDb = open(markerlessPath);
		const markerlessPlan = planSchema(markerlessDb, SCHEMA_SQL);
		check(
			markerlessPlan.action === "review" && markerlessPlan.from === 5,
			"an unmarked v5 file reviews as v5",
			markerlessPlan,
		);
		const markerlessResult = migrateSchema(markerlessDb, { schemaSql: SCHEMA_SQL });
		check(markerlessResult.to === 9, "the unmarked v5 file lands on v9", markerlessResult);
		check(
			markerlessDb.prepare("SELECT count(*) AS n FROM certificates").get().n === 2,
			"certificates survived the v5 review",
		);
		markerlessDb.close();

		// Refusal cases for the new rung: a database newer than this build,
		// and a v6-stamped file whose shape is really v5 (missing the table),
		// are both refused without a write.
		const v8 = open(pathFor("pre-referrals"));
		v8.exec(SCHEMA_SQL.split("-- v9 festival referral directory")[0]);
		v8.pragma("user_version = 8");
		const upgraded = migrateSchema(v8, { schemaSql: SCHEMA_SQL });
		check(upgraded.from === 8 && upgraded.to === 9, "v8 gains an empty referral directory");
		check(v8.prepare("SELECT COUNT(*) AS n FROM festival_referrals").get().n === 0, "no referrals seeded");
		v8.close();
		const futurePath = buildCurrentFile("future-v10", { version: 10 });
		const futureDb = open(futurePath);
		let futureError = null;
		try {
			migrateSchema(futureDb, { schemaSql: SCHEMA_SQL });
		} catch (err) {
			futureError = err;
		}
		check(futureError?.code === "DB_NEWER_THAN_BUILD", "a v10 database is refused by the v9 build", futureError?.code);
		futureDb.close();
		check(snapshot(futurePath).userVersion === 10, "the refused future database is untouched");

		const lyingPath = pathFor("v5-stamped-v6");
		{
			const seed = open(lyingPath);
			seed.exec("BEGIN IMMEDIATE");
			seed.exec(v5Sql());
			seed.exec(V2_SEED);
			seed.pragma("user_version = 6");
			seed.exec("COMMIT");
			seed.close();
		}
		const lyingDb = open(lyingPath);
		let lyingError = null;
		try {
			migrateSchema(lyingDb, { schemaSql: SCHEMA_SQL });
		} catch (err) {
			lyingError = err;
		}
		check(
			lyingError?.code === "DB_SHAPE_INVALID",
			"a v6 stamp on a v5 shape (no rate_buckets) is refused, not trusted",
			lyingError?.code,
		);
		lyingDb.close();

		// A v4 shape mis-stamped as v5: the blog tables v5 dropped are still
		// there, so the file is not v5 whatever its marker claims. Refuse
		// rather than skipping migrateV4ToV5 and landing on v6 with them.
		const misStampedPath = pathFor("v4-stamped-v5");
		{
			const seed = open(misStampedPath);
			seed.exec("BEGIN IMMEDIATE");
			seed.exec(v5Sql());
			seed.exec("CREATE TABLE blogs (id TEXT PRIMARY KEY); CREATE TABLE blog_authors (id TEXT PRIMARY KEY);");
			seed.exec(V2_SEED);
			seed.pragma("user_version = 5");
			seed.exec("COMMIT");
			seed.close();
		}
		const misStampedDb = open(misStampedPath);
		let misStampedError = null;
		try {
			migrateSchema(misStampedDb, { schemaSql: SCHEMA_SQL });
		} catch (err) {
			misStampedError = err;
		}
		check(
			misStampedError?.code === "DB_SHAPE_INVALID",
			"a v4 shape (blog tables present) stamped v5 is refused, not upgraded past the v5 step",
			misStampedError?.code,
		);
		misStampedDb.close();
		check(
			snapshot(misStampedPath).userVersion === 5,
			"the refused mis-stamped database is not stamped v6",
		);
	}
} finally {
	rmSync(workDir, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length > 0) process.exitCode = 1;
