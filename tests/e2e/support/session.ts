/**
 * Session helpers for browser specs.
 *
 * The app authenticates with an opaque token in an HttpOnly cookie (`__Host-`
 * on https, plain name on loopback). There is no JWT to refresh and nothing to
 * put in localStorage, so a spec that needs a signed-in user mints a session
 * row in the database it is testing against and sets the cookie.
 *
 * Point `E2E_SQLITE_PATH` at that database:
 *
 *   E2E_SQLITE_PATH=./data/portal.db bun run test:e2e
 *   E2E_SQLITE_PATH=/home/drvij/ieee-staging-data/db/portal.db \
 *     PLAYWRIGHT_BASE_URL=https://staging.ieeesahrdaya.com bun run test:e2e
 *
 * Without it, specs that need a session skip instead of failing.
 */
import Database from "better-sqlite3";
import { createHash, randomBytes } from "node:crypto";
import type { BrowserContext } from "@playwright/test";

export const DB_PATH = process.env.E2E_SQLITE_PATH || "";
export const COOKIE = process.env.E2E_SESSION_COOKIE || (process.env.PLAYWRIGHT_BASE_URL?.startsWith("https://") ? "__Host-ieee_session" : "ieee_session");
export const COOKIE_DOMAIN = process.env.E2E_COOKIE_DOMAIN || "127.0.0.1";
/** `__Host-` cookies must be host-only, so the cookie is set by URL, not domain. */
export const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000";

/** True when a spec can sign in at all. */
export function hasSessionFixture(): boolean {
	return Boolean(DB_PATH);
}

export interface MintedSession {
	token: string;
	userId: string;
}

/**
 * Insert a session for the first user matching `where`, and return the
 * plaintext token. Only the sha256 is stored, so this value exists once.
 */
export function mintSession(options: { where?: string; params?: unknown[] } = {}): MintedSession {
	if (!DB_PATH) throw new Error("E2E_SQLITE_PATH is not configured");
	const where = options.where ?? "role = 'admin'";
	const db = new Database(DB_PATH, { readonly: false });
	try {
		const user = db.prepare(`SELECT id FROM users WHERE ${where} ORDER BY id LIMIT 1`).get(...(options.params ?? [])) as
			| { id: string }
			| undefined;
		if (!user) throw new Error(`no user matching: ${where}`);
		const token = randomBytes(32).toString("base64url");
		const hash = createHash("sha256").update(token).digest("hex");
		const now = new Date();
		const expires = new Date(now.getTime() + 2 * 60 * 60 * 1000);
		db.prepare(
			`INSERT INTO sessions (id, token_hash, user_id, created_at, expires_at, last_seen_at, user_agent, ip_hash)
			 VALUES (?,?,?,?,?,?,?,?)`,
		).run(
			randomBytes(16).toString("hex"),
			hash,
			user.id,
			now.toISOString(),
			expires.toISOString(),
			now.toISOString(),
			"playwright",
			"",
		);
		return { token, userId: user.id };
	} finally {
		db.close();
	}
}

/** Mint a session and install it on the browser context. */
export async function signIn(context: BrowserContext, options: { where?: string; params?: unknown[] } = {}): Promise<MintedSession> {
	const session = mintSession(options);
	await context.addCookies([
		{
			name: COOKIE,
			value: session.token,
			url: BASE_URL,
			httpOnly: true,
			secure: BASE_URL.startsWith("https://"),
			sameSite: "Lax",
		},
	]);
	return session;
}

/** Sign in as the user with this email (how fixture-driven specs identify a persona). */
export async function signInAs(context: BrowserContext, email: string): Promise<MintedSession> {
	if (!email) throw new Error("signInAs needs an email; the fixture has no record.email");
	return signIn(context, { where: "email = ?", params: [email] });
}

/** Remove the sessions this helper created, so a run leaves no trace. */
export function clearPlaywrightSessions(): void {
	if (!DB_PATH) return;
	const db = new Database(DB_PATH, { readonly: false });
	try {
		db.prepare("DELETE FROM sessions WHERE user_agent = 'playwright'").run();
	} finally {
		db.close();
	}
}
