import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDatabase, query } from "@/lib/db.server";
import { users, sessions } from "@/server/auth/identity.server";
import { isSafeUploadSegment, resolveContainedUploadPath, safeUnlinkUpload } from "@/server/uploads/paths";
import { MAX_WEBHOOK_BYTES, readBoundedFormData, readBoundedText, readJson, readJsonBody } from "@/server/http/api";
import { isMutationOriginAllowed } from "@/server/http/origin";
import { __testing as rateLimitTesting, clientKey, ruleFor } from "@/server/http/rate-limit";
import { verifyWebhookSignature } from "@/server/payments/paygate";
import { action as eventWorkspaceAction } from "@/routes/admin.events.$id";
import { action as websiteAction } from "@/routes/admin.website";
import { action as registerAction } from "@/routes/register.$eventId";
import { getSessionUser, startSession } from "@/server/auth/session.server";
import { updateCatalogRecord } from "@/server/admin/catalog";
import { announce } from "@/server/admin/announcements";
import { renderOutboxRow } from "@/server/mail/render";
import type { OutboxRow } from "@/server/mail/types";
import { changeUserRole, listRegistrations } from "@/server/admin/service";
import { createHmac } from "node:crypto";

function streamOfChunks(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
	let i = 0;
	return new ReadableStream({
		pull(controller) {
			if (i < chunks.length) {
				controller.enqueue(chunks[i] as Uint8Array);
				i += 1;
			} else {
				controller.close();
			}
		},
	});
}

describe("upload path containment and symlink safety", () => {
	let rootDir = "";
	let uploadsDir = "";
	let outsideFile = "";

	beforeAll(() => {
		rootDir = mkdtempSync(join(tmpdir(), "ieee-upload-sec-"));
		uploadsDir = join(rootDir, "uploads");
		mkdirSync(join(uploadsDir, "users", "11111111-1111-4111-8111-111111111111"), { recursive: true });
		outsideFile = join(rootDir, "portal.db");
		writeFileSync(outsideFile, "important-db-bytes");
	});

	afterAll(() => {
		rmSync(rootDir, { recursive: true, force: true });
	});

	it("rejects traversal, slashes, NULs, and empty names", () => {
		expect(isSafeUploadSegment("../../../portal.db")).toBe(false);
		expect(isSafeUploadSegment("..")).toBe(false);
		expect(isSafeUploadSegment(".")).toBe(false);
		expect(isSafeUploadSegment("a/b.png")).toBe(false);
		expect(isSafeUploadSegment("a\\b.png")).toBe(false);
		expect(isSafeUploadSegment("a\0b.png")).toBe(false);
		expect(isSafeUploadSegment("")).toBe(false);
		expect(isSafeUploadSegment("valid-file_1.png")).toBe(true);
	});

	it("never removes a file outside the authorized upload directory", async () => {
		const removedTraversal = await safeUnlinkUpload(
			uploadsDir,
			["users", "11111111-1111-4111-8111-111111111111"],
			"../../../portal.db",
		);
		expect(removedTraversal).toBe(false);
		expect(existsSync(outsideFile)).toBe(true);
		expect(readFileSync(outsideFile, "utf8")).toBe("important-db-bytes");
	});

	it("refuses symlinks pointing outside the uploads directory", async () => {
		const linkPath = join(uploadsDir, "users", "11111111-1111-4111-8111-111111111111", "evil.png");
		symlinkSync(outsideFile, linkPath);

		expect(
			resolveContainedUploadPath(uploadsDir, ["users", "11111111-1111-4111-8111-111111111111", "evil.png"]),
		).toBeNull();
		expect(
			await safeUnlinkUpload(uploadsDir, ["users", "11111111-1111-4111-8111-111111111111"], "evil.png"),
		).toBe(false);
		expect(existsSync(outsideFile)).toBe(true);
	});

	it("deletes a legitimate regular file inside the record directory", async () => {
		const legitName = "legit-avatar.png";
		const legitPath = join(uploadsDir, "users", "11111111-1111-4111-8111-111111111111", legitName);
		writeFileSync(legitPath, "png-bytes");

		expect(
			await safeUnlinkUpload(uploadsDir, ["users", "11111111-1111-4111-8111-111111111111"], legitName),
		).toBe(true);
		expect(existsSync(legitPath)).toBe(false);
	});
});

