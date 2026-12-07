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
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { expect, test } from "@playwright/test";
import {
	cookieHeader,
	mintSession,
	releaseGateDbPath,
	requireReleaseGate,
} from "./release-gate-support";

const ADMIN_EMAIL = "ci-admin@example.test";
const MEMBER_EMAIL = "ci-member@example.test";

const PNG_1X1 = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
	"base64",
);

function appUrl(): string {
	return process.env.RELEASE_GATE_APP_URL as string;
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

		const r1 = await request.post(`/api/events/${eventId}/register`, {
			headers: { cookie: cookieHeader(m1), origin: appUrl() },
			data: { formResponses: { name: "Member One", email: MEMBER_EMAIL, phone: "9876543210" } },
		});
		expect(r1.status()).toBe(201);
		expect((await r1.json()).registrationStatus).toBe("confirmed");

		const r2 = await request.post(`/api/events/${eventId}/register`, {
			headers: { cookie: cookieHeader(m2), origin: appUrl() },
			data: { formResponses: { name: "Member Two", email: userTwoEmail, phone: "9876543211" } },
		});
		expect(r2.status()).toBe(409);
		expect((await r2.json()).code).toBe("EVENT_FULL");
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
		const regRes = await request.post(`/api/events/${eventId}/register`, {
			headers: { cookie: cookieHeader(member), origin: appUrl() },
			data: { formResponses: { name: "Paid Attendee", email: MEMBER_EMAIL, phone: "9876543210" } },
		});
		expect(regRes.status()).toBe(201);
		const reg = (await regRes.json()) as { registrationId: string; paymentRequired: boolean; amount: number };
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
		const myReg = await request.get(`/api/events/${eventId}/my-registration`, {
			headers: { cookie: cookieHeader(member) },
		});
		const myRegBody = (await myReg.json()) as {
			found: boolean;
			registrationStatus: string;
			paymentStatus: string;
			ticketId: string;
		};
		expect(myRegBody.found).toBe(true);
		expect(myRegBody.registrationStatus).toBe("confirmed");
		expect(myRegBody.paymentStatus).toBe("paid");
		expect(myRegBody.ticketId).toBeTruthy();
		const ticketId = myRegBody.ticketId;

		// 7. Reconcile flow: second user initiates, stub marks paid, reconcile confirms
		const reg2Res = await request.post(`/api/events/${eventId}/register`, {
			headers: { cookie: cookieHeader(recUser), origin: appUrl() },
			data: { formResponses: { name: "Reconcile User", email: userReconcileEmail, phone: "9876543212" } },
		});
		const reg2 = (await reg2Res.json()) as { registrationId: string };
		const payInit2 = await request.post(`/api/registrations/${reg2.registrationId}/payment`, {
			headers: { cookie: cookieHeader(recUser), origin: appUrl() },
		});
		const ps2 = (await payInit2.json()) as { paymentId: string };
		await request.post(`${process.env.RELEASE_GATE_PROVIDER_ORIGIN}/__test/mark-paid/${encodeURIComponent(ps2.paymentId)}`);

		const reconcileRes = await request.post(`/api/registrations/${reg2.registrationId}/payment/reconcile`, {
			headers: { cookie: cookieHeader(recUser), origin: appUrl() },
		});
		expect(reconcileRes.status()).toBe(200);
		expect((await reconcileRes.json()).paymentStatus).toBe("paid");

		// 8. Admin refunds reg2, checks registrations filter & rejects unknown filter keys
		const refundRes = await request.post(`/api/admin/registrations/${reg2.registrationId}/command`, {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			data: { action: "mark-refunded", note: "Refund evidenced by fixture", amountPaise: 20_037, reference: "test-external-refund" },
		});
		expect(refundRes.status()).toBe(200);
		expect((await refundRes.json()).registration.paymentStatus).toBe("refunded");

		const filteredList = await request.get(`/api/admin/registrations?event=${eventId}&paymentStatus=refunded`, {
			headers: { cookie: cookieHeader(admin) },
		});
		expect(filteredList.status()).toBe(200);
		const listBody = (await filteredList.json()) as { registrations: Array<{ id: string; paymentStatus: string; refundedAmount: number }> };
		expect(listBody.registrations.map((r) => r.id)).toEqual([reg2.registrationId]);
		expect(listBody.registrations[0]?.refundedAmount).toBe(200.37);

		const unknownQuery = await request.get(`/api/admin/registrations?unknownParam=1`, {
			headers: { cookie: cookieHeader(admin) },
		});
		expect(unknownQuery.status()).toBe(400);

		// Non-admin member cannot read admin payments ledger or registrations
		const deniedAdmin = await request.get("/api/admin/payments/summary", {
			headers: { cookie: cookieHeader(member) },
		});
		expect(deniedAdmin.status()).toBe(403);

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
		writeFileSync(join(tplDir, "render-base.png"), PNG_1X1);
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

		// Revoke and re-verify
		const revokeRes = await request.post(`/api/events/ci-event-published/certificates/${cert!.id}/revoke`, {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			data: { reason: "Issued in release gate test" },
		});
		expect([200, 201]).toContain(revokeRes.status());

		const verifyAfterRevoke = await request.get(`/api/certificates/verify/${token}`);
		expect(verifyAfterRevoke.status()).toBe(200);
		expect((await verifyAfterRevoke.json()).status).toBe("REVOKED");
	});

	test("enforces upload path containment and read-only /api/records boundary", async ({ request }) => {
		const admin = await mintSession(ADMIN_EMAIL);

		// Generic writes retired -> 405
		const genericPost = await request.post("/api/records/societies", {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			data: { name: "Blocked", slug: "blocked" },
		});
		expect(genericPost.status()).toBe(405);

		// Arbitrary filename injection on typed endpoint -> 400
		const badLogo = await request.post("/api/admin/societies", {
			headers: { cookie: cookieHeader(admin), origin: appUrl() },
			data: { name: "Traversal Probe", slug: `trav-${randomUUID().slice(0, 6)}`, logo: "../../../portal.db" },
		});
		expect(badLogo.status()).toBe(400);

		// Traversal on /files endpoint refused safely
		const fileTrav = await request.get("/files/societies/ci-society/..%2F..%2Frelease-gate.sqlite");
		expect([400, 404]).toContain(fileTrav.status());
	});
});
