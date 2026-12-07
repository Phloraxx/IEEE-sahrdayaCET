/**
 * Rendered certificate cache.
 *
 * `/c/:token/certificate.png|pdf` are public, and each render runs `sharp`
 * dozens of times (the name-fit loop) plus a full-canvas composite at
 * `compressionLevel: 9`. Nothing was cached, so one shared link was an
 * unauthenticated CPU amplifier.
 *
 * Keyed on the certificate's `credential_id` **and** the template's
 * `content_hash`, so republishing a template invalidates its renders without a
 * manual flush. Bounded, because a certificate set can grow.
 */

const MAX_ENTRIES = 200;
/**
 * Absolute bytes the cache may hold.
 *
 * 200 entries of a ~2.2 MB PNG is ~440 MB, which alone would dominate a 1 GiB
 * container. This cap keeps the cache useful without competing with a render.
 */
const MAX_BYTES = 128 * 1024 * 1024;
const cache = new Map<string, Buffer>();
let cachedBytes = 0;

export function cacheKey(credentialId: string, contentHash: string, format: "png" | "pdf"): string {
	return `${credentialId}:${contentHash}:${format}`;
}

export function read(key: string): Buffer | undefined {
	const hit = cache.get(key);
	if (!hit) return undefined;
	// Refresh insertion order so the map behaves as an LRU.
	cache.delete(key);
	cache.set(key, hit);
	return hit;
}

export function write(key: string, value: Buffer): Buffer {
	const existing = cache.get(key);
	if (existing) {
		cachedBytes -= existing.length;
		cache.delete(key);
	}
	// A single render larger than the budget is returned but not retained:
	// caching it would evict everything and still overshoot.
	if (value.length > MAX_BYTES) return value;
	while (
		cache.size > 0 &&
		(cache.size >= MAX_ENTRIES || cachedBytes + value.length > MAX_BYTES)
	) {
		const oldest = cache.keys().next().value;
		if (!oldest) break;
		const evicted = cache.get(oldest);
		cache.delete(oldest);
		cachedBytes -= evicted?.length ?? 0;
	}
	cache.set(key, value);
	cachedBytes += value.length;
	return value;
}

/** Exported for tests. */
export const __testing = { cache, MAX_ENTRIES, MAX_BYTES, cachedBytes: () => cachedBytes };
