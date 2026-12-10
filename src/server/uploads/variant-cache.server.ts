/**
 * On-disk cache for sharp resize variants (§6.1 of the perf audit).
 *
 * `GET /files/…?w=` used to re-encode with sharp on every origin hit. The
 * first generation of a variant is now persisted write-once under
 * `<uploads>/<collection-dir>/<record-id>/variants/` and served from disk
 * afterwards; the resize gate stays as the backstop for first generations.
 *
 * Key safety: the variant filename is derived, never taken from the request
 * verbatim — the source stem is basename-sanitised, width/format/quality are
 * fixed tokens from server-side constants, and a content hash of the source
 * bytes separates variants if a source file is ever replaced in place. The
 * resolved path must pass the same containment check as the source upload
 * (`resolveContainedUploadPath`), so a traversal segment or a symlinked
 * `variants/` directory yields `null` and the caller falls back to encoding
 * (or the original) rather than following it.
 *
 * Write-once: bytes are written to a unique temp file in the same directory
 * and hard-linked into place; `link` fails if the destination already
 * exists, so concurrent first generations publish exactly one complete
 * file and readers never observe a partial variant.
 *
 * Bounds (the first version of this cache was unbounded — growth risk):
 *  1. Width bucketing. `?w=` accepts any integer in [16, 2048], so an
 *     anonymous caller could mint ~2,033 distinct widths per source image
 *     and persist each forever. Requested widths now snap up to the ladder
 *     the site itself offers (64px blur + the five srcset widths + 2048),
 *     so one source can ever produce at most 7 widths × 2 encodings.
 *  2. A global byte cap. `sweepVariantCache` (512 MiB default,
 *     `VARIANT_CACHE_MAX_BYTES` overrides) evicts least-recently-accessed
 *     variants until the persisted total is within cap. Reads refresh
 *     atime on the open handle, so hot variants are evicted last. The
 *     sweep is triggered (throttled to 1/min) after a first generation
 *     publishes, and only ever unlinks regular files whose names match
 *     the derived variant pattern inside a contained `variants/` dir —
 *     symlinks and non-variant files are skipped, never followed.
 */

import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, mkdir, open, readdir, unlink } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { isSafeUploadSegment, resolveContainedUploadPath } from "./paths";

export type VariantFormat = "webp" | "png" | "jpeg";

/** Width ladder every `?w=` request snaps up to (see header). */
export const VARIANT_WIDTHS = [64, 320, 480, 640, 960, 1280, 2048] as const;

/**
 * Snap a requested width up to the next ladder rung. Pure and total for
 * positive widths; the ladder max (2048) is also the route's own cap.
 */
export function bucketWidth(width: number): number {
	for (const rung of VARIANT_WIDTHS) {
		if (width <= rung) return rung;
	}
	return VARIANT_WIDTHS[VARIANT_WIDTHS.length - 1] as number;
}

const FORMAT_EXT: Record<VariantFormat, string> = {
	webp: "webp",
	png: "png",
	jpeg: "jpg",
};

/**
 * Derive the (safe) variant filename for one source + width + format +
 * quality. Pure and total: hostile source names are sanitised to a stem
 * that contains no separators and does not start with a dot.
 */
export function variantFilenameFor(input: {
	filename: string;
	width: number;
	format: VariantFormat;
	quality: number;
	source: Buffer;
}): string {
	const rawStem = basename(input.filename.replaceAll("\\", "/")).replace(/.[^.]*$/, "");
	const stem = rawStem.replaceAll(/[^A-Za-z0-9._-]/g, "-").replace(/^\.+/, "") || "image";
	const hash = createHash("sha256").update(input.source).digest("hex").slice(0, 32);
	const ext = FORMAT_EXT[input.format];
	const candidate = `${stem}-${input.width}w-${input.format}${input.quality}-${hash}.${ext}`;
	if (isSafeUploadSegment(candidate) && candidate.length <= 120) return candidate;
	// Stem too long to stay a safe segment: the hash alone still keys it.
	return `${input.width}w-${input.format}${input.quality}-${hash}.${ext}`;
}

/**
 * Resolve the on-disk path for a variant, or `null` when any segment is
 * unsafe or anything on the path escapes the uploads root (symlinks
 * included). The final segment must also be a safe upload segment.
 */
export function resolveVariantPath(
	uploadsDir: string,
	dir: string,
	recordId: string,
	variantFilename: string,
): string | null {
	if (!isSafeUploadSegment(variantFilename)) return null;
	return resolveContainedUploadPath(uploadsDir, [dir, recordId, "variants", variantFilename]);
}

/** Read a persisted variant without following a symlink planted at the path. */
export async function readVariantFile(filePath: string): Promise<Buffer | null> {
	let handle: Awaited<ReturnType<typeof open>> | null = null;
	try {
		handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
		const stat = await handle.stat();
		if (!stat.isFile() || stat.size === 0) return null;
		const body = await handle.readFile();
		// Refresh atime on the already-validated handle so the eviction
		// sweep treats this variant as recently used. Best-effort: a failed
		// utimes only risks an earlier eviction, never a wrong serve.
		try {
			const now = new Date();
			await handle.utimes(now, now);
		} catch {
			/* ignore */
		}
		return body;
	} catch {
		return null;
	} finally {
		await handle?.close().catch(() => undefined);
	}
}

/**
 * Persist a variant write-once. Returns true when this call published the
 * file, false when it already existed (or could not be published safely —
 * the caller still has the in-memory bytes to serve).
 */
