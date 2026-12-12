// Run the synchronous SQLite and upload scans off the request thread.
import Database from "better-sqlite3";
import { existsSync, readdirSync, statSync } from "node:fs";
import { parentPort, workerData } from "node:worker_threads";

function countFiles(root) {
	if (!existsSync(root)) return 0;
	let count = 0;
	for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
		if (entry.isFile()) count += 1;
	}
	return count;
}


/**
 * Columns whose value is a stored upload filename.
 *
 * Read from the snapshot's own schema rather than hardcoded, because the set
 * grows whenever a collection gains an image field and a missed column would
 * make the coherence check silently under-count. Any TEXT column whose name is
 * `file`, ends in `_file`, or is one of the known image columns is counted when
 * its value looks like a stored filename (no separator, not a URL, has an
 * extension).
 *
 * The count is a *reference* count, not a row count: two rows can share a file,
 * so an exact match against the uploads tree is not expected. It is used the way
 * a backup check should use it — to catch an empty or wildly incomplete uploads
 * tree, and to distinguish "no uploads stored yet" from "uploads missing".
 */
function fileReferenceColumns(database) {
	const tables = database
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
		.all();
	const columns = [];
	const known = new Set(["file", "avatar", "image", "logo", "poster", "banner", "artwork", "photo"]);
	for (const table of tables) {
		const info = database.prepare(`PRAGMA table_info("${table.name.replace(/"/g, '""')}")`).all();
		for (const column of info) {
			if (!/TEXT/i.test(column.type || "")) continue;
			const lower = column.name.toLowerCase();
			if (known.has(lower) || lower.endsWith("_file")) {
				columns.push({ table: table.name, column: column.name });
			}
		}
	}
	return columns;
}

/**
 * How many rows in the snapshot reference a stored upload file.
 *
 * Best-effort by design: a column that does not exist in an older snapshot, or a
 * value that is not a filename, contributes nothing. The number is evidence in
 * the manifest, not a restore gate on its own — `checkCoherence` owns that.
 */
function countFileReferences(database) {
	let total = 0;
	for (const reference of fileReferenceColumns(database)) {
		// Identifiers come from the schema, not from user input, but quote them
		// anyway: a column named `"image"` would otherwise break the statement.
		const table = `"${reference.table.replace(/"/g, '""')}"`;
		const column = `"${reference.column.replace(/"/g, '""')}"`;
		try {
			const row = database
				.prepare(
					`SELECT COUNT(*) AS n FROM ${table}
					  WHERE ${column} IS NOT NULL
					    AND TRIM(${column}) <> ''
					    AND ${column} NOT LIKE '%/%'
					    AND ${column} NOT LIKE 'http%'
					    AND ${column} LIKE '%.%'`,
				)
				.get();
			total += row?.n ?? 0;
		} catch {
			// A column this build does not know how to read is not a backup failure.
		}
	}
	return total;
}

const { dbPath, snapshot, uploads } = workerData;
const source = new Database(dbPath, { readonly: true, fileMustExist: true });
try {
	source.pragma("busy_timeout = 5000");
	source.prepare("VACUUM INTO ?").run(snapshot);
} finally {
	source.close();
}

const copy = new Database(snapshot, { readonly: true, fileMustExist: true });
try {
	const integrity = copy.pragma("integrity_check", { simple: true });
	if (integrity !== "ok") throw new Error(`snapshot failed integrity_check: ${integrity}`);
	parentPort.postMessage({
		dbBytes: statSync(snapshot).size,
		schemaVersion: String(copy.pragma("user_version", { simple: true })),
		tables: copy.prepare("SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").pluck().get(),
		referencedFiles: countFileReferences(copy),
		uploadsEntry: existsSync(uploads) ? "uploads" : "",
		uploadFiles: countFiles(uploads),
	});
} finally {
	copy.close();
}
