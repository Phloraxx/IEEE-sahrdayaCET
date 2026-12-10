import { afterEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	RATE_LIMITS,
	allow,
	createSqliteRateBucketStore,
	__testing as rateLimitTesting,
	type RateBucketStore,
} from "@/server/http/rate-limit";
import { readSchemaSql } from "@/lib/db-migrate.server";

/**
 * SQLite-backed rate buckets (schema v6) must preserve the in-memory
 * version's exact semantics: a window starts at the first hit, hits inside
 * it count up to the limit, a refused hit does not consume allowance, and
 * the first hit after `reset_at` opens a fresh window.
 */

const openDbs: Database.Database[] = [];
const tempDirs: string[] = [];

function memoryStore(): { store: RateBucketStore; db: Database.Database } {
	const db = new Database(":memory:");
	db.exec(readSchemaSql());
	openDbs.push(db);
	return { store: createSqliteRateBucketStore(db), db };
}

afterEach(() => {
	rateLimitTesting.useStore(undefined);
	while (openDbs.length) openDbs.pop()?.close();
	while (tempDirs.length) rmSync(tempDirs.pop() as string, { recursive: true, force: true });
});

describe("SQLite rate bucket store (temp DB)", () => {
	it("allows up to the limit inside the window, then refuses without consuming", () => {
		const { store } = memoryStore();
		const rule = { bucket: "auth", limit: 3, windowMs: 60_000 };
		expect(store.allow("auth:1.1.1.1", rule, 1000)).toBe(true);
		expect(store.allow("auth:1.1.1.1", rule, 1001)).toBe(true);
		expect(store.allow("auth:1.1.1.1", rule, 1002)).toBe(true);
		expect(store.allow("auth:1.1.1.1", rule, 1003)).toBe(false);
		expect(store.allow("auth:1.1.1.1", rule, 1004)).toBe(false);
		// The window started at the first hit (1000 + 60_000), not at a
		// wall-clock boundary: 60_999 is still inside, 61_000 opens anew.
		expect(store.allow("auth:1.1.1.1", rule, 60_999)).toBe(false);
		expect(store.allow("auth:1.1.1.1", rule, 61_000)).toBe(true);
		expect(store.allow("auth:1.1.1.1", rule, 61_001)).toBe(true);
	});

	it("keys buckets independently per client and per bucket name", () => {
		const { store } = memoryStore();
		expect(store.allow("a", { bucket: "auth", limit: 1, windowMs: 60_000 }, 1000)).toBe(true);
		expect(store.allow("a", { bucket: "auth", limit: 1, windowMs: 60_000 }, 1001)).toBe(false);
		expect(store.allow("b", { bucket: "auth", limit: 1, windowMs: 60_000 }, 1001)).toBe(true);
		// Same client key under a different bucket name is a different counter.
		expect(store.allow("a", { bucket: "coupon", limit: 1, windowMs: 60_000 }, 1001)).toBe(true);
		// A rule without a bucket name uses the empty bucket, keyed by the
		// caller's full key (the pre-v6 test shape).
		expect(store.allow("k", { limit: 1, windowMs: 60_000 }, 1000)).toBe(true);
		expect(store.allow("k", { limit: 1, windowMs: 60_000 }, 1001)).toBe(false);
	});

	it("enforces the shipped auth and coupon limits exactly", () => {
		const { store } = memoryStore();
		for (let i = 0; i < RATE_LIMITS.auth.limit; i += 1) {
			expect(store.allow("auth:9.9.9.9", RATE_LIMITS.auth, 5000)).toBe(true);
		}
		expect(store.allow("auth:9.9.9.9", RATE_LIMITS.auth, 5000)).toBe(false);

		const couponKey = "coupon:user-1:event-1";
		for (let i = 0; i < RATE_LIMITS.coupon.limit; i += 1) {
			expect(store.allow(couponKey, RATE_LIMITS.coupon, 5000)).toBe(true);
		}
		expect(store.allow(couponKey, RATE_LIMITS.coupon, 5000)).toBe(false);
		// Coupon window is 5 minutes from the first hit.
		expect(store.allow(couponKey, RATE_LIMITS.coupon, 5000 + RATE_LIMITS.coupon.windowMs - 1)).toBe(false);
		expect(store.allow(couponKey, RATE_LIMITS.coupon, 5000 + RATE_LIMITS.coupon.windowMs)).toBe(true);
	});

	it("prunes expired rows and keeps live ones", () => {
		const { store, db } = memoryStore();
		store.allow("old", { bucket: "auth", limit: 5, windowMs: 1000 }, 0);
		store.allow("new", { bucket: "auth", limit: 5, windowMs: 100_000 }, 0);
		expect(store.size()).toBe(2);
		expect(store.prune(1000)).toBe(1);
		expect(store.size()).toBe(1);
		expect(db.prepare("SELECT client_key FROM rate_buckets").all()).toEqual([{ client_key: "new" }]);
		// A pruned bucket starts a fresh window on its next hit.
		expect(store.allow("old", { bucket: "auth", limit: 1, windowMs: 1000 }, 2000)).toBe(true);
	});

	it("persists counts across a restart over the same file", () => {
		const dir = mkdtempSync(join(tmpdir(), "ieee-rate-buckets-"));
		tempDirs.push(dir);
		const path = join(dir, "portal.db");
		const rule = { bucket: "auth", limit: 2, windowMs: 60_000 };

		const first = new Database(path);
		first.pragma("journal_mode = WAL");
		first.exec(readSchemaSql());
		const store1 = createSqliteRateBucketStore(first);
		expect(store1.allow("auth:2.2.2.2", rule, 10_000)).toBe(true);
		first.close();

		// A brand-new store instance (the "restarted" process) over the same
		// file sees the count: one hit spent, one left, same window end.
		const second = new Database(path);
		openDbs.push(second);
		const store2 = createSqliteRateBucketStore(second);
		expect(store2.size()).toBe(1);
		expect(store2.allow("auth:2.2.2.2", rule, 10_001)).toBe(true);
		expect(store2.allow("auth:2.2.2.2", rule, 10_002)).toBe(false);
		expect(store2.allow("auth:2.2.2.2", rule, 70_000)).toBe(true);
	});

	it("reset() clears every bucket", () => {
		const { store } = memoryStore();
		store.allow("x", { bucket: "auth", limit: 1, windowMs: 60_000 }, 1000);
		expect(store.allow("x", { bucket: "auth", limit: 1, windowMs: 60_000 }, 1001)).toBe(false);
		store.reset();
		expect(store.size()).toBe(0);
		expect(store.allow("x", { bucket: "auth", limit: 1, windowMs: 60_000 }, 1002)).toBe(true);
	});
});

describe("module-level allow() with an injected store", () => {
	it("routes through the injected store and survives reset()", () => {
		const { store } = memoryStore();
		rateLimitTesting.useStore(store);
		const rule = { bucket: "write", limit: 2, windowMs: 60_000 };
		expect(allow("write:3.3.3.3", rule, 1000)).toBe(true);
		expect(allow("write:3.3.3.3", rule, 1001)).toBe(true);
		expect(allow("write:3.3.3.3", rule, 1002)).toBe(false);
		rateLimitTesting.reset();
		expect(allow("write:3.3.3.3", rule, 1003)).toBe(true);
	});
});
