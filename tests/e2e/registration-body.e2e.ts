/**
 * The registration action parses its own body, so it needs its own guards.
 *
 * An array used to be treated as `{}` and create a real registration; a 300 KB
 * answer used to be stored whole. Both are rejected by `parseRegistrationBody`
 * before the registration command runs. The action answers in-band
 * (`{ ok: false, code }`), so these assertions read the data response and check
 * that no registration row was created.
 */

import { expect, test } from "@playwright/test";
import Database from "better-sqlite3";
import { createHash, randomBytes } from "node:crypto";

import { BASE_URL, COOKIE, DB_PATH } from "./support/session";
const BASE = BASE_URL;

function mintSession(userId: string): string {
	const db = new Database(DB_PATH);
	try {
		const token = randomBytes(32).toString("base64url");
		const now = new Date();
		db.prepare(
			`INSERT INTO sessions (id, token_hash, user_id, created_at, expires_at, last_seen_at, user_agent, ip_hash)
			 VALUES (?,?,?,?,?,?,?,?)`,
		).run(
			randomBytes(16).toString("hex"),
			createHash("sha256").update(token).digest("hex"),
			userId,
			now.toISOString(),
			new Date(now.getTime() + 86_400_000).toISOString(),
			now.toISOString(),
			"playwright",
			"",
		);
		return Buffer.from(JSON.stringify(token)).toString("base64");
	} finally {
		db.close();
	}
}

function firstId(sql: string): string {
	const db = new Database(DB_PATH, { readonly: true });
	try {
		const row = db.prepare(sql).get() as { id: string } | undefined;
		if (!row) throw new Error(`no row for: ${sql}`);
		return row.id;
	} finally {
		db.close();
	}
}

/** Decode a React Router turbo-stream (.data) response body. */
function decodeData(text: string): { data: Record<string, unknown> } {
	const values = JSON.parse(text) as unknown[];
	const decode = (index: number): unknown => {
		const value = values[index];
		if (Array.isArray(value)) return value.map((entry) => decode(entry as number));
		if (value && typeof value === "object") {
			const out: Record<string, unknown> = {};
			for (const [key, ref] of Object.entries(value as Record<string, number>)) {
				out[String(decode(Number(key.slice(1))))] = decode(ref);
			}
			return out;
		}
		return value;
	};
	return decode(0) as { data: Record<string, unknown> };
}

test.describe("registration body validation", () => {
	test.skip(!DB_PATH, "E2E_SQLITE_PATH is not configured");

	test("rejects an array, malformed JSON and an oversized answer before registering", async () => {
		const userId = firstId("SELECT id FROM users WHERE role = 'user' LIMIT 1");
		const cookie = mintSession(userId);
		const eventId = firstId("SELECT id FROM events WHERE is_deleted = 0 LIMIT 1");
		const url = `${BASE}/register/${eventId}.data`;
		const headers = { Cookie: `${COOKIE}=${cookie}`, "Content-Type": "application/x-www-form-urlencoded" };
		const post = (formResponses: string) =>
			fetch(url, {
				method: "POST",
				headers,
				body: new URLSearchParams({ intent: "register", eventId, formResponses }).toString(),
			}).then(async (r) => decodeData(await r.text()).data);

		const before = firstId("SELECT count(*) AS id FROM registrations");

		expect(await post("[]")).toMatchObject({ ok: false, code: "INVALID_BODY" });
		expect(await post("{not json")).toMatchObject({ ok: false, code: "INVALID_BODY" });
		expect(await post(JSON.stringify({ padding: "x".repeat(300 * 1024) }))).toMatchObject({ ok: false, code: "BODY_TOO_LARGE" });

		const after = firstId("SELECT count(*) AS id FROM registrations");
		expect(after).toBe(before);
	});
});
