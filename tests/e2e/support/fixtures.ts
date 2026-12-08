/**
 * The generated fixture manifest.
 *
 * `tests/e2e/prepare.mjs` seeds `<run dir>/browser.sqlite` from
 * `sqlite/schema.sql` and writes `<run dir>/fixtures.json`. A spec reads *this*
 * file, never the database and never `/tmp`: that is what makes the suite
 * hermetic and what lets the same spec run against a container later.
 *
 * Two ways to ask, deliberately different:
 *
 * - `requireFixture(value, what)` — the test cannot run without it, so a seed
 *   regression is a failure with the missing row named. Never a skip.
 * - `hasFixture(value)` — the capability is genuinely optional (for example a
 *   dataset that omits one persona), so the spec skips with a reason that
 *   names the missing fixture. Reserved for specs classified as
 *   "optional env-dependent" in `docs/testing.md`.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const DATA_DIR = process.env.E2E_DATA_DIR || join(process.cwd(), "tests/e2e/tmp/run-current");
export const FIXTURES_PATH = process.env.E2E_FIXTURES || join(DATA_DIR, "fixtures.json");

export interface FixtureUser {
  id: string;
  email: string;
  role: string;
}

export interface FixtureEvent {
  id: string;
  slug: string;
  title: string;
}

export interface FixtureCertificate {
  token: string;
  credentialId: string;
  recipientName: string;
  recipientEmail?: string;
  eventTitle: string;
  status: "active" | "revoked" | "superseded";
}

export interface FixtureRegistration {
  id: string;
  userId: string;
  email: string;
  eventId: string;
  ticketId: string | null;
  status: string;
  payment: string;
}

export interface Fixtures {
  dataset: string;
  generatedAt: string;
  baseURL: string;
  sqlitePath: string;
  uploadsDir: string;
  providerOrigin: string;
  port: number;
  providerPort: number;
  users: Record<string, FixtureUser>;
  sessions: Record<string, string>;
  societies: Record<string, { id: string; name: string; slug: string }>;
  execom: Record<string, string>;
  events: Record<string, FixtureEvent>;
  coupons: Record<string, { id: string; code: string; percent: number }>;
  registrations: Record<string, FixtureRegistration>;
  waitlist: Record<string, { id: string; eventId: string; email: string }>;
  payments: Record<string, { id: string; registrationId: string }>;
  certificates: Record<string, FixtureCertificate>;
  personas: Record<string, string>;
  guidanceSlug: string;
  adminEmails: string[];
}

let cached: Fixtures | null = null;

export function hasFixtures(): boolean {
  return existsSync(FIXTURES_PATH);
}

export function fixtures(): Fixtures {
  if (cached) return cached;
  if (!existsSync(FIXTURES_PATH)) {
    throw new Error(
      `No fixture manifest at ${FIXTURES_PATH}. ` +
        "Run `node tests/e2e/prepare.mjs` (or `bun run test:e2e`, which does) before Playwright. " +
        "A spec must not fall back to an empty database: the app would serve an empty site and every " +
        "content assertion would fail for the wrong reason.",
    );
  }
  cached = JSON.parse(readFileSync(FIXTURES_PATH, "utf8")) as Fixtures;
  return cached;
}

/**
 * A required fixture. Throws, never skips: if the seed does not provide it, the
 * suite is broken and must say so.
 */
export function requireFixture<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined || value === "") {
    throw new Error(
      `The browser fixture manifest does not provide ${what}. ` +
        "Add it to tests/ci/seed-browser.mjs (or remove the assertion from the spec). " +
        "This test is required, so a missing fixture fails instead of skipping.",
    );
  }
  return value;
}

/** An optional fixture, for the documented optional lane. */
export function hasFixture<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined && value !== "";
}

/** The email a persona signs in as. */
export function personaEmail(name: string): string {
  return requireFixture(fixtures().personas[name], `the ${name} persona`);
}

/** The plaintext session token the seed minted for an email. */
export function sessionToken(email: string): string {
  return requireFixture(fixtures().sessions[email], `a session for ${email}`);
}
