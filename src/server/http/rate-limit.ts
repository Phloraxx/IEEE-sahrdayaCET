/**
 * SQLite-backed fixed-window rate limiting (schema v6).
 *
 * There is no rate limiting anywhere else, and the app runs as one Node
 * process behind Traefik. Buckets were an in-process `Map` until v6; they are
 * now rows in `rate_buckets` on the application database, so counts survive
 * a restart and are not silently reset by one.
 *
 * Semantics are preserved exactly from the in-memory version: a window
 * starts at the first hit after the previous window expired
 * (`reset_at = firstHit + windowMs`), hits inside the window count up to
 * `rule.limit`, a refused hit does not consume allowance, and the first hit
 * at or after `reset_at` opens a fresh window and is allowed. The bucket
 * name is `rule.bucket` (empty when a rule has none); the client key is the
 * caller's full key string, which root middleware already prefixes with the
 * bucket name — redundant, but it keeps keying identical to the Map era.
 *
 * DB-DOWN POLICY — fail closed, no memory fallback. App boot already
 * requires the database (`prepareDatabaseOnBoot` exits the process on a
 * refusal in production), so a request is only ever served with the DB up.
 * If the DB becomes unavailable mid-flight, `allow()` throws the startup
 * refusal instead of degrading to per-process counters: a silent in-memory
 * fallback would reset every limit on exactly the errors an attacker would
 * try to induce, and would create a second semantics to reason about. The
 * cost is a 500 on the rate-limited path rather than an unlimited one.
 *
 * Keyed on the client address Cloudflare already forwards (`CF-Connecting-IP`,
 * falling back to the *last* `X-Forwarded-For` hop) — but only when proxy
 * trust is explicitly configured (see `proxyTrustEnabled`). A request with no
 * usable key degrades to one shared bucket rather than no limit.
 */

import type DatabaseType from "better-sqlite3";
import { getDatabaseSync } from "@/lib/db.server";

interface Bucket {
	count: number;
	reset_at_ms: number;
}

/** A synchronous fixed-window counter store. */
export interface RateBucketStore {
	allow(key: string, rule: RateLimitRule, nowMs?: number): boolean;
	/** Delete rows whose window has expired at `nowMs`. Returns rows deleted. */
	prune(nowMs: number): number;
	reset(): void;
	size(): number;
}

/** How often `allow()` opportunistically prunes expired rows (ms). */
const PRUNE_INTERVAL_MS = 60_000;

/**
 * A bucket store on an open better-sqlite3 connection. The table must
 * already exist (the app DB is migrated to v6 at boot; tests apply
 * `sqlite/schema.sql` to their temp DB) — preparing statements here fails
 * fast if it does not, which is the desired behaviour for a mis-opened DB.
 *
 * All statements are synchronous on the one connection, so the
 * read-check-write sequence in `allow()` cannot interleave with another
 * request in this process.
 */
export function createSqliteRateBucketStore(db: DatabaseType.Database): RateBucketStore {
	const select = db.prepare("SELECT count, reset_at_ms FROM rate_buckets WHERE bucket = ? AND client_key = ?");
	const openWindow = db.prepare(
		`INSERT INTO rate_buckets (bucket, client_key, count, reset_at_ms) VALUES (?, ?, 1, ?)
		 ON CONFLICT (bucket, client_key)
		 DO UPDATE SET count = 1, reset_at_ms = excluded.reset_at_ms`,
	);
	const increment = db.prepare(
		"UPDATE rate_buckets SET count = count + 1 WHERE bucket = ? AND client_key = ?",
	);
	const removeExpired = db.prepare("DELETE FROM rate_buckets WHERE reset_at_ms <= ?");
	const clearAll = db.prepare("DELETE FROM rate_buckets");
	const countAll = db.prepare("SELECT count(*) AS n FROM rate_buckets");

	let lastPruneMs = Number.NEGATIVE_INFINITY;

	const store: RateBucketStore = {
		allow(key, rule, nowMs = Date.now()) {
			if (nowMs - lastPruneMs >= PRUNE_INTERVAL_MS) {
				store.prune(nowMs);
			}
			const bucket = rule.bucket ?? "";
			const row = select.get(bucket, key) as Bucket | undefined;
			if (!row || row.reset_at_ms <= nowMs) {
				openWindow.run(bucket, key, nowMs + rule.windowMs);
				return true;
			}
			if (row.count >= rule.limit) return false;
			increment.run(bucket, key);
			return true;
		},
		prune(nowMs) {
			lastPruneMs = nowMs;
			return removeExpired.run(nowMs).changes;
		},
		reset() {
			clearAll.run();
		},
		size() {
			return (countAll.get() as { n: number }).n;
		},
	};
	return store;
}

export interface RateLimitRule {
	/** Bucket name so rules with equal limits do not share counters. */
	bucket?: string;
	/** Requests allowed per window. */
	limit: number;
	/** Window length in milliseconds. */
	windowMs: number;
}

