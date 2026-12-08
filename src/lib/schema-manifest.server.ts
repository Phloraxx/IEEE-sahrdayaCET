/**
 * The canonical schema, read from `sqlite/schema.sql` rather than hand-written.
 *
 * Why this exists
 * ---------------
 * The boot check used to compare a database against `SHAPE_MARKERS`, a
 * hand-maintained subset (13 of 27 tables, 15 columns, 8 indexes) matched by
 * literal SQL substrings. Two measured consequences:
 *
 * - a database that had lost `blogs`, `blog_authors`, `society_chairs`,
 *   `community_profiles` and two indexes still passed boot, and
 * - rewording an index predicate to the semantically identical
 *   `IS NOT 'cancelled'` refused a *fresh* database.
 *
 * That is the wrong shape of check: it was textual where it should be
 * structural, and partial where it should be total.
 *
 * What this does instead
 * ----------------------
 * SQLite can build the reference for us: execute `sqlite/schema.sql` into a
 * private `:memory:` database and read `sqlite_master`, `pragma_table_info` and
 * `pragma_foreign_key_list` from it. No SQL parser is written here — a trigger
 * body contains `;` and statement splitting is a parser problem for no gain.
 *
 * A live database is then read the same way and the two are diffed:
 *
 * - tables: columns (name, type, nullability, primary-key position, default),
 *   foreign keys (parent, column, `ON DELETE` / `ON UPDATE`), and the
 *   normalised `CHECK (…)` expressions extracted from the stored SQL. SQLite
 *   has no `CHECK` pragma, so the SQL text is the only place the money rules
 *   live;
 * - indexes and triggers: their normalised definition, because a partial
 *   unique index's `WHERE` clause is the invariant.
 *
 * Fatal: anything canonical that is missing or different. Tolerated (reported,
 * not a refusal): extra objects and extra columns — a rollback image against a
 * newer database is already caught by `user_version`, and an additional column
 * must not brick boot.
 *
 * Normalisation
 * -------------
 * Stored SQL keeps comments, and `ALTER TABLE … RENAME` leaves the new name
 * quoted (`CREATE TABLE "notification_outbox"`). Both are normalised away.
 * The result is only ever compared, never executed, so lower-casing string
 * literals is safe: both sides pass through the same function.
 *
 * `dflt_value` is stored text whose spelling can differ between SQLite
 * versions. It is compared only between two databases read by *this* process
 * (the reference is built here too), so the comparison is sound; do not
 * persist a manifest and compare it after an upgrade.
 */

import BetterSqlite3 from "better-sqlite3";

type Database = BetterSqlite3.Database;

export type SchemaObjectType = "table" | "index" | "trigger";

export interface CanonicalColumn {
	name: string;
	/** Declared type, as SQLite reports it. */
	type: string;
	/** 0 | 1. */
	notnull: number;
	/** 0 | position in the primary key. */
	pk: number;
	/** `dflt_value`, unparsed. */
	dflt: string | null;
}

export interface CanonicalForeignKey {
	/** Parent table. */
	table: string;
	/** Child column. */
	from: string;
	/** Parent column (`id` normally). */
	to: string;
	onDelete: string;
	onUpdate: string;
}

export interface CanonicalObject {
	type: SchemaObjectType;
	name: string;
	/** Normalised definition. */
	sql: string;
	/** Owning table for an index or a trigger. */
	table?: string;
	/** Tables only. */
	columns?: CanonicalColumn[];
	/** Tables only. */
	foreignKeys?: CanonicalForeignKey[];
	/** Tables only: normalised `CHECK (…)` inner expressions. */
	checks?: string[];
}

export interface CanonicalSchema {
	/** Keyed `${type}:${name}`. */
	objects: Map<string, CanonicalObject>;
}

export type CanonicalDiffKind =
	| "missing-table"
	| "missing-index"
	| "missing-trigger"
	| "missing-column"
	| "column-changed"
	| "missing-check"
	| "missing-foreign-key"
	| "foreign-key-changed"
	| "definition-changed"
	| "extra-object"
	| "extra-column";

export interface CanonicalDiff {
	kind: CanonicalDiffKind;
	/** `${type}:${name}`. */
	object: string;
	/** Human-readable, e.g. `refunded_paise<=collected_paise`. */
	detail: string;
	/** True only for extra-object / extra-column. */
	tolerated: boolean;
}

const MISSING_KIND: Record<SchemaObjectType, CanonicalDiffKind> = {
	table: "missing-table",
	index: "missing-index",
	trigger: "missing-trigger",
};

