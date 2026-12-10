import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	readVariantFile,
	resolveVariantPath,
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
