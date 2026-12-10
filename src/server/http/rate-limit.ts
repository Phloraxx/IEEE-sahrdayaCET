/**
 * In-process token bucket.
 *
 * There is no rate limiting anywhere else, and the app runs as one Node process
 * behind Traefik, so a per-process bucket is the right size of fix: it stops a
 * single client from hammering `/auth/*`, the webhook or a write endpoint
 * without adding a dependency or a shared store.
 *
 * SINGLE-REPLICA ASSUMPTION (S-02): buckets live in this process's memory and
 * reset on restart. Limits are therefore per-replica — running a second
 * replica would multiply every limit by the replica count. The deployment is
 * pinned to one replica (Levelrail stop-first, `deploy.stop_first_default`);
 * do not scale out without first moving buckets to shared (SQLite) storage.
 *
 * Keyed on the client address Cloudflare already forwards (`CF-Connecting-IP`,
 * falling back to the *last* `X-Forwarded-For` hop) — but only when proxy
 * trust is explicitly configured (see `proxyTrustEnabled`). A request with no
 * usable key degrades to one shared bucket rather than no limit.
 */

interface Bucket {
	count: number;
	resetAt: number;
}

const buckets = new Map<string, Bucket>();

/** Drop expired buckets so the map cannot grow without bound. */
function sweep(now: number): void {
	if (buckets.size < 5_000) return;
	for (const [key, bucket] of buckets) {
		if (bucket.resetAt <= now) buckets.delete(key);
	}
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

/** True when the caller is inside the allowance. */
export function allow(key: string, rule: RateLimitRule, nowMs = Date.now()): boolean {
	sweep(nowMs);
	const bucket = buckets.get(key);
	if (!bucket || bucket.resetAt <= nowMs) {
		buckets.set(key, { count: 1, resetAt: nowMs + rule.windowMs });
		return true;
	}
	if (bucket.count >= rule.limit) return false;
	bucket.count += 1;
	return true;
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

/** Exported for tests. */
export const __testing = { buckets, reset: () => buckets.clear() };

/**
 * One-line boot description of the rate-limit posture (S-02), logged by the
 * server entry so the single-replica, per-process assumption and the proxy
 * trust state are visible in `docker logs` rather than implicit in env.
 */
export function describeRateLimitPosture(): string {
	return (
		`rate limits: per-process buckets (single-replica deployment only; ` +
		`limits multiply per replica), proxy headers ${proxyTrustEnabled() ? "trusted (TRUST_PROXY set)" : "NOT trusted (fail closed; set TRUST_PROXY=1 behind Cloudflare/Caddy)"}`
	);
}
