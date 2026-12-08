/**
 * The browser specs sign in with a seeded session. Two details decide whether
 * the browser can use it, and both are easy to get silently wrong:
 *
 *   1. the cookie name is always `__Host-ieee_session` (the app does not switch
 *      it for loopback http);
 *   2. the value is `createCookie(...).serialize(token)` — base64(JSON(token)),
 *      not the raw token.
 *
 * This asserts the helper against the app's own parser, so a helper that sets
 * an anonymous cookie can never pass.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCookie } from "react-router";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const work = mkdtempSync(join(tmpdir(), "e2e-session-"));
const fixturesPath = join(work, "fixtures.json");
const token = "e2e-admin-test-token";
const email = "e2e-admin@example.test";

beforeAll(() => {
	writeFileSync(
		fixturesPath,
		JSON.stringify({
			dataset: "unit",
			baseURL: "http://127.0.0.1:3400",
			sessions: { [email]: token },
			users: { admin: { id: "user_admin", email, role: "admin" } },
			personas: { admin: email },
			adminEmails: [email],
		}),
	);
	process.env.E2E_FIXTURES = fixturesPath;
	process.env.E2E_DATA_DIR = work;
});

afterAll(() => {
	rmSync(work, { recursive: true, force: true });
	delete process.env.E2E_FIXTURES;
	delete process.env.E2E_DATA_DIR;
});

describe("e2e session helper", () => {
	it("installs the app's own cookie encoding and the seeded token", async () => {
		const { mintSession, encodedCookieValue, SESSION_COOKIE_NAME, signIn } = await import(
			"../../e2e/support/session"
		);

		const session = mintSession();
		expect(session.userId).toBe("user_admin");
		expect(session.token).toBe(token);

		const value = await encodedCookieValue(token);
		const parsed = await createCookie(SESSION_COOKIE_NAME, { path: "/" }).parse(
			`${SESSION_COOKIE_NAME}=${value}`,
		);
		expect(parsed).toBe(token);
		// A raw token parses to something else entirely; that was the old helper.
		expect(await createCookie(SESSION_COOKIE_NAME, { path: "/" }).parse(`${SESSION_COOKIE_NAME}=${token}`)).not.toBe(token);

		const installed: Array<{ name: string; value: string; domain?: string; secure?: boolean }> = [];
		await signIn(
			{ addCookies: async (cookies: unknown[]) => void installed.push(...(cookies as never[])) } as never,
			{ email },
		);
		expect(installed).toHaveLength(1);
		expect(installed[0]).toMatchObject({
			name: SESSION_COOKIE_NAME,
			value,
			domain: "127.0.0.1",
			secure: true,
		});
	});
});
