/**
 * The generic records surface is retired.
 *
 * `/api/records/:name` used to be the browser's read API, with a policy table
 * deciding what each collection exposed. Its last consumers moved to route
 * loaders, so the endpoint itself is gone: every path under it answers 404,
 * for every caller, whatever the query string says. What replaced it is
 * asserted where it lives now — public visibility on the public pages,
 * scoped reads on the workspace loaders.
 *
 * The regression this guards is the original one: a `read: "self"` policy with
 * no owner column let every signed-in user list every registration. There is
 * no collection endpoint left for that bug to live in.
 */

import { expect, test } from "@playwright/test";
import Database from "better-sqlite3";
import { createHash, randomBytes } from "node:crypto";

import { BASE_URL, COOKIE, DB_PATH } from "./support/session";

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

test.describe("generic records surface is retired", () => {
	test.skip(!DB_PATH, "E2E_SQLITE_PATH is not configured");

	const paths = [
		"/api/records/events?perPage=5",
		"/api/records/users?perPage=5",
		"/api/records/registrations?perPage=5",
		"/api/records/notification_outbox?perPage=5",
		"/api/records/admin_audit_log?perPage=5",
	];

	test("answers 404 to anonymous, member and admin alike", async () => {
		const member = mintSession(firstId("SELECT id FROM users WHERE role = 'user' LIMIT 1"));
		const admin = mintSession(firstId("SELECT id FROM users WHERE role = 'admin' LIMIT 1"));
		for (const path of paths) {
			expect((await fetch(`${BASE_URL}${path}`)).status, `anon ${path}`).toBe(404);
			expect(
				(await fetch(`${BASE_URL}${path}`, { headers: { Cookie: `${COOKIE}=${member}` } })).status,
				`member ${path}`,
			).toBe(404);
			expect(
				(await fetch(`${BASE_URL}${path}`, { headers: { Cookie: `${COOKIE}=${admin}` } })).status,
				`admin ${path}`,
			).toBe(404);
		}
	});

	test("writes are 404 too, not 405", async () => {
		const admin = mintSession(firstId("SELECT id FROM users WHERE role = 'admin' LIMIT 1"));
		for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
			const res = await fetch(`${BASE_URL}/api/records/events`, {
				method,
				headers: { Cookie: `${COOKIE}=${admin}`, "Content-Type": "application/json" },
				body: method === "DELETE" ? undefined : JSON.stringify({ title: "probe" }),
			});
			expect(res.status, method).toBe(404);
		}
	});

	test("a filter carrying SQL gets the same 404, not a 400 from a grammar", async () => {
		const admin = mintSession(firstId("SELECT id FROM users WHERE role = 'admin' LIMIT 1"));
		const res = await fetch(
			`${BASE_URL}/api/records/events?filter=${encodeURIComponent("1=1;DROP TABLE users")}`,
			{ headers: { Cookie: `${COOKIE}=${admin}` } },
		);
		expect(res.status).toBe(404);
	});

	test("drafts stay off the public surface without the collection endpoint", async () => {
		const db = new Database(DB_PATH, { readonly: true });
		let draftSlug = "";
		try {
			const row = db.prepare("SELECT slug FROM events WHERE status = 'draft' AND is_deleted = 0 LIMIT 1").get() as
				| { slug: string }
				| undefined;
			draftSlug = row?.slug ?? "";
		} finally {
			db.close();
		}
		test.skip(!draftSlug, "no draft event in the fixture");

		const list = await (await fetch(`${BASE_URL}/events`)).text();
		expect(list).not.toContain(draftSlug);
		expect((await fetch(`${BASE_URL}/events/${draftSlug}`)).status).toBe(404);
	});
});