describe("streamed request body byte limits without Content-Length", () => {
	it("aborts chunked JSON bodies exceeding MAX_JSON_BYTES", async () => {
		const chunk = new Uint8Array(64 * 1024).fill(97); // 'a'
		const stream = streamOfChunks([
			new TextEncoder().encode('{"k":"'),
			chunk,
			chunk,
			chunk,
			chunk,
			chunk, // > 256 KB without Content-Length
			new TextEncoder().encode('"}'),
		]);
		const req = new Request("http://internal/api/test", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: stream,
			duplex: "half",
		} as RequestInit);
		const res = await readJsonBody(req);
		expect(res).toMatchObject({ ok: false, status: 413, code: "BODY_TOO_LARGE" });

		const stream2 = streamOfChunks([chunk, chunk, chunk, chunk, chunk]);
		const req2 = new Request("http://internal/api/test", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: stream2,
			duplex: "half",
		} as RequestInit);
		await expect(readJson(req2)).rejects.toMatchObject({ status: 413, code: "BODY_TOO_LARGE" });
	});

	it("aborts chunked webhook bodies exceeding MAX_WEBHOOK_BYTES", async () => {
		const chunk = new Uint8Array(64 * 1024).fill(120);
		const stream = streamOfChunks([chunk, chunk, chunk, chunk, new Uint8Array(100).fill(120)]);
		const req = new Request("http://internal/api/webhooks/paygate", {
			method: "POST",
			body: stream,
			duplex: "half",
		} as RequestInit);
		const res = await readBoundedText(req, MAX_WEBHOOK_BYTES);
		expect(res).toMatchObject({ ok: false, status: 413, code: "BODY_TOO_LARGE" });
	});

	it("aborts chunked multipart bodies exceeding maxBytes", async () => {
		const chunk = new Uint8Array(1024).fill(65);
		const stream = streamOfChunks([chunk, chunk]);
		const req = new Request("http://internal/api/uploads/users/x/avatar", {
			method: "POST",
			headers: { "Content-Type": "multipart/form-data; boundary=abc" },
			body: stream,
			duplex: "half",
		} as RequestInit);
		const res = await readBoundedFormData(req, 1500);
		expect(res).toMatchObject({ ok: false, status: 413, code: "BODY_TOO_LARGE" });
	});
});

describe("PayGate webhook signature format", () => {
	it("accepts both v1=<hex> and bare <hex> while rejecting invalid values", () => {
		const secret = "s".repeat(32);
		const ts = String(Math.floor(Date.now() / 1000));
		const rawBody = '{"id":"evt_1","type":"payment.paid"}';
		const digest = createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");

		expect(verifyWebhookSignature({ timestamp: ts, rawBody, signatureHeader: `v1=${digest}`, secret }).ok).toBe(true);
		expect(verifyWebhookSignature({ timestamp: ts, rawBody, signatureHeader: digest, secret }).ok).toBe(true);
		expect(verifyWebhookSignature({ timestamp: ts, rawBody, signatureHeader: "not-hex", secret }).ok).toBe(false);
	});
});

