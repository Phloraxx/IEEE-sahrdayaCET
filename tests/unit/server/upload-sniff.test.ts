import { describe, expect, it } from "vitest";

import {
	imageDimensions,
	imageExceedsDimensionLimit,
	MAX_IMAGE_DIMENSION,
	normalizeDeclaredImageType,
	sniffImageMime,
} from "../../../src/server/uploads/sniff";

const PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
	"base64",
);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
const GIF = Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00", "binary");
const WEBP = Buffer.concat([
	Buffer.from("RIFF", "ascii"),
	Buffer.from([0x24, 0x00, 0x00, 0x00]),
	Buffer.from("WEBP", "ascii"),
	Buffer.from("VP8 ", "ascii"),
]);

describe("upload image sniffing", () => {
	it("recognises the four supported formats from their magic bytes", () => {
		expect(sniffImageMime(PNG)).toBe("image/png");
		expect(sniffImageMime(JPEG)).toBe("image/jpeg");
		expect(sniffImageMime(GIF)).toBe("image/gif");
		expect(sniffImageMime(WEBP)).toBe("image/webp");
	});

	it("rejects SVG, HTML and a text file dressed as an image", () => {
		const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");
		expect(sniffImageMime(svg)).toBeNull();
		expect(sniffImageMime(Buffer.from("<!doctype html><script>alert(1)</script>"))).toBeNull();
		expect(sniffImageMime(Buffer.from("just text"))).toBeNull();
		expect(sniffImageMime(Buffer.alloc(0))).toBeNull();
	});

	it("does not accept a truncated signature", () => {
		expect(sniffImageMime(PNG.subarray(0, 4))).toBeNull();
		expect(sniffImageMime(Buffer.from("RIFFxxxxWAVE"))).toBeNull();
	});

	it("normalises the browser's jpg aliases", () => {
		expect(normalizeDeclaredImageType("image/jpg")).toBe("image/jpeg");
		expect(normalizeDeclaredImageType("IMAGE/PNG")).toBe("image/png");
		expect(normalizeDeclaredImageType("")).toBe("");
	});
});

function pngOf(width: number, height: number): Buffer {
	const header = Buffer.alloc(24);
	Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0);
	header.writeUInt32BE(13, 8);
	header.write("IHDR", 12, "ascii");
	header.writeUInt32BE(width, 16);
	header.writeUInt32BE(height, 20);
	return header;
}

function jpegOf(width: number, height: number): Buffer {
	const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
	const sof0 = Buffer.alloc(19);
	sof0.writeUInt16BE(0xffc0, 0);
	sof0.writeUInt16BE(17, 2);
	sof0.writeUInt8(8, 4);
	sof0.writeUInt16BE(height, 5);
	sof0.writeUInt16BE(width, 7);
	sof0.writeUInt8(3, 9);
	return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof0, Buffer.from([0xff, 0xd9])]);
}

function webpVp8xOf(width: number, height: number): Buffer {
	const chunk = Buffer.alloc(30);
	chunk.write("RIFF", 0, "ascii");
	chunk.writeUInt32LE(22, 4);
	chunk.write("WEBP", 8, "ascii");
	chunk.write("VP8X", 12, "ascii");
	chunk.writeUInt32LE(10, 16);
	chunk.writeUIntLE(width - 1, 24, 3);
	chunk.writeUIntLE(height - 1, 27, 3);
	return chunk;
}

describe("image dimensions", () => {
	it("reads the intrinsic size from PNG, JPEG and WebP headers", () => {
		expect(imageDimensions(PNG)).toEqual({ width: 1, height: 1 });
		expect(imageDimensions(pngOf(2000, 1400))).toEqual({ width: 2000, height: 1400 });
		expect(imageDimensions(jpegOf(1800, 1200))).toEqual({ width: 1800, height: 1200 });
		expect(imageDimensions(webpVp8xOf(2400, 1350))).toEqual({ width: 2400, height: 1350 });
	});

	it("returns null for bytes that are not a supported image", () => {
		expect(imageDimensions(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
		expect(imageDimensions(Buffer.alloc(0))).toBeNull();
	});
});

describe("general-upload dimension limit (S-09)", () => {
	it("flags a header claiming more than MAX_IMAGE_DIMENSION on either side", () => {
		expect(imageExceedsDimensionLimit(pngOf(MAX_IMAGE_DIMENSION + 1, 10))).toBe(true);
		expect(imageExceedsDimensionLimit(pngOf(10, MAX_IMAGE_DIMENSION + 1))).toBe(true);
		expect(imageExceedsDimensionLimit(jpegOf(MAX_IMAGE_DIMENSION + 5000, 10))).toBe(true);
	});

	it("allows images at or under the limit, mirroring the artwork cap", () => {
		expect(MAX_IMAGE_DIMENSION).toBe(10_000);
		expect(imageExceedsDimensionLimit(pngOf(MAX_IMAGE_DIMENSION, MAX_IMAGE_DIMENSION))).toBe(false);
		expect(imageExceedsDimensionLimit(pngOf(2000, 1400))).toBe(false);
		expect(imageExceedsDimensionLimit(jpegOf(1800, 1200))).toBe(false);
	});

	it("does not reject bytes whose dimensions cannot be read (sniff decides type)", () => {
		expect(imageExceedsDimensionLimit(Buffer.from("not an image"))).toBe(false);
		expect(imageExceedsDimensionLimit(Buffer.alloc(0))).toBe(false);
	});
});
