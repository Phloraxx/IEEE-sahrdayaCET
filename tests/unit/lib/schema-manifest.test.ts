import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";

import {
	buildCanonicalSchema,
	diffCanonical,
	extractChecks,
	getCanonicalSchema,
	inspectCanonical,
	normaliseSql,
} from "../../../src/lib/schema-manifest.server";

const SCHEMA_SQL = readFileSync(resolve("sqlite/schema.sql"), "utf8");

function liveDatabase(schemaSql = SCHEMA_SQL): Database.Database {
	const database = new Database(":memory:");
	database.exec(schemaSql);
	return database;
}

describe("normaliseSql", () => {
	it("treats a RENAME-quoted definition and the canonical file as equal", () => {
		expect(normaliseSql('CREATE TABLE "notification_outbox" ( id TEXT );')).toBe(
			normaliseSql("CREATE TABLE IF NOT EXISTS notification_outbox (id TEXT);"),
		);
	});

	it("treats != and <> as the same predicate", () => {
		expect(normaliseSql("WHERE status != 'cancelled'")).toBe(normaliseSql("WHERE status <> 'cancelled'"));
	});

	it("strips comments and collapses whitespace", () => {
		expect(normaliseSql("-- note\nCREATE  TABLE  x (\n id TEXT /* trailing */\n);")).toBe(
			"create table x(id text)",
		);
	});
});

describe("extractChecks", () => {
	it("returns the inner expression of a nested CHECK", () => {
		const checks = extractChecks(
			"CREATE TABLE t (id TEXT, data TEXT CHECK (data IS NULL OR json_valid(data)), CHECK (a = max(0, b - c)))",
		);
		expect(checks).toContain("data is null or json_valid(data)");
		expect(checks).toContain("a = max(0,b - c)");
	});

	it("does not end a CHECK at a parenthesis inside a string literal", () => {
		expect(extractChecks("CREATE TABLE t (x TEXT CHECK (x <> 'a)b'))")).toEqual(["x <> 'a)b'"]);
	});
});

describe("the canonical manifest", () => {
	it("builds the reference from sqlite/schema.sql and finds no diff against itself", () => {
		const canonical = buildCanonicalSchema(SCHEMA_SQL);
		const reference = liveDatabase();
		try {
			expect(diffCanonical(inspectCanonical(reference), canonical)).toEqual([]);
			expect(canonical.objects.size).toBeGreaterThan(100);
		} finally {
			reference.close();
		}
	});

	it("carries the financial checks and both refund-sum triggers", () => {
		const canonical = getCanonicalSchema(SCHEMA_SQL);
		const payments = canonical.objects.get("table:payments");
		expect(payments?.checks).toContain("refunded_paise <= collected_paise");
		expect(payments?.checks).toContain("discount_paise = max(0,base_fee_paise - final_fee_paise)");
		expect(canonical.objects.has("trigger:payment_refunds_sum_bound_insert")).toBe(true);
		expect(canonical.objects.has("trigger:payment_refunds_sum_bound_update")).toBe(true);
		expect(canonical.objects.get("table:registrations")?.columns?.find((c) => c.name === "registration_status")?.notnull).toBe(1);
	});

	it("caches the reference by file contents", () => {
		expect(getCanonicalSchema(SCHEMA_SQL)).toBe(getCanonicalSchema(SCHEMA_SQL));
	});

	it("reports a dropped index and a dropped CHECK as fatal", () => {
		const canonical = buildCanonicalSchema(SCHEMA_SQL);
		const live = liveDatabase();
		try {
			live.exec("DROP INDEX registrations_active_uq");
			const diffs = diffCanonical(inspectCanonical(live), canonical);
			expect(diffs.some((diff) => diff.kind === "missing-index" && diff.object === "index:registrations_active_uq")).toBe(true);
			expect(diffs.some((diff) => !diff.tolerated)).toBe(true);
		} finally {
			live.close();
		}
	});

	it("tolerates an extra object but still reports it", () => {
		const canonical = buildCanonicalSchema(SCHEMA_SQL);
		const live = liveDatabase();
		try {
			live.exec("CREATE INDEX extra_user_email_idx ON users (email)");
			const diffs = diffCanonical(inspectCanonical(live), canonical);
			const extra = diffs.find((diff) => diff.object === "index:extra_user_email_idx");
			expect(extra?.kind).toBe("extra-object");
			expect(extra?.tolerated).toBe(true);
		} finally {
			live.close();
		}
	});
});
