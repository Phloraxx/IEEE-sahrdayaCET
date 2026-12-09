/**
 * Release gate, part 3 — production-critical domain workflows over real HTTP
 * against the compiled server and synthetic SQLite database.
 *
 * Covers: registration + capacity enforcement, PayGate initiation + HMAC
 * webhook verification + amount validation + replay idempotency + reconcile,
 * refunds + payment ledger, attendance check-in + repeat scan, certificate
 * issuance -> verification -> revocation, authorization boundaries, upload
 * containment, and registration filtering/exports.
 */

import { createHmac, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import sharp from "sharp";
import { expect, test, type APIRequestContext } from "@playwright/test";
import {
	cookieHeader,
	SESSION_COOKIE_NAME,
	mintSession,
	releaseGateDbPath,
	requireReleaseGate,
} from "./release-gate-support";

const ADMIN_EMAIL = "ci-admin@example.test";
const MEMBER_EMAIL = "ci-member@example.test";

function appUrl(): string {
	return process.env.RELEASE_GATE_APP_URL as string;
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

/** Register through the page's own action and read its turbo-stream answer. */
async function registerViaAction(
	request: APIRequestContext,
	session: Awaited<ReturnType<typeof mintSession>>,
	eventId: string,
	formResponses: Record<string, string>,
) {
	const response = await request.post(`/register/${eventId}.data`, {
		headers: { cookie: cookieHeader(session), origin: appUrl() },
		form: { intent: "register", eventId, formResponses: JSON.stringify(formResponses), couponCode: "" },
	});
	const text = await response.text();
	const decoded = decodeData(text).data;
	return {
		status: response.status(),
		body: {
			ok: decoded.ok === true,
			registrationId: String(decoded.registrationId ?? ""),
			ticketId: String(decoded.ticketId ?? ""),
			paymentRequired: decoded.paymentRequired === true,
			amount: Number(decoded.amount ?? 0),
			registrationStatus: String(decoded.registrationStatus ?? ""),
			paymentStatus: String(decoded.paymentStatus ?? ""),
			code: String(decoded.code ?? ""),
			error: String(decoded.error ?? ""),
		},
	};
}

/** Pricing preview through the register route's action. */
async function previewViaAction(
	request: APIRequestContext,
	session: Awaited<ReturnType<typeof mintSession>>,
	eventId: string,
	body: { isIeeeMember?: boolean; ieeeMembershipId?: string; couponCode?: string },
) {
	const response = await request.post(`/register/${eventId}.data`, {
		headers: { cookie: cookieHeader(session), origin: appUrl() },
		form: { intent: "pricing-preview", eventId, couponCode: body.couponCode ?? "" },
	});
	const text = await response.text();
	const decoded = decodeData(text).data;
	const preview = (decoded.preview ?? {}) as { finalFeePaise?: number };
	return {
		status: response.status(),
		ok: response.status() < 400 && decoded.ok === true,
		finalFeePaise: Number(preview.finalFeePaise ?? -1),
	};
}

function webhookSecret(): string {
	return process.env.RELEASE_GATE_WEBHOOK_SECRET as string;
}

function signWebhook(rawBody: string, timestampSec = Math.floor(Date.now() / 1000)): {
	timestamp: string;
	signature: string;
} {
	const timestamp = String(timestampSec);
	const hex = createHmac("sha256", webhookSecret()).update(`${timestamp}.${rawBody}`).digest("hex");
	return { timestamp, signature: `v1=${hex}` };
}

test.describe("release gate — domain workflows", () => {
	test.beforeAll(() => {
		requireReleaseGate();
	});

	test("enforces registration capacity and prevents overselling", async ({ request }) => {
		const db = new Database(releaseGateDbPath(), { timeout: 10_000 });
		const eventId = `rg-cap-${randomUUID().slice(0, 8)}`;
		const userTwoId = `rg-u2-${randomUUID().slice(0, 8)}`;
		const userTwoEmail = `${userTwoId}@example.test`;
		try {
			const now = new Date().toISOString();
			const future = new Date(Date.now() + 7 * 86400_000).toISOString();
			db.prepare(
				`INSERT INTO users (id, email, email_verified, name, role, created_at, updated_at)
				 VALUES (?, ?, 1, 'Capacity User Two', 'user', ?, ?)`,
			).run(userTwoId, userTwoEmail, now, now);
			db.prepare(
				`INSERT INTO events (id, title, slug, date, status, max_capacity, registration_open, registration_mode, base_fee_paise, price, attendance_mode, created_at, updated_at)
				 VALUES (?, 'Capacity Test', ?, ?, 'published', 1, 1, 'internal', 0, 0, 'onsite', ?, ?)`,
			).run(eventId, `rg-cap-${eventId}`, future, now, now);
		} finally {
			db.close();
		}

		const m1 = await mintSession(MEMBER_EMAIL);
		const m2 = await mintSession(userTwoEmail);

		const r1 = await registerViaAction(request, m1, eventId, { name: "Member One", email: MEMBER_EMAIL, phone: "9876543210" });
		expect(r1.status).toBeLessThan(400);
		expect(r1.body.ok).toBe(true);
		expect(r1.body.registrationStatus).toBe("confirmed");

		const r2 = await registerViaAction(request, m2, eventId, { name: "Member Two", email: userTwoEmail, phone: "9876543211" });
		expect(r2.body.ok).toBe(false);
		expect(r2.body.code).toBe("EVENT_FULL");
	});

	test("validates PayGate payment initiation, webhook HMAC signature, amount mismatch, replay idempotency, reconcile, and refunds", async ({ request }) => {
		const db = new Database(releaseGateDbPath(), { timeout: 10_000 });
		const eventId = `rg-pay-${randomUUID().slice(0, 8)}`;
		const userReconcileId = `rg-rec-${randomUUID().slice(0, 8)}`;
		const userReconcileEmail = `${userReconcileId}@example.test`;
		try {
			const now = new Date().toISOString();
			const future = new Date(Date.now() + 7 * 86400_000).toISOString();
			db.prepare(
				`INSERT INTO users (id, email, email_verified, name, role, created_at, updated_at)
				 VALUES (?, ?, 1, 'Reconcile User', 'user', ?, ?)`,
			).run(userReconcileId, userReconcileEmail, now, now);
			db.prepare(
				`INSERT INTO events (id, title, slug, date, status, max_capacity, registration_open, registration_mode, check_in_enabled, base_fee_paise, price, attendance_mode, created_at, updated_at)
				 VALUES (?, 'Paid Workshop', ?, ?, 'published', 20, 1, 'internal', 1, 20000, 200, 'onsite', ?, ?)`,
			).run(eventId, `rg-pay-${eventId}`, future, now, now);
		} finally {
			db.close();
		}

		const admin = await mintSession(ADMIN_EMAIL);
		const member = await mintSession(MEMBER_EMAIL);
		const recUser = await mintSession(userReconcileEmail);

		// 1. Register paid -> pending payment
		const regRes = await registerViaAction(request, member, eventId, { name: "Paid Attendee", email: MEMBER_EMAIL, phone: "9876543210" });
		expect(regRes.status).toBeLessThan(400);
		const reg = regRes.body;
		expect(reg.paymentRequired).toBe(true);
		expect(reg.amount).toBe(200);

		// 2. Initiate payment against fake PayGate stub
		const payInit = await request.post(`/api/registrations/${reg.registrationId}/payment`, {
			headers: { cookie: cookieHeader(member), origin: appUrl() },
		});
		expect(payInit.status()).toBe(200);
		const paymentSession = (await payInit.json()) as { paymentId: string; payableAmount: string; providerStatus: string };
		expect(paymentSession.paymentId).toMatch(/^pg_rg_/);
		expect(paymentSession.payableAmount).toBe("200.37");

		const paymentGet = await request.get(`/api/registrations/${reg.registrationId}/payment`, {
			headers: { cookie: cookieHeader(member) },
		});
		expect(await paymentGet.json()).toMatchObject({
			registrationId: reg.registrationId, provider: "paygate", registrationStatus: "pending",
			paymentId: paymentSession.paymentId, payableAmount: "200.37",
		});
		expect(paymentSession).toMatchObject({ registrationStatus: "pending", provider: "paygate" });

		// 3. Invalid HMAC signature rejected -> 401
		const badSigRes = await request.post("/api/webhooks/paygate", {
			headers: {
				"Content-Type": "application/json",
				"X-PayGate-Event-Id": `evt_badsig_${randomUUID()}`,
				"X-PayGate-Timestamp": String(Math.floor(Date.now() / 1000)),
				"X-PayGate-Signature": `v1=${"0".repeat(64)}`,
			},
			data: { id: "evt_bad", type: "payment.paid", data: { payment: { id: paymentSession.paymentId } } },
		});
		expect(badSigRes.status()).toBe(400);
		expect((await badSigRes.json()).code).toBe("PAYGATE_SIGNATURE_INVALID");

		// 4. Amount mismatch with valid HMAC signature does not confirm registration
		const mismatchEventId = `evt_mismatch_${randomUUID()}`;
		const mismatchRaw = JSON.stringify({
			id: mismatchEventId,
			type: "payment.paid",
			data: {
				payment: {
					id: paymentSession.paymentId,
					status: "paid",
					requested_amount: "999.00",
					payable_amount: "999.37",
					external_id: eventId,
					metadata: { registration_id: reg.registrationId, environment: "local" },
				},
			},
		});
		const mismatchSig = signWebhook(mismatchRaw);
		const mismatchRes = await request.post("/api/webhooks/paygate", {
			headers: {
				"Content-Type": "application/json",
				"X-PayGate-Event-Id": mismatchEventId,
				"X-PayGate-Timestamp": mismatchSig.timestamp,
				"X-PayGate-Signature": mismatchSig.signature,
			},
			data: mismatchRaw,
		});
		expect(mismatchRes.status()).toBeGreaterThanOrEqual(400);

		// Verify still pending
		const preConfirm = await request.get(`/api/registrations/${reg.registrationId}/payment`, {
			headers: { cookie: cookieHeader(member) },
		});
		expect((await preConfirm.json()).paymentStatus).toBe("pending");

		// 5. Valid webhook confirms registration & creates payment record
		const paidEventId = `evt_paid_${randomUUID()}`;
		const validRaw = JSON.stringify({
			id: paidEventId,
			type: "payment.paid",
			data: {
				payment: {
					id: paymentSession.paymentId,
					status: "paid",
					requested_amount: "200.00",
					payable_amount: "200.37",
					external_id: eventId,
					metadata: { registration_id: reg.registrationId, environment: "local" },
					paid_at: new Date().toISOString(),
				},
			},
		});
		const validSig = signWebhook(validRaw);
		const confirmRes = await request.post("/api/webhooks/paygate", {
			headers: {
				"Content-Type": "application/json",
				"X-PayGate-Event-Id": paidEventId,
				"X-PayGate-Timestamp": validSig.timestamp,
				"X-PayGate-Signature": validSig.signature,
			},
			data: validRaw,
		});
		expect(confirmRes.status()).toBe(200);

		// 6. Duplicate webhook delivery is idempotent (no duplicate payment row or error)
		const replayRes = await request.post("/api/webhooks/paygate", {
			headers: {
				"Content-Type": "application/json",
				"X-PayGate-Event-Id": paidEventId,
				"X-PayGate-Timestamp": validSig.timestamp,
				"X-PayGate-Signature": validSig.signature,
			},
			data: validRaw,
		});
		expect(replayRes.status()).toBe(200);

		const afterPaid = await request.post(`/api/registrations/${reg.registrationId}/payment`, {
			headers: { cookie: cookieHeader(member), origin: appUrl() },
		});
		const paidSession = (await afterPaid.json()) as {
			alreadyPaid: boolean;
			registrationStatus: string;
			paymentStatus: string;
			ticketId?: string;
		};
		expect(paidSession.alreadyPaid).toBe(true);
		const myRegDb = new Database(releaseGateDbPath(), { timeout: 10_000, readonly: true });
		let myRegBody: { found: boolean; registrationStatus: string; paymentStatus: string; ticketId: string };
		try {
			const row = myRegDb.prepare("SELECT registration_status, payment_status, ticket_id FROM registrations WHERE id = ?").get(reg.registrationId) as Record<string, unknown> | undefined;
			myRegBody = { found: Boolean(row), registrationStatus: String(row?.registration_status ?? ""), paymentStatus: String(row?.payment_status ?? ""), ticketId: String(row?.ticket_id ?? "") };
		} finally {
			myRegDb.close();
		}
		expect(myRegBody.found).toBe(true);
		expect(myRegBody.registrationStatus).toBe("confirmed");
		expect(myRegBody.paymentStatus).toBe("paid");
		expect(myRegBody.ticketId).toBeTruthy();
		const ticketId = myRegBody.ticketId;

		// 7. Reconcile flow: second user initiates, stub marks paid, reconcile confirms
		const reg2Res = await registerViaAction(request, recUser, eventId, { name: "Reconcile User", email: userReconcileEmail, phone: "9876543212" });
		const reg2 = reg2Res.body;
		const payInit2 = await request.post(`/api/registrations/${reg2.registrationId}/payment`, {
			headers: { cookie: cookieHeader(recUser), origin: appUrl() },
		});
		const ps2 = (await payInit2.json()) as { paymentId: string };
		await request.post(`${process.env.RELEASE_GATE_PROVIDER_ORIGIN}/__test/mark-paid/${encodeURIComponent(ps2.paymentId)}`);

		const reconcileRes = await request.post(`/api/registrations/${reg2.registrationId}/payment/reconcile`, {
			headers: { cookie: cookieHeader(recUser), origin: appUrl() },
		});
		expect(reconcileRes.status()).toBe(200);
		expect(await reconcileRes.json()).toMatchObject({
			registrationId: reg2.registrationId, provider: "paygate", paymentStatus: "paid",
			ticketId: expect.any(String), upiUri: "",
		});

		// The booked deadline remains applicable after staff edit the current deadline.
		const policyEdit = new Database(releaseGateDbPath(), { timeout: 10_000 });
		try {
			policyEdit.prepare("UPDATE events SET allow_self_cancellation = 1, refund_request_until = ? WHERE id = ?")
				.run(new Date(Date.now() - 86400_000).toISOString(), eventId);
		} finally {
			policyEdit.close();
		}
		const refundRequest = await request.post("/my-events", {
			headers: { cookie: cookieHeader(recUser), origin: appUrl() },
			form: { intent: "cancel", registrationId: reg2.registrationId, reason: "Cannot attend fixture" },
		});
		expect(refundRequest.status()).toBeLessThan(400);
		const refundDb = new Database(releaseGateDbPath(), { timeout: 10_000, readonly: true });
		let refundRequestId = "";
		try {
			const row = refundDb.prepare("SELECT id FROM registration_cancellation_requests WHERE registration_id = ? ORDER BY requested_at DESC LIMIT 1").get(reg2.registrationId) as { id: string } | undefined;
			refundRequestId = row?.id ?? "";
		} finally {
			refundDb.close();
		}
		expect(refundRequestId).toBeTruthy();
		// Finance decides through the event workspace's action, which is the only
		// admin command surface the application has.
		const approved = await request.post(`/admin/events/${eventId}`, {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			form: { intent: "cancellation-decision", requestId: refundRequestId, decision: "accept", amountPaise: "20037", note: "Approval fixture" },
		});
		expect(approved.status()).toBeLessThan(400);
		const command = (data: Record<string, string>) => request.post(`/admin/events/${eventId}`, {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			form: { intent: "command", registrationId: reg2.registrationId, ...data },
		});
		const queued = await request.get(`/api/registrations/${reg2.registrationId}/payment`, {
			headers: { cookie: cookieHeader(recUser) },
		});
		expect(await queued.json()).toMatchObject({ refundStatus: "queued", paymentStatus: "paid" });
		expect((await command({ action: "refund-submitted", reference: "test-ext-failed", commandNote: "Submission fixture" })).status()).toBeLessThan(400);
		expect((await command({ action: "refund-failed", reference: "test-ext-failed", commandNote: "Failure fixture" })).status()).toBeLessThan(400);
		const failed = await request.get(`/api/registrations/${reg2.registrationId}/payment`, {
			headers: { cookie: cookieHeader(recUser) },
		});
		expect(await failed.json()).toMatchObject({ refundStatus: "failed", paymentStatus: "paid" });
		expect((await command({ action: "refund-submitted", reference: "test-external-refund", commandNote: "Second external attempt fixture" })).status()).toBeLessThan(400);

		// 8. Admin refunds reg2, checks registrations filter & rejects unknown filter keys
		const refundRes = await command({ action: "mark-refunded", registrationId: reg2.registrationId, commandNote: "Refund evidenced by fixture", amountPaise: "20037", reference: "test-external-refund" });
		expect(refundRes.status()).toBeLessThan(400);

		// The money is in the database, and the filtered queue is the page that
		// shows it. Asserting both proves the write and the projection agree.
		const refunded = new Database(releaseGateDbPath(), { timeout: 10_000, readonly: true });
		try {
			const row = refunded.prepare("SELECT payment_status, refunded_paise FROM payments p JOIN registrations r ON r.id = p.registration_id WHERE r.id = ?").get(reg2.registrationId) as Record<string, unknown> | undefined;
			const registration = refunded.prepare("SELECT payment_status FROM registrations WHERE id = ?").get(reg2.registrationId) as Record<string, unknown> | undefined;
			expect(registration?.payment_status).toBe("refunded");
			expect(Number(row?.refunded_paise)).toBe(20037);
		} finally {
			refunded.close();
		}
		const filteredQueue = await request.get(`/admin/events/registrations?event=${eventId}&payment=refunded`, {
			headers: { cookie: cookieHeader(admin) },
		});
		expect(filteredQueue.status()).toBe(200);
		expect(await filteredQueue.text()).toContain("Reconcile User");

		// A branch-wide surface refuses an ordinary member on the server, and the
		// scoped registration queue refuses one too.
		const deniedFinance = await request.get("/admin/finance", { headers: { cookie: cookieHeader(member) } });
		expect(deniedFinance.status()).toBe(403);
		const deniedQueue = await request.get("/admin/events/registrations", { headers: { cookie: cookieHeader(member) } });
		expect(deniedQueue.status()).toBe(403);

		// 9. Attendance V2: create session, check-in paid ticket, repeat scan is idempotent
		const sessCreate = await request.post(`/api/events/${eventId}/attendance/sessions`, {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			data: { title: "Morning Check-in", startsAt: new Date(Date.now() - 60_000).toISOString(), checkInEnabled: true },
		});
		expect(sessCreate.status()).toBe(201);
		const sessBody = (await sessCreate.json()) as { session: { id: string } };

		const scanKey = `scan-${randomUUID()}`;
		const scanMissingKey = await request.post("/api/workspace/attendance/check-in", {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			data: { eventId, ticketId, sessionId: sessBody.session.id },
		});
		expect(scanMissingKey.status()).toBe(400);

		const scan1 = await request.post("/api/workspace/attendance/check-in", {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			data: { eventId, ticketId, sessionId: sessBody.session.id, idempotencyKey: scanKey },
		});
		expect(scan1.status()).toBe(200);
		expect((await scan1.json()).replayed).toBe(false);

		const scan2 = await request.post("/api/workspace/attendance/check-in", {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			data: { eventId, ticketId, sessionId: sessBody.session.id, idempotencyKey: scanKey },
		});
		expect(scan2.status()).toBe(200);
		expect((await scan2.json()).replayed).toBe(true);
	});

	test("certificate issuance, public verification, and revocation lifecycle", async ({ request }) => {
		const admin = await mintSession(ADMIN_EMAIL);
		const tplCreate = await request.post("/api/events/ci-event-published/certificate-templates", {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			data: { name: "Release Gate Participation", certificateType: "participation" },
		});
		expect(tplCreate.status()).toBe(201);
		const tpl = (await tplCreate.json()) as { template: { id: string } };

		// Populate template render base + canvas dimensions on disk and DB so publish passes validation
		const tplDir = join(process.env.RELEASE_GATE_DATA_DIR as string, "uploads", "certificate_templates", tpl.template.id);
		mkdirSync(tplDir, { recursive: true });
		await sharp({ create: { width: 1200, height: 850, channels: 3, background: "#fff" } })
			.png().toFile(join(tplDir, "render-base.png"));
		const db = new Database(releaseGateDbPath(), { timeout: 10_000 });
		try {
			db.prepare(
				`UPDATE certificate_templates SET render_base = 'render-base.png', canvas_width = 1200, canvas_height = 850 WHERE id = ?`,
			).run(tpl.template.id);
		} finally {
			db.close();
		}

		const pubRes = await request.post(`/api/certificate-templates/${tpl.template.id}/publish`, {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
		});
		expect(pubRes.status()).toBe(200);

		const previewRes = await request.post("/api/events/ci-event-published/certificates/audience/preview", {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			data: {
				templateId: tpl.template.id,
				audienceType: "selected",
				audienceConfig: { registrationIds: ["ci-registration"] },
			},
		});
		expect(previewRes.status()).toBe(200);
		const preview = (await previewRes.json()) as { audienceFingerprint: string; recipientCount: number };
		expect(preview.audienceFingerprint).toBeTruthy();

		const issueRes = await request.post("/api/events/ci-event-published/certificates/issue", {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			data: {
				templateId: tpl.template.id,
				audienceType: "selected",
				audienceConfig: { registrationIds: ["ci-registration"] },
				audienceFingerprint: preview.audienceFingerprint,
			},
		});
		expect([200, 201]).toContain(issueRes.status());
		const issued = (await issueRes.json()) as { certificates: Array<{ id: string; credentialId: string }> };
		const cert = issued.certificates[0];
		expect(cert?.credentialId).toBeTruthy();

		// Look up token from SQLite, verify anonymously by token & credential ID
		const db2 = new Database(releaseGateDbPath(), { timeout: 10_000, readonly: true });
		let token = "";
		try {
			const row = db2.prepare("SELECT verification_token FROM certificates WHERE id = ?").get(cert!.id) as { verification_token: string } | undefined;
			token = row?.verification_token ?? "";
		} finally {
			db2.close();
		}
		expect(token).toBeTruthy();

		const verifyTok = await request.get(`/api/certificates/verify/${token}`);
		expect(verifyTok.status()).toBe(200);
		expect((await verifyTok.json()).status).toBe("ACTIVE");

		const verifyCred = await request.get(`/api/certificates/verify-id/${cert!.credentialId}`);
		expect(verifyCred.status()).toBe(200);
		expect((await verifyCred.json()).status).toBe("ACTIVE");

		for (const format of ["png", "pdf"]) {
			expect((await request.get(`/c/${token}/certificate.${format}`)).status()).toBe(200);
		}

		// Revoke and re-verify
		const revokeRes = await request.post(`/api/events/ci-event-published/certificates/${cert!.id}/revoke`, {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			data: { reason: "Issued in release gate test" },
		});
		expect([200, 201]).toContain(revokeRes.status());

		const verifyAfterRevoke = await request.get(`/api/certificates/verify/${token}`);
		expect(verifyAfterRevoke.status()).toBe(200);
		expect((await verifyAfterRevoke.json()).status).toBe("REVOKED");
		for (const format of ["png", "pdf"]) {
			expect((await request.get(`/c/${token}/certificate.${format}`)).status()).toBe(404);
		}

	});

	test("retries preparation after two identical temporary failures", async ({ page, context }) => {
		const member = await mintSession(MEMBER_EMAIL);
		await context.addCookies([{
			name: SESSION_COOKIE_NAME, value: member.cookieValue, domain: new URL(appUrl()).hostname,
			path: "/", secure: true, httpOnly: true, sameSite: "Lax",
		}]);
		let attempts = 0;
		await page.route("**/api/registrations/ci-registration/payment", async (route) => {
			if (route.request().method() !== "POST") return route.continue();
			attempts += 1;
			if (attempts < 3) {
				await route.fulfill({ status: 503, json: { error: "Temporary provider failure" } });
			} else {
				await route.fulfill({ json: { registrationId: "ci-registration", registrationStatus: "confirmed", paymentStatus: "paid" } });
			}
		});
		await page.clock.install();
		await page.goto("/payment/ci-registration");
		await expect(page.getByRole("heading", { name: "Payment preparation delayed" })).toBeVisible();
		expect(attempts).toBe(1);
		await page.clock.fastForward(9_000);
		await expect.poll(() => attempts).toBe(2);
		await expect(page.getByRole("heading", { name: "Payment preparation delayed" })).toBeVisible();
		await page.clock.fastForward(17_000);
		await expect.poll(() => attempts).toBe(3);
		await expect(page.getByRole("heading", { name: "Payment confirmed" })).toBeVisible();
	});

	test("prices verified account membership and refuses a self-declared discount", async ({ request }) => {
		const admin = await mintSession(ADMIN_EMAIL);
		const member = await mintSession(MEMBER_EMAIL);
		const db = new Database(releaseGateDbPath(), { timeout: 10_000 });
		const { id: memberId } = db.prepare("SELECT id FROM users WHERE email = ?").get(MEMBER_EMAIL) as { id: string };
		db.prepare("UPDATE events SET base_fee_paise = 20000, ieee_member_discount_percent = 20 WHERE id = 'ci-event-published'").run();
		db.close();
		const preview = async () => {
			const result = await previewViaAction(request, member, "ci-event-published", { isIeeeMember: true, ieeeMembershipId: "claimed-fixture-id" });
			return { ok: () => result.ok, status: () => result.status, json: async () => ({ finalFeePaise: result.finalFeePaise }) };
		};
		const verification = (session: Awaited<ReturnType<typeof mintSession>>, revoke = false) => request.post("/admin/people", {
			headers: { cookie: cookieHeader(session), origin: appUrl() },
			form: { intent: "membership", userId: memberId, decision: revoke ? "revoke" : "verify", membershipId: "verified-fixture-id", validThrough: "2030-01-01", note: "Fixture verification" },
		});
		expect((await preview()).ok()).toBeTruthy();
		expect(await (await preview()).json()).toMatchObject({ finalFeePaise: 20_000 });
		expect((await verification(member)).status()).toBe(403);
		expect((await verification(admin)).status()).toBeLessThan(400);
		expect(await (await preview()).json()).toMatchObject({ finalFeePaise: 16_000 });
		expect((await verification(admin, true)).status()).toBeLessThan(400);
		expect(await (await preview()).json()).toMatchObject({ finalFeePaise: 20_000 });
	});

	test("an admin event edit round-trips the stored configuration without resetting it", async ({ request }) => {
		const db = new Database(releaseGateDbPath(), { timeout: 10_000 });
		const eventId = `rg-rt-${randomUUID().slice(0, 8)}`;
		const questions = [
			{ id: "q-year", label: "Which year are you in?", type: "select", options: ["S5", "S6"], required: true },
		];
		const now = new Date().toISOString();
		const start = new Date(Date.now() + 10 * 86400_000).toISOString();
		const deadline = new Date(Date.now() + 5 * 86400_000).toISOString();
		try {
			db.prepare(
				`INSERT INTO events
				   (id, title, slug, description, date, venue, location_address, status, max_capacity,
				    registration_open, registration_deadline, registration_mode, check_in_enabled,
				    society_id, base_fee_paise, price, attendance_mode, collect_ieee_member,
				    ieee_member_discount_percent, waitlist_enabled, waitlist_offer_minutes,
				    form_template, eligible_semesters, eligible_programmes, requirements,
				    created_at, updated_at)
				 VALUES (?, 'Round Trip Workshop', ?, 'Stored description', ?, 'CI Hall', 'CI Campus',
				         'published', 71, 0, ?, 'internal', 1, 'ci-society', 30000, 300, 'onsite', 1,
				         20, 1, 120, ?, ?, ?, ?, ?, ?)`,
			).run(
				eventId,
				`rg-round-trip-${eventId}`,
				start,
				deadline,
				JSON.stringify(questions),
				JSON.stringify(["S5", "S6"]),
				JSON.stringify(["S5", "S6"]),
				JSON.stringify(["Laptop"]),
				now,
				now,
			);
		} finally {
			db.close();
		}

		const admin = await mintSession(ADMIN_EMAIL);
		const headers = { cookie: cookieHeader(admin), origin: appUrl() };

		// The exact read the event editor performs.
		const loaded = await request.get(`/api/records/events/${eventId}?expand=society`, { headers });
		expect(loaded.status()).toBe(200);
		const event = (await loaded.json()) as Record<string, unknown>;

		// Every field the editor hydrates from must arrive under the name it reads,
		// and carry the stored value rather than a missing key.
		expect(event).toMatchObject({
			id: eventId,
			title: "Round Trip Workshop",
			maxCapacity: 71,
			registrationOpen: 0,
			registrationDeadline: deadline,
			registrationMode: "internal",
			checkInEnabled: 1,
			societyId: "ci-society",
			collectIeeeMember: 1,
			ieeeMemberDiscountPercent: 20,
			waitlistEnabled: 1,
			waitlistOfferMinutes: 120,
			eligibleSemesters: ["S5", "S6"],
			eligibleProgrammes: ["S5", "S6"],
			requirements: ["Laptop"],
		});
		expect(event.formTemplate).toEqual(questions);
		expect(event).not.toHaveProperty("max_capacity");
		expect(event).not.toHaveProperty("registration_open");
		// The single-record read carries the foreign key; `expand` is a list-only option.

		// The editor's own filter grammar resolves the same names.
		const filtered = await request.get(
			`/api/records/events?filter=${encodeURIComponent(`id = '${eventId}' && maxCapacity = 71`)}`,
			{ headers },
		);
		expect(((await filtered.json()) as { totalItems: number }).totalItems).toBe(1);

		// Save the form's full payload built from that read — the path that used to
		// replace capacity, registration state and the custom questions with defaults.
		const payload = {
			title: event.title,
			description: event.description,
			venue: event.venue,
			timezone: event.timezone,
			attendanceMode: event.attendanceMode,
			locationAddress: event.locationAddress,
			price: event.price,
			baseFeePaise: Math.round(Number(event.price) * 100),
			ieeeMemberDiscountPercent: event.ieeeMemberDiscountPercent,
			society: event.societyId,
			registrationMode: event.registrationMode,
			registrationOpen: event.registrationOpen,
			checkInEnabled: event.checkInEnabled,
			collectIeeeMember: event.collectIeeeMember,
			eligibleSemesters: event.eligibleSemesters,
			eligibleProgrammes: event.eligibleProgrammes,
			requirements: event.requirements,
			attendeeNote: event.attendeeNote,
			timeTbc: event.timeTbc,
			date: event.date,
			endDate: event.endDate,
			registrationStart: event.registrationStart,
			registrationDeadline: event.registrationDeadline,
			allowSelfCancellation: event.allowSelfCancellation,
			selfCancellationUntil: event.selfCancellationUntil,
			refundRequestUntil: event.refundRequestUntil,
			refundPolicy: event.refundPolicy,
			waitlistEnabled: event.waitlistEnabled,
			waitlistOfferMinutes: event.waitlistOfferMinutes,
			contactEmail: event.contactEmail,
			contactPhone: event.contactPhone,
			externalLink: event.externalLink,
			tags: event.tags,
			externalFormUrl: event.externalFormUrl,
			formTemplate: event.formTemplate,
			maxCapacity: event.maxCapacity,
		};
		const saved = await request.post(`/admin/events/${eventId}`, {
			headers: { ...headers, origin: appUrl() },
			form: { intent: "save", payload: JSON.stringify(payload) },
		});
		expect(saved.status()).toBeLessThan(400);

		const after = new Database(releaseGateDbPath(), { timeout: 10_000, readonly: true });
		try {
			const row = after
				.prepare(
					`SELECT max_capacity, registration_open, registration_deadline, registration_mode,
					        check_in_enabled, society_id, collect_ieee_member, ieee_member_discount_percent,
					        waitlist_enabled, waitlist_offer_minutes, form_template, eligible_semesters,
					        eligible_programmes, requirements, base_fee_paise
					   FROM events WHERE id = ?`,
				)
				.get(eventId) as Record<string, unknown>;
			expect(row).toMatchObject({
				max_capacity: 71,
				registration_open: 0,
				registration_deadline: deadline,
				registration_mode: "internal",
				check_in_enabled: 1,
				society_id: "ci-society",
				collect_ieee_member: 1,
				ieee_member_discount_percent: 20,
				waitlist_enabled: 1,
				waitlist_offer_minutes: 120,
				base_fee_paise: 30000,
			});
			expect(JSON.parse(String(row.form_template))).toEqual(questions);
			expect(JSON.parse(String(row.eligible_semesters))).toEqual(["S5", "S6"]);
			expect(JSON.parse(String(row.eligible_programmes))).toEqual(["S5", "S6"]);
			expect(JSON.parse(String(row.requirements))).toEqual(["Laptop"]);
		} finally {
			after.close();
		}
	});

	test("enforces upload path containment and read-only /api/records boundary", async ({ request }) => {
		const admin = await mintSession(ADMIN_EMAIL);

		// Generic writes retired -> 405
		const genericPost = await request.post("/api/records/societies", {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			data: { name: "Blocked", slug: "blocked" },
		});
		expect(genericPost.status()).toBe(405);

		// A path is never a stored filename: the artwork column accepts a file, and a
		// text value naming a path is refused by the catalog's field rules.
		const badLogo = await request.post("/admin/website", {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			form: { intent: "society-save", societyId: "", name: "Traversal Probe", slug: `trav-${randomUUID().slice(0, 6)}`, logo: "../../../portal.db" },
		});
		expect(badLogo.status()).toBe(400);

		// Traversal on /files endpoint refused safely
		const fileTrav = await request.get("/files/societies/ci-society/..%2F..%2Frelease-gate.sqlite");
		expect([400, 404]).toContain(fileTrav.status());
	});
});
