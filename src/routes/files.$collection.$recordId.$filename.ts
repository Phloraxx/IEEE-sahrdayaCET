/**
 * `GET /files/{collection}/{recordId}/{filename}` — serve a stored file.
 *
 * Replaces the legacy backend's `/api/files/...`. The security model is the portal's:
 *
 *   1. **Collection allow-list.** Only the four public file collections are
 *      reachable here. Protected certificate artwork is *not* served by this
 *      route; it needs a capability check and lands in a later phase.
 *   2. **Filename is pinned to the row.** The requested filename must equal the
 *      value stored on the record, so guessing a path cannot reach a file that
 *      belongs to a different record.
 *   3. **Record visibility is re-checked.** A banner on a draft or deleted event
 *      is not served, even though the bytes exist on disk.
 *   4. **Path containment.** The resolved path must stay inside the uploads
 *      volume, so a crafted filename cannot escape it.
 *
 * Filenames are generated UUIDs at migration time, so they carry no personal
 * data and cannot collide.
 */

import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { extname, resolve } from "node:path";
import type { LoaderFunctionArgs } from "react-router";
import { query } from "@/lib/db.server";
import { getEnv } from "@/lib/env.server";
import { ResizeBusyError, resizeGate } from "@/server/http/resize-gate";
import { isSafeUploadSegment, resolveContainedUploadPath } from "@/server/uploads/paths";
import {
	bucketWidth,
	readVariantFile,
	resolveVariantPath,
	sweepVariantCacheSoon,
	variantFilenameFor,
	writeVariantOnce,
	type VariantFormat,
} from "@/server/uploads/variant-cache.server";

const NOT_FOUND = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/** Collection -> uploads subdirectory. Mirrors the migration's UPLOAD_DOMAIN. */
const PUBLIC_COLLECTIONS: Record<
	string,
	{ dir: string; table: string; columns: readonly string[] }
> = {
	events: { dir: "events", table: "events", columns: ["banner"] },
	// A society has two file columns that share one directory, so both are checked.
	societies: { dir: "societies", table: "societies", columns: ["logo", "banner"] },
	execom: { dir: "execom", table: "execom", columns: ["photo"] },
	// Avatars are public by design: they are the Google profile photos already
	// shown on the public execom and society pages, and the legacy backend served them
	// from a public file route too. The filename is a generated UUID and the
	// record id is not a secret, so this exposes nothing the directory does not.
	users: { dir: "users", table: "users", columns: ["avatar"] },
};

const CONTENT_TYPES: Record<string, string> = {
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".png": "image/png",
	".webp": "image/webp",
	".gif": "image/gif",
	".pdf": "application/pdf",
};

function notFound(): Response {
	return new Response("Not found", { status: 404, headers: NOT_FOUND });
}

/**
 * Is this record allowed to be served publicly?
 *
 * `societies` has two file columns (logo, banner) but one visibility rule, so
 * the check is on the record rather than the column.
 */
async function isPubliclyVisible(
	collection: string,
	recordId: string,
	filename: string,
): Promise<boolean> {
	const spec = PUBLIC_COLLECTIONS[collection];
	if (!spec) return false;

	// Column names come from the allow-list above, never from the request.
	const columnMatch = spec.columns.map((column) => `${column} = ?`).join(" OR ");
	const visibility =
		collection === "events"
			? "AND is_deleted = 0 AND status IN ('published', 'completed')"
			: collection === "societies"
				? "AND is_hidden = 0"
				: "";

	const result = await query<{ n: number }>(
		`SELECT count(*) AS n FROM ${spec.table}
		  WHERE id = ? AND (${columnMatch}) ${visibility}`,
		[recordId, ...spec.columns.map(() => filename)],
	);
	return (result.rows[0]?.n ?? 0) > 0;
}

/**
 * Widths the client is allowed to ask for. A poster is rendered between ~160px
 * (mobile grid) and ~720px (full-width artwork), so 2048 is already generous
 * and keeps a crafted `?w=60000` from burning CPU.
 */
const MIN_RESIZE_WIDTH = 16;
const MAX_RESIZE_WIDTH = 2048;

/** Formats sharp can re-encode. PDFs and unknown types are served untouched. */
const RESIZABLE = new Set([".jpg", ".jpeg", ".png", ".webp"]);

function parseWidth(raw: string | null): number | null {
	if (!raw) return null;
	if (!/^\d{1,5}$/.test(raw)) return null;
	const width = Number(raw);
	if (width < MIN_RESIZE_WIDTH || width > MAX_RESIZE_WIDTH) return null;
	return width;
}

/**
 * Re-encode one stored image at a requested width.
 *
 * Uploads arrive at whatever resolution the organiser had — one staging poster
 * is 5400x5400 and 3.9 MB while being displayed at 353px wide. Serving a
 * width-appropriate variant is the difference between a 9 MB and a ~1 MB
 * `/events` page. The original bytes stay the source of truth; this only ever
 * produces a derived response.
 */
/** The encoding a resize produces for this source + Accept, and its cache-key quality token. */
function resizeSpec(
	ext: string,
	acceptsWebp: boolean,
): { format: VariantFormat; quality: number; contentType: string } {
	if (acceptsWebp || ext === ".webp") return { format: "webp", quality: 78, contentType: "image/webp" };
	if (ext === ".png") return { format: "png", quality: 9, contentType: "image/png" };
	return { format: "jpeg", quality: 80, contentType: "image/jpeg" };
}

