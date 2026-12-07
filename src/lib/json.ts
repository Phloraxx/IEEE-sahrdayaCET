/**
 * Tolerant readers for JSON stored in TEXT columns.
 *
 * SQLite columns are untyped, so a value that is semantically an object can be
 * `null`, an empty string, a valid object, an array left by an older writer, or
 * malformed text. Every caller needs the same answer to "may I treat this as an
 * object/array?", so the answer lives here instead of being re-implemented per
 * module (the waitlist crash in `attendee-surfaces.ts` was one such copy using
 * an object parser on an array column).
 */

/** A JSON object, or `{}`. Arrays and scalars are not objects. */
export function parseJsonObject(value: unknown): Record<string, unknown> {
	if (value === null || value === undefined || value === "") return {};
	if (typeof value === "string") {
		try {
			const parsed: unknown = JSON.parse(value);
			return parsed && typeof parsed === "object" && !Array.isArray(parsed)
				? (parsed as Record<string, unknown>)
				: {};
		} catch {
			return {};
		}
	}
	if (typeof value === "object" && !Array.isArray(value)) {
		return value as Record<string, unknown>;
	}
	return {};
}

/**
 * A JSON array of strings, or `[]`.
 *
 * Non-string members are dropped rather than coerced: eligibility codes and
 * requirement labels are compared as exact strings, and a number or `null`
 * leaking through would only produce a value that can never match.
 */
export function parseJsonStringArray(value: unknown): string[] {
	if (value === null || value === undefined || value === "") return [];
	let parsed: unknown = value;
	if (typeof value === "string") {
		try {
			parsed = JSON.parse(value);
		} catch {
			return [];
		}
	}
	if (!Array.isArray(parsed)) return [];
	return parsed.filter((item): item is string => typeof item === "string");
}

/** A JSON array of arbitrary values, or `[]`. */
export function parseJsonArray(value: unknown): unknown[] {
	if (value === null || value === undefined || value === "") return [];
	let parsed: unknown = value;
	if (typeof value === "string") {
		try {
			parsed = JSON.parse(value);
		} catch {
			return [];
		}
	}
	return Array.isArray(parsed) ? parsed : [];
}