/** Strip comments/whitespace/quoting so equivalent definitions compare equal. */
export function normaliseSql(sql: string): string {
	return sql
		.replace(/\/\*[\s\S]*?\*\//g, " ")
		.replace(/--[^\n]*/g, " ")
		.replace(/\bIF\s+NOT\s+EXISTS\b/gi, " ")
		.replace(/!=/g, "<>")
		.replace(/\s+/g, " ")
		.replace(/"([A-Za-z_][A-Za-z0-9_]*)"/g, "$1")
		.replace(/\s*([(),;])\s*/g, "$1")
		.replace(/;\s*$/, "")
		.trim()
		.toLowerCase();
}

/**
 * The `CHECK (…)` expressions of a table, inner text only and normalised.
 *
 * A depth counter, not a regex: every real CHECK nests
 * (`json_valid(x)`, `typeof(…) = 'integer' AND …`), and a string literal can
 * contain a parenthesis. Only the table definition is scanned — never executed.
 */
export function extractChecks(sql: string): string[] {
	const checks: string[] = [];
	let index = 0;
	while (index < sql.length) {
		const char = sql[index];
		if (char === "-" && sql[index + 1] === "-") {
			const newline = sql.indexOf("\n", index);
			index = newline === -1 ? sql.length : newline + 1;
			continue;
		}
		if (char === "/" && sql[index + 1] === "*") {
			const close = sql.indexOf("*/", index + 2);
			index = close === -1 ? sql.length : close + 2;
			continue;
		}
		if (char === "'" || char === '"') {
			index = skipQuoted(sql, index, char);
			continue;
		}
		if (
			(char === "c" || char === "C") &&
			sql.slice(index, index + 5).toLowerCase() === "check" &&
			!/[A-Za-z0-9_]/.test(sql[index - 1] ?? "") &&
			!/[A-Za-z0-9_]/.test(sql[index + 5] ?? "")
		) {
			let open = index + 5;
			while (open < sql.length && /\s/.test(sql[open] ?? "")) open += 1;
			if (sql[open] === "(") {
				const close = matchingParen(sql, open);
				if (close !== -1) {
					checks.push(normaliseSql(sql.slice(open + 1, close)));
					index = close + 1;
					continue;
				}
			}
		}
		index += 1;
	}
	return checks;
}

/** Index just past a quoted literal (`''` and `""` are escapes). */
function skipQuoted(sql: string, start: number, quote: string): number {
	let index = start + 1;
	while (index < sql.length) {
		if (sql[index] === quote) {
			if (sql[index + 1] === quote) {
				index += 2;
				continue;
			}
			return index + 1;
		}
		index += 1;
	}
	return sql.length;
}

/** The index of the `)` matching the `(` at `open`, or -1. */
function matchingParen(sql: string, open: number): number {
	let depth = 0;
	let index = open;
	while (index < sql.length) {
		const char = sql[index];
		if (char === "-" && sql[index + 1] === "-") {
			const newline = sql.indexOf("\n", index);
			index = newline === -1 ? sql.length : newline + 1;
			continue;
		}
		if (char === "/" && sql[index + 1] === "*") {
			const close = sql.indexOf("*/", index + 2);
			index = close === -1 ? sql.length : close + 2;
			continue;
		}
		if (char === "'" || char === '"') {
			index = skipQuoted(sql, index, char);
			continue;
		}
		if (char === "(") depth += 1;
		else if (char === ")") {
			depth -= 1;
			if (depth === 0) return index;
		}
		index += 1;
	}
	return -1;
}

interface MasterRow {
	type: string;
	name: string;
	tbl_name: string;
	sql: string | null;
}

interface ColumnRow {
	name: string;
	type: string;
	notnull: number;
	pk: number;
	dflt_value: string | null;
}

interface ForeignKeyRow {
	id: number;
	seq: number;
	table: string;
	from: string;
	to: string | null;
	on_update: string;
	on_delete: string;
}

/** Read a database into the comparable shape. Read-only. */
export function inspectCanonical(database: Database): CanonicalSchema {
	const rows = database
		.prepare(
			"SELECT type, name, tbl_name, sql FROM sqlite_master " +
				"WHERE type IN ('table', 'index', 'trigger') AND name NOT LIKE 'sqlite_%'",
		)
		.all() as MasterRow[];

	const objects = new Map<string, CanonicalObject>();
	for (const row of rows) {
		const type = row.type as SchemaObjectType;
		const object: CanonicalObject = {
			type,
			name: row.name,
			sql: normaliseSql(row.sql ?? ""),
			table: row.tbl_name,
		};
		if (type === "table") {
			object.columns = (
				database.prepare("SELECT name, type, \"notnull\", pk, dflt_value FROM pragma_table_info(?)").all(
					row.name,
				) as ColumnRow[]
			).map((column) => ({
				name: column.name,
				type: column.type,
				notnull: Number(column.notnull),
				pk: Number(column.pk),
				dflt: column.dflt_value,
			}));
			object.foreignKeys = (
				database
					.prepare("SELECT id, seq, \"table\", \"from\", \"to\", on_update, on_delete FROM pragma_foreign_key_list(?)")
					.all(row.name) as ForeignKeyRow[]
			)
				.sort((a, b) => a.id - b.id || a.seq - b.seq)
				.map((foreignKey) => ({
					table: foreignKey.table,
					from: foreignKey.from,
					to: foreignKey.to ?? "",
					onDelete: foreignKey.on_delete,
					onUpdate: foreignKey.on_update,
				}));
			object.checks = extractChecks(row.sql ?? "");
		}
		objects.set(`${type}:${row.name}`, object);
	}
	return { objects };
}

/**
 * Build the reference from the canonical file. Opens and closes a `:memory:`
 * database, so the caller's connection is untouched.
 */
export function buildCanonicalSchema(schemaSql: string): CanonicalSchema {
	const reference = new BetterSqlite3(":memory:");
	try {
		reference.exec(schemaSql);
		return inspectCanonical(reference);
	} finally {
		reference.close();
	}
}

/** Reference schemas, built once per process per distinct file contents. */
const cache = new Map<string, CanonicalSchema>();

/**
 * The reference for `schemaSql`, built once per process.
 *
 * `schema.sql` does not change at runtime. Keying on the file contents (not a
 * path) keeps the integration suite's deliberately older schemas correct.
 */
export function getCanonicalSchema(schemaSql: string): CanonicalSchema {
	const cached = cache.get(schemaSql);
	if (cached) return cached;
	const built = buildCanonicalSchema(schemaSql);
	cache.set(schemaSql, built);
	return built;
}

/** Compare a live database with the canonical shape. Deterministic order. */
export function diffCanonical(live: CanonicalSchema, canonical: CanonicalSchema): CanonicalDiff[] {
	const diffs: CanonicalDiff[] = [];
	const keys = [...canonical.objects.keys()].sort();

	for (const key of keys) {
		const expected = canonical.objects.get(key);
		if (!expected) continue;
		const actual = live.objects.get(key);

		if (!actual) {
			diffs.push({
				kind: MISSING_KIND[expected.type],
				object: key,
				detail: `${expected.name} is absent`,
				tolerated: false,
			});
			continue;
		}

		if (expected.type === "table") {
			diffTable(expected, actual, diffs);
			continue;
		}

		if (expected.sql !== actual.sql) {
			diffs.push({
				kind: "definition-changed",
				object: key,
				detail: `expected ${expected.sql}`,
				tolerated: false,
			});
		}
	}

	for (const key of [...live.objects.keys()].sort()) {
		if (canonical.objects.has(key)) continue;
		diffs.push({
			kind: "extra-object",
			object: key,
			detail: `${live.objects.get(key)?.name ?? key} is not in sqlite/schema.sql`,
			tolerated: true,
		});
	}

	return diffs;
}

function diffTable(expected: CanonicalObject, actual: CanonicalObject, diffs: CanonicalDiff[]): void {
	const expectedColumns = new Map((expected.columns ?? []).map((column) => [column.name, column]));
	const actualColumns = new Map((actual.columns ?? []).map((column) => [column.name, column]));

	for (const [name, column] of expectedColumns) {
		const found = actualColumns.get(name);
		if (!found) {
			diffs.push({
				kind: "missing-column",
				object: `${expected.type}:${expected.name}`,
				detail: `${expected.name}.${name} is absent`,
				tolerated: false,
			});
			continue;
		}
		if (
			found.type !== column.type ||
			found.notnull !== column.notnull ||
			found.pk !== column.pk ||
			(found.dflt ?? null) !== (column.dflt ?? null)
		) {
			diffs.push({
				kind: "column-changed",
				object: `${expected.type}:${expected.name}`,
				detail:
					`${expected.name}.${name} expected type=${column.type} notnull=${column.notnull} ` +
					`pk=${column.pk} default=${String(column.dflt)}; found type=${found.type} ` +
					`notnull=${found.notnull} pk=${found.pk} default=${String(found.dflt)}`,
				tolerated: false,
			});
		}
	}

	for (const name of actualColumns.keys()) {
		if (expectedColumns.has(name)) continue;
		diffs.push({
			kind: "extra-column",
			object: `${expected.type}:${expected.name}`,
			detail: `${expected.name}.${name} is not in sqlite/schema.sql`,
			tolerated: true,
		});
	}

	const actualChecks = new Set(actual.checks ?? []);
	for (const check of expected.checks ?? []) {
		if (actualChecks.has(check)) continue;
		diffs.push({
			kind: "missing-check",
			object: `${expected.type}:${expected.name}`,
			detail: check,
			tolerated: false,
		});
	}

	const actualForeignKeys = actual.foreignKeys ?? [];
	for (const foreignKey of expected.foreignKeys ?? []) {
		const match = actualForeignKeys.find(
			(candidate) =>
				candidate.table === foreignKey.table &&
				candidate.from === foreignKey.from &&
				candidate.to === foreignKey.to,
		);
		if (!match) {
			diffs.push({
				kind: "missing-foreign-key",
				object: `${expected.type}:${expected.name}`,
				detail: `${foreignKey.from} -> ${foreignKey.table}(${foreignKey.to})`,
				tolerated: false,
			});
			continue;
		}
		if (match.onDelete !== foreignKey.onDelete || match.onUpdate !== foreignKey.onUpdate) {
			diffs.push({
				kind: "foreign-key-changed",
				object: `${expected.type}:${expected.name}`,
				detail:
					`${foreignKey.from} -> ${foreignKey.table} expected ON DELETE ${foreignKey.onDelete} ` +
					`ON UPDATE ${foreignKey.onUpdate}; found ON DELETE ${match.onDelete} ` +
					`ON UPDATE ${match.onUpdate}`,
				tolerated: false,
			});
		}
	}
}