describe("Fetch Metadata, trusted proxy, and lookup rate limits", () => {
	it("rejects Sec-Fetch-Site: cross-site even when Origin is absent", () => {
		const req = new Request("https://ieeesahrdaya.com/api/workspace/profile", {
			method: "POST",
			headers: { "Sec-Fetch-Site": "cross-site" },
		});
		expect(
			isMutationOriginAllowed(req, {
				siteUrl: "https://ieeesahrdaya.com",
				requestOrigin: "https://ieeesahrdaya.com",
			}),
		).toBe(false);
	});

	it("trusts CF-Connecting-IP or the rightmost X-Forwarded-For hop only on explicit TRUST_PROXY opt-in (fail closed when unset)", () => {
		const prev = process.env.TRUST_PROXY;
		try {
			// Unset: fail closed, forwarded headers ignored (S-02).
			delete process.env.TRUST_PROXY;
			expect(
				clientKey(
					new Request("http://x/", {
						headers: { "CF-Connecting-IP": "9.9.9.9", "X-Forwarded-For": "1.1.1.1, 2.2.2.2" },
					}),
				),
			).toBe("direct");
			process.env.TRUST_PROXY = "1";
			expect(
				clientKey(
					new Request("http://x/", {
						headers: { "X-Forwarded-For": "1.1.1.1, 2.2.2.2" },
					}),
				),
			).toBe("2.2.2.2");
			expect(
				clientKey(
					new Request("http://x/", {
						headers: { "CF-Connecting-IP": "9.9.9.9", "X-Forwarded-For": "1.1.1.1, 2.2.2.2" },
					}),
				),
			).toBe("9.9.9.9");
			process.env.TRUST_PROXY = "0";
			expect(
				clientKey(
					new Request("http://x/", {
						headers: { "CF-Connecting-IP": "9.9.9.9" },
					}),
				),
			).toBe("direct");
		} finally {
			if (prev === undefined) delete process.env.TRUST_PROXY;
			else process.env.TRUST_PROXY = prev;
		}
	});

	it("rate-limits public lookup routes in their own bucket", () => {
		expect(ruleFor(new Request("http://x/api/certificates/verify-id/IEEESB-2026-PART-ABCDEFGHIJ"))?.bucket).toBe(
			"lookup",
		);
		expect(ruleFor(new Request("http://x/verify?id=IEEESB-2026-PART-ABCDEFGHIJ"))?.bucket).toBe("lookup");
		expect(ruleFor(new Request("http://x/verify"))).toBeNull();
	});
});

