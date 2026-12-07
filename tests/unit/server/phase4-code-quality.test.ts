import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDatabase, query } from "@/lib/db.server";
import { finalPaiseAfterPercentDiscount, isFractionalRupeePaise } from "@/lib/pricing";
import { AppError, WorkspaceError, fail } from "@/server/http/errors";
import { toErrorResponse } from "@/server/http/api";
import { getRegistration, listRegistrations } from "@/server/admin/service";
import { createManualRegistration, runRegistrationCommand } from "@/server/admin/operations";
import { getWorkspaceMe } from "@/server/workspace/service";
import { collectedAmount, paymentMethodOf, providerKind, refundedAmount } from "@/server/registration/projection";
import { validateRequiredFormFields } from "@/server/registration/invariants";

describe("Phase IV consolidated error and pricing helpers", () => {
	it("aliases WorkspaceError to AppError and formats toErrorResponse", async () => {
		expect(() => fail(409, "CONFLICT", "Already exists")).toThrow(AppError);
		const err = new WorkspaceError(403, "FORBIDDEN", "Denied");
		const res = toErrorResponse(err);
		expect(res.status).toBe(403);
		expect(await res.json()).toEqual({ error: "Denied", code: "FORBIDDEN" });
	});

	it("shares exact fee discount rounding across server and form validation", () => {
		expect(finalPaiseAfterPercentDiscount(50000, 20)).toBe(40000);
		expect(isFractionalRupeePaise(40000)).toBe(false);
		expect(finalPaiseAfterPercentDiscount(25000, 15)).toBe(21250);
		expect(isFractionalRupeePaise(21250)).toBe(true);
	});

	it("derives collectedAmount, refundedAmount, paymentMethod, and providerKind uniformly", () => {
		const row = {
			amount: 200,
			final_fee_paise: 20000,
			collected_paise: 20000,
			refunded_paise: 15000,
			payment_status: "refunded",
			payment_data: JSON.stringify({
				provider: "paygate",
				paymentMethod: "upi",
				payableAmountPaise: 21000,
				amountRefundedPaise: 16000,
			}),
		};
		expect(collectedAmount(row)).toBe(200);
		expect(refundedAmount(row)).toBe(150);
		expect(paymentMethodOf(row)).toBe("upi");
		expect(providerKind(row)).toBe("paygate");
	});

	it("validates required template form fields cleanly", () => {
		const tpl = JSON.stringify([{ id: "q1", label: "College ID", required: true }]);
		expect(validateRequiredFormFields(tpl, {})).toEqual({ ok: false, label: "College ID" });
		expect(validateRequiredFormFields(tpl, { q1: "S123" })).toEqual({ ok: true });
	});
});

describe("Phase IV joined workspace & registration invariants on real SQLite", () => {
	let tempDir = "";
	const adminId = "admin-p4-1";
	const memberId = "member-p4-1";
	const socId = "soc-p4-1";
	const evtId = "evt-p4-1";

	beforeAll(async () => {
		await closeDatabase();
		tempDir = mkdtempSync(join(tmpdir(), "ieee-phase4-"));
		process.env.SQLITE_PATH = join(tempDir, "phase4.db");
		process.env.APP_SECRET = process.env.APP_SECRET || "phase4-test-secret-0123456789abcdef";
		process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "test";
		process.env.GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "test";
		process.env.PUBLIC_ORIGIN = process.env.PUBLIC_ORIGIN || "https://example.test";

		await query(
			`INSERT INTO users (id, email, name, role) VALUES (?, 'admin@p4.test', 'Admin P4', 'admin'), (?, 'member@p4.test', 'Member P4', 'user')`,
			[adminId, memberId],
		);
		await query(`INSERT INTO societies (id, name, slug, is_hidden) VALUES (?, 'Computer Society', 'cs-p4', 0)`, [socId]);
		await query(
			`INSERT INTO events (id, title, slug, date, status, society_id, max_capacity, registration_open, registration_mode, base_fee_paise, waitlist_enabled)
			 VALUES (?, 'Phase 4 Event', 'phase4-event', '2027-02-01T10:00:00.000Z', 'published', ?, 10, 1, 'internal', 20000, 1)`,
			[evtId, socId],
		);
		await query(
			`INSERT INTO organization_assignments (id, user_id, role_code, title, scope_type, society_id, active)
			 VALUES ('assign-p4-1', ?, 'society_chair', 'CS Chair', 'society', ?, 1)`,
			[memberId, socId],
		);
		await query(
			`INSERT INTO event_waitlist (id, event_id, user_id, status, active_key, joined_at, offer_expires_at)
			 VALUES ('wl-p4-1', ?, ?, 'offered', ?, '2026-12-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z')`,
			[evtId, memberId, `${evtId}:${memberId}`],
		);
	});

	afterAll(async () => {
		await closeDatabase();
		rmSync(tempDir, { recursive: true, force: true });
	});

	it("returns enriched society/user names in getWorkspaceMe via single SQL join", async () => {
		const me = await getWorkspaceMe({ id: memberId, role: "user" });
		expect(me.assignments).toHaveLength(1);
		expect(me.assignments[0]).toMatchObject({
			userName: "Member P4",
			userEmail: "member@p4.test",
			societyName: "Computer Society",
		});
	});

	it("exposes refundedAmount and paymentMethod consistently across admin list & detail", async () => {
		const manual = await createManualRegistration(
			{ id: adminId, role: "admin" },
			evtId,
			{
				name: "Member P4",
				email: "member@p4.test",
				userId: memberId,
				paymentMode: "paid",
				paymentMethod: "upi",
				note: "Paid at desk",
			},
		);
		const regId = String(manual.registration?.id);
		// Accepting the waitlist offer must clear active_key to NULL, not ''.
		const wl = await query<{ status: string; active_key: string | null }>(
			"SELECT status, active_key FROM event_waitlist WHERE id = 'wl-p4-1'",
		);
		expect(wl.rows[0]).toEqual({ status: "accepted", active_key: null });

		await runRegistrationCommand({ id: adminId, role: "admin" }, regId, {
			action: "mark-refunded", amountPaise: 12000, reference: "p4-refund-reference", note: "Verified external refund",
		});

		const list = await listRegistrations({ id: adminId, role: "admin" }, { eventId: evtId });
		expect(list.registrations[0]).toMatchObject({
			id: regId,
			refundedAmount: 120,
			paymentMethod: "upi",
		});
		const detail = await getRegistration({ id: adminId, role: "admin" }, regId);
		expect(detail.registration).toMatchObject({
			id: regId,
			refundedAmount: 120,
			paymentMethod: "upi",
		});
	});
});