export const RATE_LIMITS = {
	auth: { bucket: "auth", limit: 20, windowMs: 60_000 },
	webhook: { bucket: "webhook", limit: 120, windowMs: 60_000 },
	write: { bucket: "write", limit: 120, windowMs: 60_000 },
	coupon: { bucket: "coupon", limit: 10, windowMs: 300_000 },
	lookup: { bucket: "lookup", limit: 60, windowMs: 60_000 },
	/** Certificate rendering is CPU-heavy and public; keep it modest. */
	render: { bucket: "render", limit: 30, windowMs: 60_000 },
	/**
	 * Image resizing is CPU-heavy too, and `?w=` creates a new URL per width.
	 * A page with ~10 poster images costs ~10 of these; the allowance leaves room
	 * for several page views a minute while stopping a sustained grind.
	 */
	resize: { bucket: "resize", limit: 90, windowMs: 60_000 },
} satisfies Record<string, RateLimitRule>;

/**
 * Whether forwarded proxy headers (`CF-Connecting-IP`, `X-Forwarded-For`)
 * may be trusted for the rate-limit client key. Explicit opt-in only:
 * unset (or `0`/`false`/`off`) means NOT trusted in every environment,
 * including production — fail closed. A deployment behind Cloudflare/Caddy
 * must set `TRUST_PROXY=1` deliberately; an origin accidentally reachable
 * directly then cannot rotate a spoofed `CF-Connecting-IP` per request to
 * escape the auth/coupon/lookup buckets (S-02).
 */
export function proxyTrustEnabled(): boolean {
	const value = String(process.env.TRUST_PROXY ?? "").trim().toLowerCase();
	return value === "1" || value === "true" || value === "on" || value === "yes";
}

/**
 * Derive a client identifier from trusted proxy headers.
 *
 * Behind Cloudflare + Levelrail Caddy, `CF-Connecting-IP` is set by Cloudflare
 * and Caddy appends the peer IP as the *last* hop of `X-Forwarded-For` (taking
 * the first entry would let a caller spoof an arbitrary prefix). Forwarded
 * headers are honoured only when `proxyTrustEnabled()` — see above.
 */
export function clientKey(request: Request): string {
	if (!proxyTrustEnabled()) {
		return "direct";
	}
	const cfIp = request.headers.get("CF-Connecting-IP")?.trim();
	if (cfIp) return cfIp;
	const xff = request.headers.get("X-Forwarded-For");
	if (xff) {
		const hops = xff
			.split(",")
			.map((hop) => hop.trim())
			.filter(Boolean);
		const lastHop = hops[hops.length - 1];
		if (lastHop) return lastHop;
	}
	return "unknown";
}

/**
 * The store `allow()` uses: an injected one (tests) or one built on the
 * shared application database. The cache is keyed on the connection object
 * so a `closeDatabase()` + reopen (tests switching files) cannot leave
 * prepared statements bound to a closed connection.
 */
let injectedStore: RateBucketStore | undefined;
let defaultCache: { db: DatabaseType.Database; store: RateBucketStore } | undefined;

function resolveStore(): RateBucketStore {
	if (injectedStore) return injectedStore;
	const db = getDatabaseSync();
	if (!defaultCache || defaultCache.db !== db) {
		defaultCache = { db, store: createSqliteRateBucketStore(db) };
	}
	return defaultCache.store;
}

/**
 * True when the caller is inside the allowance.
 *
 * Throws when the database is unavailable — see the DB-down policy at the
 * top of this module. There is deliberately no in-memory fallback.
 */
export function allow(key: string, rule: RateLimitRule, nowMs = Date.now()): boolean {
	return resolveStore().allow(key, rule, nowMs);
}

/** Which rule (if any) applies to this request. */
export function ruleFor(request: Request): RateLimitRule | null {
	const url = new URL(request.url);
	const { pathname } = url;
	const method = request.method.toUpperCase();
	if (pathname.startsWith("/auth/")) return RATE_LIMITS.auth;
	if (pathname === "/api/webhooks/paygate") return RATE_LIMITS.webhook;
	if (pathname.startsWith("/c/") && /\.(png|pdf)$/.test(pathname)) return RATE_LIMITS.render;
	if (pathname.startsWith("/api/certificates/verify")) {
		return RATE_LIMITS.lookup;
	}
	if (pathname === "/verify" && url.searchParams.has("id")) {
		return RATE_LIMITS.lookup;
	}
	if (pathname.startsWith("/files/") && url.searchParams.has("w")) return RATE_LIMITS.resize;
	if (pathname.startsWith("/api/") && method !== "GET" && method !== "HEAD") {
		return RATE_LIMITS.write;
	}
	return null;
}

/**
 * Exported for tests. `useStore` injects a store over a temp DB (pass
 * `undefined` to restore the application store); `reset` clears whichever
 * store is active without forcing the application DB open — a test that
 * has not resolved a store yet resets nothing.
 */
export const __testing = {
	useStore(store: RateBucketStore | undefined): void {
		injectedStore = store;
	},
	reset: () => {
		if (injectedStore) injectedStore.reset();
		else defaultCache?.store.reset();
	},
};

/**
 * One-line boot description of the rate-limit posture (S-02), logged by the
 * server entry so the backed-store and proxy-trust state are visible in
 * `docker logs` rather than implicit in env.
 */
export function describeRateLimitPosture(): string {
	return (
		`rate limits: SQLite-backed buckets (rate_buckets, schema v6; counts survive restart), ` +
		`DB-down fails closed (no in-memory fallback), proxy headers ${proxyTrustEnabled() ? "trusted (TRUST_PROXY set)" : "NOT trusted (fail closed; set TRUST_PROXY=1 behind Cloudflare/Caddy)"}`
	);
}
