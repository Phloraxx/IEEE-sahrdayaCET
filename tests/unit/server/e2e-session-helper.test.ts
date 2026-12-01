/**
 * The browser specs sign in by minting a session row and setting the cookie.
 * That only works if the helper hashes the token exactly as the server does and
 * writes a row the server's lookup will find, so both halves are asserted here
 * against a real SQLite file built from `sqlite/schema.sql`.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const work = mkdtempSync(join(tmpdir(), "e2e-session-"));
const dbPath = join(work, "portal.db");

beforeAll(() => {
	const db = new Database(dbPath);
	db.exec(readFileSync("sqlite/schema.sql", "utf8"));
	db.prepare(`INSERT INTO users (id, email, name, role) VALUES (?,?,?,?)`).run(
		"user_admin",
		"admin@example.test",
		"Admin",
		"admin",
	);
	db.close();
	process.env.E2E_SQLITE_PATH = dbPath;
});

afterAll(() => {
	rmSync(work, { recursive: true, force: true });
	delete process.env.E2E_SQLITE_PATH;
});

describe("e2e session helper", () => {
	it("mints a row the server's own lookup accepts", async () => {
		const { mintSession, clearPlaywrightSessions } = await import("../../e2e/support/session");
		const { hashToken } = await import("@/server/auth/session.server");

		const { token, userId } = mintSession();
		expect(userId).toBe("user_admin");

		const db = new Database(dbPath, { readonly: true });
		try {
			const row = db
				.prepare("SELECT token_hash, user_id, expires_at, user_agent FROM sessions WHERE user_id = ?")
				.get("user_admin") as { token_hash: string; user_id: string; expires_at: string; user_agent: string };
			expect(row.token_hash).toBe(hashToken(token));
			expect(row.user_agent).toBe("playwright");
			expect(new Date(row.expires_at).getTime()).toBeGreaterThan(Date.now());
		} finally {
			db.close();
		}

		clearPlaywrightSessions();
		const after = new Database(dbPath, { readonly: true });
		try {
			const left = after.prepare("SELECT COUNT(*) AS c FROM sessions").get() as { c: number };
			expect(left.c).toBe(0);
		} finally {
			after.close();
		}
	});
});