export async function writeVariantOnce(filePath: string, body: Buffer): Promise<boolean> {
	const dir = dirname(filePath);
	const tmpName = `.tmp-${randomUUID()}`;
	try {
		await mkdir(dir, { recursive: true });
	} catch {
		return false;
	}
	const tmpPath = `${dir}/${tmpName}`;
	let handle: Awaited<ReturnType<typeof open>> | null = null;
	try {
		handle = await open(tmpPath, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o644);
		await handle.writeFile(body);
		await handle.close();
		handle = null;
		await link(tmpPath, filePath);
		return true;
	} catch {
		return false;
	} finally {
		await handle?.close().catch(() => undefined);
		await unlink(tmpPath).catch(() => undefined);
	}
}

/** Output extension a variant format is stored/served as. */
export function variantExtension(format: VariantFormat): string {
	return FORMAT_EXT[format];
}

// ---------------------------------------------------------------------------
// Bounded growth: global byte cap with least-recently-accessed eviction
// ---------------------------------------------------------------------------

/** Collection dirs the public file route serves from (mirrors the route). */
const COLLECTION_DIRS = ["events", "societies", "execom", "users"] as const;

const DEFAULT_MAX_BYTES = 512 * 1024 * 1024;
const SWEEP_MIN_INTERVAL_MS = 60_000;

/** Names `variantFilenameFor` can mint: `<stem>-<w>w-<fmt><q>-<hash32>.<ext>`. */
const VARIANT_NAME = /(?:^|-)(\d+)w-(?:webp|png|jpeg)\d+-[0-9a-f]{32}\.(?:webp|png|jpg)$/;

function variantCacheMaxBytes(override?: number): number {
	if (override !== undefined) return override;
	const parsed = Number(process.env.VARIANT_CACHE_MAX_BYTES);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_BYTES;
}

interface VariantEntry {
	path: string;
	size: number;
	atimeMs: number;
}

/**
 * Evict persisted variants until their total size is within the cap.
 * Best-effort and total: unreadable dirs, vanished files and racing
 * sweeps are skipped, never thrown. Only regular files matching the
 * derived variant pattern inside a contained, non-symlinked `variants/`
 * directory are ever unlinked; source uploads and anything else on the
 * volume are untouched. A reader holding an open handle keeps its bytes
 * (POSIX unlink semantics); a later reader simply regenerates.
 */
export async function sweepVariantCache(
	uploadsDir: string,
	options?: { maxBytes?: number },
): Promise<{ evicted: number; bytesAfter: number; scanned: number }> {
	const maxBytes = variantCacheMaxBytes(options?.maxBytes);
	const entries: VariantEntry[] = [];
	let total = 0;
	try {
		for (const dir of COLLECTION_DIRS) {
			const collectionPath = resolveContainedUploadPath(uploadsDir, [dir]);
			if (!collectionPath) continue;
			let recordNames: string[];
			try {
				recordNames = await readdir(collectionPath);
			} catch {
				continue;
			}
			for (const recordId of recordNames) {
				if (!isSafeUploadSegment(recordId)) continue;
				const recordPath = resolveContainedUploadPath(uploadsDir, [dir, recordId]);
				if (!recordPath) continue;
				try {
					const stat = await lstat(recordPath);
					if (!stat.isDirectory() || stat.isSymbolicLink()) continue;
				} catch {
					continue;
				}
				const variantsPath = resolveContainedUploadPath(uploadsDir, [dir, recordId, "variants"]);
				if (!variantsPath) continue;
				try {
					const stat = await lstat(variantsPath);
					if (!stat.isDirectory() || stat.isSymbolicLink()) continue;
				} catch {
					continue;
				}
				let names: string[];
				try {
					names = await readdir(variantsPath);
				} catch {
					continue;
				}
				for (const name of names) {
					if (!VARIANT_NAME.test(name) || !isSafeUploadSegment(name)) continue;
					const path = resolveVariantPath(uploadsDir, dir, recordId, name);
					if (!path) continue;
					try {
						const stat = await lstat(path);
						if (!stat.isFile() || stat.isSymbolicLink()) continue;
						entries.push({ path, size: stat.size, atimeMs: stat.atimeMs });
						total += stat.size;
					} catch {
						/* vanished mid-sweep; not ours to chase */
					}
				}
			}
		}
	} catch {
		/* best-effort maintenance */
	}

	let evicted = 0;
	if (total > maxBytes) {
		// Least-recently-accessed first; the just-written variant has the
		// newest atime and is evicted last. Reads refresh atime, so hot
		// variants survive at the expense of cold ones.
		entries.sort((a, b) => a.atimeMs - b.atimeMs);
		for (const entry of entries) {
			if (total <= maxBytes) break;
			try {
				await unlink(entry.path);
				total -= entry.size;
				evicted += 1;
			} catch {
				/* already gone (racing sweep/reader replacement) */
			}
		}
	}
	return { evicted, bytesAfter: total, scanned: entries.length };
}

let lastSweepAt = 0;

/**
 * Fire-and-forget sweep trigger for the write path, throttled so a burst
 * of first generations pays at most one directory walk per minute. The
 * cap is therefore soft by at most one minute of variant writes between
 * sweeps (bounded by the resize gate's throughput), never unbounded.
 */
export function sweepVariantCacheSoon(uploadsDir: string): void {
	const now = Date.now();
	if (now - lastSweepAt < SWEEP_MIN_INTERVAL_MS) return;
	lastSweepAt = now;
	void sweepVariantCache(uploadsDir).catch(() => undefined);
}