describe("real-DB authorization, registration filters, coupon throttling, and session bounds", () => {
	let adminId = "";
	let adminCookie = "";
	let memberId = "";
	let memberCookie = "";
	let eventA = "";
	let eventB = "";

	beforeAll(async () => {
		process.env.SQLITE_PATH = ":memory:";
		process.env.DEPLOY_ENV = "test";
		process.env.APP_SECRET = "test-secret-that-is-at-least-32-bytes-long";
		process.env.GOOGLE_CLIENT_ID = "test";
		process.env.GOOGLE_CLIENT_SECRET = "test";
		rateLimitTesting.reset();

		const adminUser = await users.upsertFromGoogle({
			googleSub: "sub-admin-p1",
			email: "admin-p1@example.test",
			emailVerified: true,
			name: "Admin P1",
		});
		adminId = adminUser.id;
		await query("UPDATE users SET role = 'admin' WHERE id = ?", [adminId]);

		const memberUser = await users.upsertFromGoogle({
			googleSub: "sub-member-p1",
			email: "member-p1@example.test",
			emailVerified: true,
			name: "Member P1",
		});
		memberId = memberUser.id;

		const adminSess = await startSession(adminId, new Request("https://example.test/"));
		adminCookie = adminSess.cookie.split(";")[0] ?? "";
		const memberSess = await startSession(memberId, new Request("https://example.test/"));
		memberCookie = memberSess.cookie.split(";")[0] ?? "";

		eventA = "11111111-aaaa-4111-8111-111111111111";
		eventB = "22222222-bbbb-4222-8222-222222222222";
		await query(
			`INSERT INTO events (id, title, slug, date, status, registration_open, registration_mode, base_fee_paise)
			 VALUES (?, 'Event A', 'event-a', '2027-01-10T10:00:00.000Z', 'published', 1, 'internal', 10000),
			        (?, 'Event B', 'event-b', '2027-01-12T10:00:00.000Z', 'published', 1, 'internal', 0)`,
			[eventA, eventB],
		);
		await query(
			`INSERT INTO registrations (id, user_id, event_id, user_name, user_email, registration_status, payment_status, registration_source, registration_date, final_fee_paise)
			 VALUES ('reg-a1', ?, ?, 'Alice A', 'alice@example.test', 'confirmed', 'paid', 'self_service', '2026-12-01T10:00:00.000Z', 10000),
			        ('reg-b1', ?, ?, 'Bob B', 'bob@example.test', 'confirmed', 'not_required', 'admin', '2026-12-05T10:00:00.000Z', 0)`,
			[memberId, eventA, memberId, eventB],
		);
	});

	afterAll(async () => {
		await closeDatabase();
	});

	it("has no generic records surface left to write through", async () => {
		// The endpoint is deleted, not merely read-only: no route module, no
		// mount in routes.ts. A write attempt is a 404 at the router.
		const routes = readFileSync(resolve(process.cwd(), "src/routes.ts"), "utf8");
		expect(routes).not.toContain("api/records");
		expect(existsSync(resolve(process.cwd(), "src/routes/api.records.$name.ts"))).toBe(false);
		expect(await users.findById(memberId)).toBeDefined();
	});

	it("has no hard-delete command, and refuses a path in an artwork column", async () => {
		// The workspace has named commands, not row edits: there is no delete
		// intent at all, so an event is archived and its records stay.
		const delRes = await eventWorkspaceAction({
			request: new Request(`https://example.test/admin/events/${eventA}`, {
				method: "POST",
				headers: { Cookie: adminCookie, "Content-Type": "application/x-www-form-urlencoded" },
				body: "intent=delete",
			}),
			params: { id: eventA },
			context: {},
		} as never);
		expect(delRes).toMatchObject({ ok: false });
		expect(await users.findById(memberId)).toBeDefined();

		// An action answers a refusal by throwing the Response React Router serves.
		const fileRes = await websiteAction({
			request: new Request("https://example.test/admin/website", {
				method: "POST",
				headers: { Cookie: adminCookie, "Content-Type": "application/x-www-form-urlencoded" },
				body: new URLSearchParams({ intent: "society-save", societyId: "", name: "S", slug: "s-sec", logo: "../../../portal.db" }).toString(),
			}),
			params: {},
			context: {},
		} as never).catch((error: unknown) => error);
		expect(fileRes).toBeInstanceOf(Response);
		expect((fileRes as Response).status).toBe(400);
	});

	it("filters the registration queue by event, source and registration date", async () => {
		const actor = { id: adminId, role: "admin" };
		const byEvent = await listRegistrations(actor, { eventId: eventA });
		expect(byEvent.registrations.map((row) => row.id)).toEqual(["reg-a1"]);

		const byDateAndSource = await listRegistrations(actor, {
			source: "admin",
			registeredFrom: "2026-12-04T00:00:00.000Z",
			registeredTo: "2026-12-06T23:59:59.999Z",
		});
		expect(byDateAndSource.registrations.map((row) => row.id)).toEqual(["reg-b1"]);
	});

	it("returns opaque coupon errors and throttles repeated coupon attempts on pricing-preview", async () => {
		const preview = (couponCode: string) => registerAction({
			request: new Request("https://example.test/register/x", {
				method: "POST",
				headers: { Cookie: memberCookie, "Content-Type": "application/x-www-form-urlencoded" },
				body: new URLSearchParams({ intent: "pricing-preview", eventId: eventA, couponCode }).toString(),
			}),
			params: {},
			context: {},
		} as never);
		for (let i = 0; i < 10; i += 1) {
			const res = await preview(`GUESS${i}`);
			expect(res).toMatchObject({ ok: false, status: 400, code: "COUPON_NOT_APPLICABLE" });
		}
		const throttled = await preview("GUESS11");
		expect(throttled).toMatchObject({ ok: false, status: 429 });
	});

	it("refuses price changes on a free event without changing legacy payment amounts", async () => {
		await expect(updateCatalogRecord({id:adminId,role:"admin"},"events",eventB,{price:100,baseFeePaise:10000})).rejects.toMatchObject({code:"FREE_EVENTS_ONLY"});
		expect((await query("SELECT base_fee_paise FROM events WHERE id IN (?,?) ORDER BY id", [eventA,eventB])).rows).toEqual([{base_fee_paise:10000},{base_fee_paise:0}]);
	});

	it("rechecks the reviewed audience and records an announcement only once, without dispatch", async () => {
		const message = {audience:"confirmed", event:eventB,subject:"Meeting reminder", body:"Room <B>"};
		const submit = (data:Record<string,string>) => announce(new Request("https://example.test/admin/mail/compose",{method:"POST",headers:{Cookie:adminCookie},body:new URLSearchParams({...message,...data})}));
		const preview = await submit({intent:"preview"});
		if (preview.step !== "preview") throw new Error("Missing review");
		const approval = {intent:"queue",fingerprint:preview.fingerprint,id:preview.id};
		await expect(submit({...approval, body:"Room A"})).rejects.toMatchObject({code:"REVIEW_AGAIN"});
		await query("UPDATE registrations SET user_email='changed@example.test' WHERE id='reg-b1'");
		await expect(submit(approval)).rejects.toMatchObject({code:"REVIEW_AGAIN"});
		await query("UPDATE registrations SET user_email='bob@example.test' WHERE id='reg-b1'");
		await expect(submit(approval)).resolves.toMatchObject({step:"done",count:1,simulated:true});
		await expect(submit(approval)).rejects.toMatchObject({code:"ALREADY_QUEUED"});
		const rows = (await query<OutboxRow>("SELECT * FROM notification_outbox WHERE announcement_id=?", [preview.id])).rows;
		expect(rows).toHaveLength(1);
		expect(rows[0]?.status).toBe("stubbed");
		expect((await renderOutboxRow(rows[0]!)).template.html).toContain("&lt;B&gt;");
		await query("UPDATE registrations SET user_email='changed@example.test' WHERE id='reg-b1'");
		await expect(renderOutboxRow(rows[0]!)).rejects.toThrow(/no longer eligible/);
		await query("UPDATE registrations SET user_email='bob@example.test' WHERE id='reg-b1'");
	});

	it("revokes user sessions on role change and enforces absolute session age", async () => {
		const temp = await users.upsertFromGoogle({
			googleSub: "sub-temp-p1",
			email: "temp-p1@example.test",
			emailVerified: true,
			name: "Temp",
		});
		const sess = await startSession(temp.id, new Request("https://example.test/"));
		const cookie = sess.cookie.split(";")[0] ?? "";
		expect(await getSessionUser(new Request("https://example.test/", { headers: { Cookie: cookie } }))).not.toBeNull();

		await expect(changeUserRole({ id: adminId, role: "admin" }, temp.id, "content")).rejects.toMatchObject({code:"INVALID_ROLE"});
		await changeUserRole({ id: adminId, role: "admin" }, temp.id, "execom");
		expect(await getSessionUser(new Request("https://example.test/", { headers: { Cookie: cookie } }))).toBeNull();

		const sess2 = await startSession(temp.id, new Request("https://example.test/"));
		const cookie2 = sess2.cookie.split(";")[0] ?? "";
		// Backdate created_at beyond absolute cap (90+ days).
		await query("UPDATE sessions SET created_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", [sess2.session.id]);
		expect(await getSessionUser(new Request("https://example.test/", { headers: { Cookie: cookie2 } }))).toBeNull();
		expect(await sessions.findById(sess2.session.id)).toBeUndefined();
	});
});
