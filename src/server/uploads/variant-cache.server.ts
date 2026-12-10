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
 */

import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, mkdir, open, unlink } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { isSafeUploadSegment, resolveContainedUploadPath } from "./paths";

export type VariantFormat = "webp" | "png" | "jpeg";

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
		return await handle.readFile();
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
