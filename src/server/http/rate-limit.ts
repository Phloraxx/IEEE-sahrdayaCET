/**
 * In-process token bucket.
 *
 * There is no rate limiting anywhere else, and the app runs as one Node process
 * behind Traefik, so a per-process bucket is the right size of fix: it stops a
 * single client from hammering `/auth/*`, the webhook or a write endpoint
 * without adding a dependency or a shared store.
 *
 * Keyed on the client address Cloudflare already forwards (`CF-Connecting-IP`,
 * falling back to the first `X-Forwarded-For` hop). A request with neither is
 * keyed on a constant, which degrades to one shared bucket rather than no limit.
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
 * Derive a client identifier from trusted proxy headers.
 *
 * Behind Cloudflare + Levelrail Caddy, `CF-Connecting-IP` is set by Cloudflare
 * and Caddy appends the peer IP as the *last* hop of `X-Forwarded-For` (taking
 * the first entry would let a caller spoof an arbitrary prefix). Set
 * `TRUST_PROXY=0` to ignore forwarded headers when exposed directly.
 */
export function clientKey(request: Request): string {
	const trustProxy = String(process.env.TRUST_PROXY ?? "1").trim().toLowerCase();
	if (trustProxy === "0" || trustProxy === "false" || trustProxy === "off") {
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
	if (pathname === "/api/tickets/lookup" || pathname.startsWith("/api/certificates/verify")) {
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
