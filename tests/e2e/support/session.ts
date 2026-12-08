/**
 * Session helpers for browser specs.
 *
 * The app authenticates with an opaque token in an HttpOnly `__Host-` cookie.
 * Two details are not optional, and both are copied from the app rather than
 * hand-written here (see `tests/e2e/release-gate-support.ts`, which proved the
 * same pattern for the gate):
 *
 * 1. the name is always `__Host-ieee_session` — it does not change over
 *    http loopback (`src/lib/env.server.ts`);
 * 2. the value is `createCookie(...).serialize(token)`, the app's own
 *    base64(JSON(token)) encoding. A raw token is silently dropped by
 *    `createCookie(...).parse()` and every request is anonymous.
 *
 * Sessions themselves are seeded by `tests/ci/seed-browser.mjs`; the plaintext
 * token lives in the fixture manifest, so signing in needs no database write.
 */

import { createCookie } from "react-router";
import type { BrowserContext } from "@playwright/test";

import { fixtures, hasFixtures, sessionToken } from "./fixtures";

export const SESSION_TTL_DAYS = 30;
export const SESSION_COOKIE_NAME = "__Host-ieee_session";
export const COOKIE = SESSION_COOKIE_NAME;

/** The seeded database and origin the manifest describes. */
export const DB_PATH = hasFixtures() ? fixtures().sqlitePath : process.env.E2E_SQLITE_PATH || "";
export const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || (hasFixtures() ? fixtures().baseURL : "http://127.0.0.1:3400");
export const COOKIE_DOMAIN = new URL(BASE_URL).hostname;

/** True when the manifest supplies at least one session. */
export function hasSessionFixture(): boolean {
  if (!hasFixtures()) return Boolean(process.env.E2E_SQLITE_PATH);
  return Object.keys(fixtures().sessions).length > 0;
}

export interface MintedSession {
  token: string;
  userId: string;
  /** What the browser must send for the token. */
  cookieValue: string;
}

const cookie = createCookie(COOKIE, {
  path: "/",
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
});

/** The app's own encoding of a token, ready for the browser. */
export async function encodedCookieValue(token: string): Promise<string> {
  const serialized = await cookie.serialize(token);
  const pair = serialized.split(";")[0] ?? `${COOKIE}=`;
  return pair.slice(COOKIE.length + 1);
}

/** Resolve the email a caller means: an explicit email, or `where = 'email = ?'`. */
function resolveEmail(options: { email?: string; where?: string; params?: unknown[] } = {}): string {
  if (options.email) return options.email;
  if (options.where === "email = ?" && typeof options.params?.[0] === "string") {
    return options.params[0] as string;
  }
  const manifest = fixtures();
  return manifest.personas.admin ?? manifest.adminEmails[0] ?? "";
}

/**
 * The seeded session for the requested user.
 *
 * `where` mirrors the old SQL-shaped API the specs were written against; only
 * `email = ?` is meaningful now, because the seed — not the spec — decides who
 * exists. Any other predicate signs in the admin, which is what `signIn(ctx)`
 * meant before.
 */
export function mintSession(options: { email?: string; where?: string; params?: unknown[] } = {}): MintedSession {
  const email = resolveEmail(options);
  const manifest = fixtures();
  const user = Object.values(manifest.users).find((candidate) => candidate.email === email);
  if (!user) {
    throw new Error(
      `The fixture manifest has no user ${email}. Add it to tests/ci/seed-browser.mjs; ` +
        "an authenticated spec must not quietly become anonymous.",
    );
  }
  return { token: sessionToken(email), userId: user.id, cookieValue: "" };
}

/** Mint a session and install it on the browser context. */
export async function signIn(
  context: BrowserContext,
  options: { email?: string; where?: string; params?: unknown[] } = {},
): Promise<MintedSession> {
  const session = mintSession(options);
  session.cookieValue = await encodedCookieValue(session.token);
  await context.addCookies([
    {
      name: COOKIE,
      value: session.cookieValue,
      domain: COOKIE_DOMAIN,
      path: "/",
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
    },
  ]);
  return session;
}

/** Sign in as the user with this email (how fixture-driven specs identify a persona). */
export async function signInAs(context: BrowserContext, email: string): Promise<MintedSession> {
  if (!email) throw new Error("signInAs needs an email; the fixture has no record.email");
  return signIn(context, { email });
}

/** Sign in the named persona from `fixtures().personas`. */
export async function signInAsPersona(context: BrowserContext, persona: string): Promise<MintedSession> {
  const email = fixtures().personas[persona];
  if (!email) throw new Error(`No ${persona} persona in the fixture manifest`);
  return signInAs(context, email);
}

/** Kept for callers that clean up after themselves; the seed owns the rows. */
export function clearPlaywrightSessions(): void {
  // Sessions live in the run database, which `prepare.mjs` replaces next run.
}
