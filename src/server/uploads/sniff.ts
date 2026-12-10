/**
 * Magic-byte sniffing for uploaded images.
 *
 * The browser-declared `Content-Type` is attacker-controlled: a valid SVG (or an
 * HTML document, or a polyglot) declared as `image/png` used to pass the upload
 * filter and reach `sharp`, which sniffs content and hands SVG to librsvg. That
 * is the parse surface CVE-2026-96889 lives in, and it is unnecessary: the
 * supported formats all start with a fixed signature, so the server can decide
 * what the bytes are and ignore what the client says.
 *
 * The sniffed type is also what names the stored file, so the extension can never
 * come from the client's filename or its MIME claim.
 */

export type SniffedImageMime = "image/png" | "image/jpeg" | "image/webp" | "image/gif";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
	if (bytes.length < signature.length) return false;
	return signature.every((value, index) => bytes[index] === value);
}

/** The image type the bytes actually are, or `null` for anything else. */
export function sniffImageMime(bytes: Uint8Array): SniffedImageMime | null {
	if (startsWith(bytes, PNG_SIGNATURE)) return "image/png";
	if (startsWith(bytes, JPEG_SIGNATURE)) return "image/jpeg";

	// GIF87a / GIF89a.
	if (
		bytes.length >= 6 &&
		bytes[0] === 0x47 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x38 &&
		(bytes[4] === 0x37 || bytes[4] === 0x39) &&
		bytes[5] === 0x61
	) {
		return "image/gif";
	}

	// RIFF....WEBP
	if (
		bytes.length >= 12 &&
		bytes[0] === 0x52 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x46 &&
		bytes[8] === 0x57 &&
		bytes[9] === 0x45 &&
		bytes[10] === 0x42 &&
		bytes[11] === 0x50
	) {
		return "image/webp";
	}

	return null;
}

/** Browser aliases that mean the same format. */
export function normalizeDeclaredImageType(value: string | null | undefined): string {
	const raw = String(value ?? "").trim().toLowerCase();
	if (raw === "image/jpg" || raw === "image/pjpeg") return "image/jpeg";
	return raw;
}

/**
 * Intrinsic pixel size, read from the container header.
 *
 * The certificate template records the canvas size at the moment its artwork is
 * saved, and publish refuses a template without one. Reading it from the header
 * keeps that honest: the browser never gets to declare a size that disagrees
 * with the bytes it uploaded.
 */
export function imageDimensions(bytes: Uint8Array): { width: number; height: number } | null {
	const mime = sniffImageMime(bytes);
	if (!mime) return null;
	const at = (index: number): number => bytes[index] ?? 0;
	const read = (offset: number, size: number, littleEndian: boolean): number => {
		if (offset + size > bytes.length) return 0;
		let value = 0;
		for (let i = 0; i < size; i += 1) {
			const index = littleEndian ? offset + size - 1 - i : offset + i;
			value = value * 256 + at(index);
		}
		return value;
	};

	if (mime === "image/png") {
		// IHDR is the first chunk: 8 signature + 4 length + 4 type, then width/height.
		const width = read(16, 4, false);
		const height = read(20, 4, false);
		return width > 0 && height > 0 ? { width, height } : null;
	}

	if (mime === "image/gif") {
		const width = read(6, 2, true);
		const height = read(8, 2, true);
		return width > 0 && height > 0 ? { width, height } : null;
	}

	if (mime === "image/webp") {
		const tag = String.fromCharCode(at(12), at(13), at(14), at(15));
		if (tag === "VP8X") {
			const width = read(24, 3, true) + 1;
			const height = read(27, 3, true) + 1;
			return width > 0 && height > 0 ? { width, height } : null;
		}
		if (tag === "VP8 ") {
			const width = read(26, 2, true) & 0x3fff;
			const height = read(28, 2, true) & 0x3fff;
			return width > 0 && height > 0 ? { width, height } : null;
		}
		if (tag === "VP8L") {
			const bits = read(21, 4, true);
			const width = (bits & 0x3fff) + 1;
			const height = ((bits >> 14) & 0x3fff) + 1;
			return width > 0 && height > 0 ? { width, height } : null;
		}
		return null;
	}

	// JPEG: walk the marker segments to the first start-of-frame.
	let offset = 2;
	while (offset + 9 < bytes.length) {
		if (at(offset) !== 0xff) {
			offset += 1;
			continue;
		}
		const marker = at(offset + 1);
		if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
			offset += 2;
			continue;
		}
		const length = read(offset + 2, 2, false);
		if (length < 2) return null;
		const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
		if (isFrame) {
			const height = read(offset + 5, 2, false);
			const width = read(offset + 7, 2, false);
			return width > 0 && height > 0 ? { width, height } : null;
		}
		offset += 2 + length;
	}
	return null;
}

/** Side limit for general uploads, mirroring the certificate-artwork cap. */
export const MAX_IMAGE_DIMENSION = 10_000;

/**
 * Whether the header claims a side beyond {@link MAX_IMAGE_DIMENSION}.
 * Unknown dimensions are not a rejection here — type sniffing decides
 * admissibility; this only stops a decompression-bomb header (a 5 MiB PNG
 * can claim 50000x50000) reaching the resize path.
 */
export function imageExceedsDimensionLimit(bytes: Uint8Array): boolean {
	const dimensions = imageDimensions(bytes);
	if (!dimensions) return false;
	return dimensions.width > MAX_IMAGE_DIMENSION || dimensions.height > MAX_IMAGE_DIMENSION;
}
