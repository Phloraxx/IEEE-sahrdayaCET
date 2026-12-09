/**
 * Admin create/edit, end to end.
 *
 * A save is the route's own action: the row is written by the same request that
 * rendered the form, and an image goes through
 * `/api/uploads/:collection/:recordId/:field` afterwards. This spec exercises
 * that path against the real server: create, edit, upload, and the row actually
 * carrying the generated filename.
 */

import { expect, test } from "@playwright/test";
import Database from "better-sqlite3";
import { createHash, randomBytes } from "node:crypto";

import { BASE_URL, COOKIE, DB_PATH } from "./support/session";
const BASE = BASE_URL;

/** A 1x1 PNG — enough for the type/size checks and for sharp not to be involved. */
const PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
	"base64",
);

function mintAdminCookie(): string {
	const db = new Database(DB_PATH);
	try {
		const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get() as
			| { id: string }
			| undefined;
		if (!admin) throw new Error("no admin user in the migrated database");
		const token = randomBytes(32).toString("base64url");
		const now = new Date();
		db.prepare(
			`INSERT INTO sessions (id, token_hash, user_id, created_at, expires_at, last_seen_at, user_agent, ip_hash)
			 VALUES (?,?,?,?,?,?,?,?)`,
		).run(
			randomBytes(16).toString("hex"),
			createHash("sha256").update(token).digest("hex"),
			admin.id,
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

function societyRow(id: string): { name: string; logo: string | null } | undefined {
	const db = new Database(DB_PATH, { readonly: true });
	try {
		return db.prepare("SELECT name, logo FROM societies WHERE id = ?").get(id) as
			| { name: string; logo: string | null }
			| undefined;
	} finally {
		db.close();
	}
}

test.describe("admin writes", () => {
	test.skip(!DB_PATH, "E2E_SQLITE_PATH is not configured");

	let cookie = "";
	let createdId = "";

	test.beforeAll(() => {
		cookie = mintAdminCookie();
	});

	function societyIdBySlug(slug: string): string {
		const db = new Database(DB_PATH, { readonly: true });
		try {
			const row = db.prepare("SELECT id FROM societies WHERE slug = ?").get(slug) as { id: string } | undefined;
			return row?.id ?? "";
		} finally {
			db.close();
		}
	}

	test.afterAll(async () => {
		if (!createdId) return;
		const db = new Database(DB_PATH);
		try {
			db.prepare("DELETE FROM societies WHERE id = ?").run(createdId);
		} finally {
			db.close();
		}
	});

	test("creates a row through its route action, edits it, then uploads an image to it", async () => {
		const slug = `audit-write-${Date.now()}`;

		const created = await fetch(`${BASE}/admin/website`, {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: `${COOKIE}=${cookie}`, Origin: BASE },
			body: new URLSearchParams({ intent: "society-save", societyId: "", name: "Write Probe", slug, bio: "" }).toString(),
		});
		expect(created.status, "create").toBeLessThan(400);
		createdId = societyIdBySlug(slug);
		expect(createdId, "the row exists after the action").toBeTruthy();

		const edited = await fetch(`${BASE}/admin/website`, {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: `${COOKIE}=${cookie}`, Origin: BASE },
			body: new URLSearchParams({ intent: "society-save", societyId: createdId, name: "Write Probe", slug, bio: "edited by the audit spec" }).toString(),
		});
		expect(edited.status, "edit").toBeLessThan(400);
		expect(societyRow(createdId)?.name).toBe("Write Probe");

		// The half that used to be a 400: a real file, through the upload route.
		const form = new FormData();
		form.append("file", new Blob([PNG], { type: "image/png" }), "logo.png");
		const uploaded = await fetch(`${BASE}/api/uploads/societies/${createdId}/logo`, {
			method: "POST",
			headers: { Cookie: `${COOKIE}=${cookie}` },
			body: form,
		});
		expect(uploaded.status, "upload").toBe(201);
		const { filename } = (await uploaded.json()) as { filename: string };
		expect(filename).toMatch(/^[0-9a-f-]{36}\.png$/);
		expect(societyRow(createdId)?.logo, "row carries the generated filename").toBe(filename);
	});

	test("the generic collection surface is gone and artwork cannot be a path", async () => {
		const form = new FormData();
		form.append("name", "Multipart Probe");
		form.append("slug", `multipart-${Date.now()}`);
		const genericResp = await fetch(`${BASE}/api/records/societies`, {
			method: "POST",
			headers: { Cookie: `${COOKIE}=${cookie}` },
			body: form,
		});
		expect(genericResp.status).toBe(404);

		// A file column takes bytes; a text value naming a path is a 400.
		const response = await fetch(`${BASE}/admin/website`, {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: `${COOKIE}=${cookie}`, Origin: BASE },
			body: new URLSearchParams({ intent: "society-save", societyId: createdId, name: "Write Probe", slug: "traversal-probe", logo: "../../../portal.db" }).toString(),
		});
		expect(response.status).toBe(400);
	});

	test("refuses an upload into a column that is not allow-listed", async () => {
		const form = new FormData();
		form.append("file", new Blob([PNG], { type: "image/png" }), "x.png");
		const response = await fetch(`${BASE}/api/uploads/societies/${createdId}/bio`, {
			method: "POST",
			headers: { Cookie: `${COOKIE}=${cookie}` },
			body: form,
		});
		expect(response.status).toBe(404);
	});
});