async function resizeImage(
	source: Buffer,
	ext: string,
	width: number,
	acceptsWebp: boolean,
): Promise<{ body: Buffer; contentType: string } | null> {
	const sharp = (await import("sharp")).default;
	const pipeline = sharp(source, { failOn: "none" }).rotate().resize({
		width,
		withoutEnlargement: true,
		fit: "inside",
	});
	const spec = resizeSpec(ext, acceptsWebp);

	if (spec.format === "webp") {
		return { body: await pipeline.webp({ quality: 78, effort: 4 }).toBuffer(), contentType: spec.contentType };
	}
	if (spec.format === "png") {
		return { body: await pipeline.png({ compressionLevel: 9 }).toBuffer(), contentType: spec.contentType };
	}
	return { body: await pipeline.jpeg({ quality: 80, mozjpeg: true }).toBuffer(), contentType: spec.contentType };
}

/**
 * Read a resolved upload without following a symlink planted after the path
 * check. `O_NOFOLLOW` plus `fstat` on the same descriptor means the bytes come
 * from the file that was validated, not from a path re-resolution.
 */
async function readUploadFile(filePath: string): Promise<Buffer | null> {
	let handle: Awaited<ReturnType<typeof open>> | null = null;
	try {
		handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
		const stat = await handle.stat();
		if (!stat.isFile()) return null;
		return await handle.readFile();
	} catch {
		return null;
	} finally {
		await handle?.close().catch(() => undefined);
	}
}

export async function loader({ params, request }: LoaderFunctionArgs) {
	const collection = String(params.collection ?? "");
	const recordId = String(params.recordId ?? "");
	const filename = String(params.filename ?? "");

	const spec = PUBLIC_COLLECTIONS[collection];
	if (!spec || !recordId || !filename) throw notFound();

	// Reject anything that is not a plain generated filename.
	if (!isSafeUploadSegment(recordId) || !isSafeUploadSegment(filename)) throw notFound();

	if (!(await isPubliclyVisible(collection, recordId, filename))) {
		throw notFound();
	}

	const uploadsDir = resolve(getEnv().UPLOADS_DIR);
	const filePath = resolveContainedUploadPath(uploadsDir, [spec.dir, recordId, filename]);
	const source = filePath ? await readUploadFile(filePath) : null;
	if (!source) throw notFound();

	const ext = extname(filename).toLowerCase();
	const contentType = CONTENT_TYPES[ext] ?? "application/octet-stream";

	const requestedWidth = parseWidth(new URL(request.url).searchParams.get("w"));
	const width = requestedWidth === null ? null : bucketWidth(requestedWidth);
	if (width && RESIZABLE.has(ext)) {
		const acceptsWebp = (request.headers.get("accept") ?? "").includes("image/webp");
		const enc = resizeSpec(ext, acceptsWebp);
		// Persisted variant (first generation writes it write-once; later
		// hits skip sharp and the gate entirely). Visibility was re-checked
		// above, so a cached variant is never served for an unpublished record.
		const variantPath = resolveVariantPath(
			uploadsDir,
			spec.dir,
			recordId,
			variantFilenameFor({ filename, width, format: enc.format, quality: enc.quality, source }),
		);
		const resizedHeaders = (contentTypeValue: string, length: number) => ({
			"Content-Type": contentTypeValue,
			"Content-Length": String(length),
			// Visibility is re-checked at the origin on every request, so
			// the edge may keep the bytes for an hour and the browser for
			// five minutes. Unpublishing a record therefore takes effect
			// within that window instead of a year.
			"Cache-Control": "public, max-age=300, s-maxage=3600",
			// The encoding depends on Accept, so a shared cache must key on it.
			Vary: "Accept",
			"X-Content-Type-Options": "nosniff",
		});
		if (variantPath) {
			const cached = await readVariantFile(variantPath);
			if (cached) {
				return new Response(new Uint8Array(cached), {
					headers: resizedHeaders(enc.contentType, cached.byteLength),
				});
			}
		}
		let release: (() => void) | null = null;
		try {
			release = await resizeGate.acquire();
		} catch (error) {
			if (!(error instanceof ResizeBusyError)) throw error;
			// The queue is full or the wait timed out. Failing fast protects the CPU
			// every other request shares; the browser can retry or use the original.
			return new Response("Image resizing is busy", {
				status: 429,
				headers: {
					"Content-Type": "text/plain; charset=utf-8",
					"Retry-After": "2",
					"Cache-Control": "no-store",
					"X-Content-Type-Options": "nosniff",
				},
			});
		}
		try {
			const resized = await resizeImage(source, ext, width, acceptsWebp);
			if (resized) {
				if (variantPath && (await writeVariantOnce(variantPath, resized.body))) {
					// A newly persisted variant may push the cache over its
					// byte cap; sweep opportunistically (throttled inside).
					sweepVariantCacheSoon(uploadsDir);
				}
				return new Response(new Uint8Array(resized.body), {
					headers: resizedHeaders(resized.contentType, resized.body.byteLength),
				});
			}
		} catch {
			// A corrupt or unreadable image must not 500 the page; fall through to
			// the original bytes, which is what the browser would have got anyway.
		} finally {
			release?.();
		}
	}

	const body = source;

	return new Response(new Uint8Array(body), {
		headers: {
			"Content-Type": contentType,
			"Content-Length": String(body.byteLength),
			// Filenames are generated UUIDs, but visibility can still change when
			// an event is unpublished or a society hidden. A short, revalidated
			// cache keeps the origin as the authority on who may see this file.
			"Cache-Control": "public, max-age=300, s-maxage=3600",
			"X-Content-Type-Options": "nosniff",
		},
	});
}
