import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	bucketWidth,
	readVariantFile,
	resolveVariantPath,
	sweepVariantCache,
	variantFilenameFor,
	writeVariantOnce,
} from "@/server/uploads/variant-cache.server";
import { isSafeUploadSegment } from "@/server/uploads/paths";

describe("resize variant disk cache", () => {
	let rootDir = "";
	let uploadsDir = "";

	beforeAll(() => {
		rootDir = mkdtempSync(join(tmpdir(), "ieee-variants-"));
		uploadsDir = join(rootDir, "uploads");
	});

	afterAll(() => rmSync(rootDir, { recursive: true, force: true }));

	const source = Buffer.from("fake-source-bytes");

	it("keys variants by source content, width, format and quality", () => {
		const base = variantFilenameFor({ filename: "poster.png", width: 320, format: "webp", quality: 78, source });
		expect(base).toMatch(/^poster-320w-webp78-[0-9a-f]+\.webp$/);
		expect(variantFilenameFor({ filename: "poster.png", width: 480, format: "webp", quality: 78, source })).not.toBe(base);
		expect(variantFilenameFor({ filename: "poster.png", width: 320, format: "jpeg", quality: 80, source })).not.toBe(base);
		expect(variantFilenameFor({ filename: "poster.png", width: 320, format: "webp", quality: 90, source })).not.toBe(base);
		expect(variantFilenameFor({ filename: "poster.png", width: 320, format: "webp", quality: 78, source: Buffer.from("other") })).not.toBe(base);
		expect(isSafeUploadSegment(base)).toBe(true);
	});

	it("sanitizes hostile filenames into a safe variant name", () => {
		for (const hostile of ["../../etc/passwd.png", "..\\evil.png", "/abs/path.png", "a/b/c.jpg", ".hidden.png"]) {
			const name = variantFilenameFor({ filename: hostile, width: 320, format: "webp", quality: 78, source });
			expect(isSafeUploadSegment(name)).toBe(true);
			expect(name).not.toContain("/");
			expect(name).not.toContain("\\");
			expect(name.startsWith(".")).toBe(false);
		}
	});

	it("resolves variant paths inside uploads and refuses traversal", () => {
		const ok = resolveVariantPath(uploadsDir, "events", "rec-1", "poster-320w-webp78-deadbeef.webp");
		expect(ok).toBe(join(uploadsDir, "events", "rec-1", "variants", "poster-320w-webp78-deadbeef.webp"));
		expect(resolveVariantPath(uploadsDir, "events", "../escape", "x.webp")).toBeNull();
		expect(resolveVariantPath(uploadsDir, "../escape", "rec-1", "x.webp")).toBeNull();
		expect(resolveVariantPath(uploadsDir, "events", "rec-1", "../../evil.webp")).toBeNull();
		expect(resolveVariantPath(uploadsDir, "events", "rec-1", ".hidden.webp")).toBeNull();
	});

	it("writes once: a second generation never overwrites the persisted variant", async () => {
		const name = variantFilenameFor({ filename: "poster.png", width: 320, format: "webp", quality: 78, source });
		const path = resolveVariantPath(uploadsDir, "events", "rec-1", name);
		expect(path).not.toBeNull();
		await expect(writeVariantOnce(path!, Buffer.from("first"))).resolves.toBe(true);
		await expect(writeVariantOnce(path!, Buffer.from("second"))).resolves.toBe(false);
		expect(readFileSync(path!, "utf8")).toBe("first");
		await expect(readVariantFile(path!)).resolves.toEqual(Buffer.from("first"));
		expect(existsSync(path!)).toBe(true);
	});

	it("refuses to write through a symlinked variants directory", async () => {
		const outside = join(rootDir, "outside");
		const recDir = join(uploadsDir, "events", "rec-2");
		const { mkdirSync } = await import("node:fs");
		mkdirSync(recDir, { recursive: true });
		mkdirSync(outside, { recursive: true });
		symlinkSync(outside, join(recDir, "variants"));
		const name = variantFilenameFor({ filename: "poster.png", width: 320, format: "webp", quality: 78, source });
		expect(resolveVariantPath(uploadsDir, "events", "rec-2", name)).toBeNull();
	});

	it("buckets arbitrary request widths onto the offered ladder", () => {
		// srcset offers 320..1280 plus the 64px blur; anything between rungs
		// snaps UP to the next rung so at most 7 widths per source can ever
		// mint a persisted variant (was: any integer 16..2048).
		expect(bucketWidth(16)).toBe(64);
		expect(bucketWidth(64)).toBe(64);
		expect(bucketWidth(65)).toBe(320);
		expect(bucketWidth(319)).toBe(320);
		expect(bucketWidth(320)).toBe(320);
		expect(bucketWidth(321)).toBe(480);
		expect(bucketWidth(1280)).toBe(1280);
		expect(bucketWidth(1281)).toBe(2048);
		expect(bucketWidth(2048)).toBe(2048);
	});

	it("sweep evicts oldest-accessed variants over the byte cap and nothing else", async () => {
		const dir = join(uploadsDir, "events", "rec-sweep", "variants");
		mkdirSync(dir, { recursive: true });
		const oldName = variantFilenameFor({ filename: "a.png", width: 320, format: "webp", quality: 78, source: Buffer.from("old") });
		const midName = variantFilenameFor({ filename: "a.png", width: 480, format: "webp", quality: 78, source: Buffer.from("mid") });
		const newName = variantFilenameFor({ filename: "a.png", width: 640, format: "webp", quality: 78, source: Buffer.from("new") });
		for (const name of [oldName, midName, newName]) writeFileSync(join(dir, name), Buffer.alloc(100));
		// A non-variant file in the same directory must survive, as must a
		// symlinked "variant" (and its target outside uploads).
		writeFileSync(join(dir, "notes.txt"), "keep me");
		const outsideFile = join(rootDir, "outside-target.bin");
		writeFileSync(outsideFile, Buffer.alloc(100));
		symlinkSync(outsideFile, join(dir, "link-320w-webp78-0123456789abcdef0123456789abcdef.webp"));
		const day = 24 * 60 * 60 * 1000;
		const now = Date.now();
		utimesSync(join(dir, oldName), new Date(now - 3 * day), new Date(now - 3 * day));
		utimesSync(join(dir, midName), new Date(now - 1 * day), new Date(now - 1 * day));
		utimesSync(join(dir, newName), new Date(now), new Date(now));

		const result = await sweepVariantCache(uploadsDir, { maxBytes: 150 });
		// 300 B of variants over a 150 B cap: evict oldest-atime first until
		// the persisted-variant total is within the cap.
		expect(result.evicted).toBe(2);
		expect(existsSync(join(dir, oldName))).toBe(false);
		expect(existsSync(join(dir, midName))).toBe(false);
		expect(existsSync(join(dir, newName))).toBe(true);
		expect(existsSync(join(dir, "notes.txt"))).toBe(true);
		expect(existsSync(outsideFile)).toBe(true);
		expect(result.bytesAfter).toBeLessThanOrEqual(150);
	});

	it("reading a variant refreshes its access time so hot variants survive sweeps", async () => {
		const name = variantFilenameFor({ filename: "hot.png", width: 320, format: "webp", quality: 78, source: Buffer.from("hot") });
		const path = resolveVariantPath(uploadsDir, "events", "rec-hot", name)!;
		await writeVariantOnce(path, Buffer.from("hot-bytes"));
		const stale = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
		utimesSync(path, stale, stale);
		await expect(readVariantFile(path)).resolves.toEqual(Buffer.from("hot-bytes"));
		expect(statSync(path).atimeMs).toBeGreaterThan(Date.now() - 60_000);
	});
});

describe("server.mjs static cache layering", () => {
	it("gives the build-client static layer a finite maxAge so public media is not served at max-age=0", () => {
		const server = readFileSync(join(process.cwd(), "server.mjs"), "utf8");
		// The layer serving build.assetsBuildDirectory at publicPath must carry maxAge.
		expect(server).toMatch(/express\.static\(build\.assetsBuildDirectory,\s*\{\s*maxAge:/);
		// Hashed assets layer stays immutable 1y and stays mounted first.
		const layer = server.indexOf("express.static(build.assetsBuildDirectory");
		const immutable = server.indexOf("immutable: true");
		expect(immutable).toBeGreaterThan(-1);
		expect(immutable).toBeLessThan(layer);
	});
});
