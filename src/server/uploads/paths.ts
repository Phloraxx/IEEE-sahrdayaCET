import { lstatSync, realpathSync, statSync } from "node:fs";
import { lstat, unlink } from "node:fs/promises";
import { join, resolve, sep } from "node:path";

/**
 * Strict filename / single-segment check for stored upload references.
 *
 * Stored filenames are untrusted input (a DB column or URL param must never be
 * trusted as a relative path). Only flat filenames with safe ASCII characters
 * and no `..` traversal sequence are allowed.
 */
export function isSafeUploadSegment(value: string): boolean {
	if (!value || value.length > 200) return false;
	if (value === "." || value === ".." || value.includes("..") || value.includes("/") || value.includes("\\") || value.includes("\0")) {
		return false;
	}
	return /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(value);
}

/**
 * Resolve a path under `baseDir` and prove containment without following symlinks.
 *
 * Checks both lexical resolution (`resolve` + `startsWith`) and existing
 * filesystem nodes (`lstat` + `realpath`) from `baseDir` down to the target so
 * neither `../` segments nor symlinks inside `uploads/` can escape `baseDir`.
 */
export function resolveContainedUploadPath(
	baseDir: string,
	segments: readonly string[],
): string | null {
	if (!segments.length || segments.some((segment) => !isSafeUploadSegment(segment))) {
		return null;
	}

	const base = resolve(baseDir);
	const target = resolve(join(base, ...segments));
	if (!target.startsWith(base + sep)) {
		return null;
	}

	let realBase = base;
	try {
		// The upload root itself may be a symlink (a host-volume mount is the
		// common case on this deployment). Only the root is allowed that
		// courtesy; nothing below it may be a link.
		realBase = realpathSync(base);
		if (!statSync(realBase).isDirectory()) return null;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") return null;
	}

	let current = base;
	for (const segment of segments) {
		current = join(current, segment);
		try {
			const stat = lstatSync(current);
			if (stat.isSymbolicLink()) return null;
			const realCurrent = realpathSync(current);
			if (!realCurrent.startsWith(realBase + sep)) return null;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") {
				// Remaining segments do not exist yet; parent chain so far is verified.
				break;
			}
			return null;
		}
	}

	return target;
}

/**
 * Safely remove a previously stored file inside `baseDir`.
 *
 * Refuses any malformed filename, traversal sequence, or symlink.
 */
export async function safeUnlinkUpload(
	baseDir: string,
	subdirs: readonly string[],
	filename: string,
): Promise<boolean> {
	const target = resolveContainedUploadPath(baseDir, [...subdirs, filename]);
	if (!target) return false;

	try {
		const stat = await lstat(target);
		if (stat.isSymbolicLink() || !stat.isFile()) return false;
		await unlink(target);
		return true;
	} catch {
		return false;
	}
}
