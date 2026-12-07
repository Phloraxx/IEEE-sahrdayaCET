import { query } from "@/lib/db.server";
import { fail } from "@/server/http/errors";

export function refundAmountPaise(value: unknown): number {
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
		fail(400, "INVALID_REFUND_AMOUNT", "Enter a positive refund amount in whole paise");
	}
	return value;
}

interface RefundablePayment {
	id: string;
	collected_paise: number;
	refunded_paise: number;
	manual_review: number;
	review_reason: string | null;
}

async function refundablePayment(registrationId: string) {
	const result = await query<RefundablePayment>(
		`SELECT id, collected_paise, refunded_paise, manual_review, review_reason
		   FROM payments WHERE registration_id = ? AND collected_paise > refunded_paise`,
		[registrationId],
	);
	const payment = result.rows[0];
	if (!payment) {
		const registration = await query<{ payment_status: string | null }>(
			`SELECT payment_status FROM registrations WHERE id = ?`,
			[registrationId],
		);
		if (registration.rows[0]?.payment_status === "paid") {
			// Legacy rows can be paid without a ledger collection (the ledger
			// arrived after some bookings). Do not synthesise money: finance must
			// reconcile the evidence first.
			fail(409, "REFUND_LEDGER_MISSING", "This paid registration has no recorded collection. Reconcile its payment ledger before refunding.");
		}
		fail(409, "NO_REFUNDABLE_PAYMENT", "This registration has no remaining recorded collection");
	}
	if (result.rows.length !== 1) fail(409, "AMBIGUOUS_PAYMENT", "Reconcile the payment rows before recording a refund");
	return payment;
}

function verifyBalance(payment: RefundablePayment, amount: number) {
	if (amount > payment.collected_paise - payment.refunded_paise) {
		fail(409, "REFUND_EXCEEDS_BALANCE", "The refund exceeds the remaining recorded collection");
	}
}

interface ActiveRefund {
	id: string;
	amount_paise: number;
	status: "queued" | "submitted" | "failed";
	provider_refund_id: string | null;
	failure_reason: string | null;
}

async function activeRefund(paymentId: string) {
	const result = await query<ActiveRefund>(
		`SELECT id, amount_paise, status, provider_refund_id, failure_reason FROM payment_refunds
		  WHERE payment_id = ? AND status IN ('queued', 'submitted', 'failed')`,
		[paymentId],
	);
	if (result.rows.length > 1) fail(409, "AMBIGUOUS_REFUND", "Reconcile multiple active refunds before continuing");
	return result.rows[0];
}

async function refundById(id: string) {
	const result = await query<{ id: string; payment_id: string; amount_paise: number; status: string }>(
		`SELECT id, payment_id, amount_paise, status FROM payment_refunds WHERE id = ?`,
		[id],
	);
	return result.rows[0];
}

/** The current active approval id for a payment, or "" (test/UI helper). */
export async function activeRefundId(paymentId: string): Promise<string> {
	const refund = await activeRefund(paymentId);
	return refund?.id ?? "";
}

function validateReference(reference: string) {
	if (!reference || reference.length > 120) {
		fail(400, "REFUND_REFERENCE_REQUIRED", "Enter the external refund reference");
	}
}

async function referencedRefund(reference: string) {
	const row = await query<{ id: string; registration_id: string; amount_paise: number; status: string }>(
		`SELECT f.id, p.registration_id, f.amount_paise, f.status
		   FROM payment_refunds f JOIN payments p ON p.id = f.payment_id
		  WHERE lower(f.provider_refund_id) = lower(?) AND f.status IN ('submitted', 'processed', 'failed')`,
		[reference],
	);
	if (row.rows.length > 1) fail(409, "AMBIGUOUS_REFUND", "This reference matches multiple refund records");
	return row.rows[0];
}

async function previouslySubmittedReference(reference: string) {
	const result = await query(
		`SELECT 1 FROM admin_audit_log WHERE action = 'registration.refund-submitted'
		   AND lower(json_extract(after, '$.activeRefund.reference')) = lower(?) LIMIT 1`,
		[reference],
	);
	return Boolean(result.rows[0]);
}

/** Reserve an approved amount without changing collection, refund, or ticket state. */
export async function approveRefund(input: {
	registrationId: string;
	requestId?: string;
	source?: "event_cancel" | "late_capture";
	amount: number;
	actorId: string;
	note: string;
	now: string;
	/** The approval the operator was looking at; rejects a withdrawn one. */
	expectedRefundId?: string;
}) {
	const payment = await refundablePayment(input.registrationId);
	verifyBalance(payment, input.amount);
	const existing = await activeRefund(payment.id);
	if (existing) {
		if (!input.requestId && existing.amount_paise === input.amount) return false;
		fail(409, "REFUND_IN_PROGRESS", "A refund amount is already approved");
	}
	if (input.expectedRefundId) {
		// A stale tab may still show an approval that was withdrawn. It must not
		// silently recreate the obligation.
		const expected = await refundById(input.expectedRefundId);
		if (!expected || expected.status === "cancelled" || expected.payment_id !== payment.id) {
			fail(409, "REFUND_APPROVAL_WITHDRAWN", "This refund approval was withdrawn. Refresh and review the remaining balance.");
		}
	}
	const key = input.requestId ? `refund-request:${input.requestId}` : `review-refund:${payment.id}:${payment.refunded_paise}`;
	await query(
		`INSERT INTO payment_refunds (id, payment_id, idempotency_key, amount_paise, status,
		                             reason, source, requested_by, requested_at)
		 VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?)`,
		[crypto.randomUUID(), payment.id, key, input.amount, input.note, input.source ?? "admin", input.actorId, input.now],
	);
	return true;
}

/**
 * Correct an approval that has not been sent to the provider.
 *
 * Only `queued` may be amended: once an external transfer is submitted its
 * amount is evidence, not intent. The id/status/amount CAS rejects a concurrent
 * submission or a second correction.
 */
export async function amendRefundAmount(input: {
	registrationId: string;
	expectedRefundId: string;
	amount: number;
	note: string;
	now: string;
}) {
	const payment = await refundablePayment(input.registrationId);
	verifyBalance(payment, input.amount);
	const refund = await activeRefund(payment.id);
	if (!refund) fail(409, "REFUND_NOT_APPROVED", "There is no approved refund to correct");
	if (refund.id !== input.expectedRefundId) {
		fail(409, "REFUND_STATE_CHANGED", "The refund changed. Refresh before correcting it.");
	}
	if (refund.status !== "queued") {
		fail(409, "REFUND_NOT_QUEUED", "A submitted or failed external refund cannot be re-priced");
	}
	const result = await query(
		`UPDATE payment_refunds SET amount_paise = ?, updated_at = ?
		  WHERE id = ? AND status = 'queued' AND amount_paise = ? RETURNING id`,
		[input.amount, input.now, refund.id, refund.amount_paise],
	);
	if (!result.rows[0]) fail(409, "REFUND_STATE_CHANGED", "The refund changed. Refresh before correcting it.");
	return { id: refund.id, amountPaise: input.amount, previousAmountPaise: refund.amount_paise };
}

/**
 * Withdraw an approval that has not been paid out.
 *
 * A `submitted` transfer may already have left the bank, so it can never be
 * cancelled locally; it must be resolved with provider evidence. `queued` and
 * `failed` attempts can be closed, and the idempotency key is tombstoned so the
 * same approval slot can be reintroduced deliberately without a constraint
 * collision.
 */
export async function withdrawRefund(input: {
	registrationId: string;
	expectedRefundId: string;
	expectedAmountPaise?: number;
	note: string;
	now: string;
}) {
	const payment = await refundablePayment(input.registrationId);
	const refund = await activeRefund(payment.id);
	if (!refund) fail(409, "REFUND_NOT_APPROVED", "There is no approved refund to withdraw");
	if (refund.id !== input.expectedRefundId) {
		fail(409, "REFUND_STATE_CHANGED", "The refund changed. Refresh before withdrawing it.");
	}
	if (refund.status === "submitted") {
		fail(409, "REFUND_SUBMITTED", "A submitted transfer may already have left the bank; resolve it with provider evidence instead of cancelling it");
	}
	if (input.expectedAmountPaise !== undefined && refund.amount_paise !== input.expectedAmountPaise) {
		fail(409, "REFUND_STATE_CHANGED", "The approved amount changed. Refresh before withdrawing it.");
	}

	const source = await query<{ idempotency_key: string }>(
		`SELECT idempotency_key FROM payment_refunds WHERE id = ?`,
		[refund.id],
	);
	const idempotencyKey = source.rows[0]?.idempotency_key ?? "";
	const reason = input.note.slice(0, 2000);

	const result = await query(
		`UPDATE payment_refunds
		    SET status = 'cancelled', idempotency_key = ?, failure_reason = ?, updated_at = ?
		  WHERE id = ? AND status = ? AND amount_paise = ? RETURNING id`,
		[`withdrawn:${refund.id}`, reason, input.now, refund.id, refund.status, refund.amount_paise],
	);
	if (!result.rows[0]) fail(409, "REFUND_STATE_CHANGED", "The refund changed. Refresh before withdrawing it.");

	// An attendee cancellation request is only as good as its approved refund.
	if (idempotencyKey.startsWith("refund-request:")) {
		const requestId = idempotencyKey.slice("refund-request:".length);
		await query(
			`UPDATE registration_cancellation_requests
			    SET status = 'withdrawn', active_key = '', resolved_at = ?, resolution_note = ?, updated_at = ?
			  WHERE id = ? AND status IN ('open', 'accepted')`,
			[input.now, reason, input.now, requestId],
		);
	}

	return {
		id: refund.id,
		previousStatus: refund.status,
		amountPaise: refund.amount_paise,
		status: "cancelled" as const,
	};
}

/** Record an external submission or failure and leave the approved balance outstanding. */
export async function updateRefundAttempt(input: {
	registrationId: string;
	status: "submitted" | "failed";
	reference: string;
	note: string;
	now: string;
}) {
	const payment = await refundablePayment(input.registrationId);
	const refund = await activeRefund(payment.id);
	if (!refund) fail(409, "REFUND_NOT_APPROVED", "Approve a refund amount before recording attempts");
	verifyBalance(payment, refund.amount_paise);
	validateReference(input.reference);

	if (input.status === "submitted") {
		const referenced = await referencedRefund(input.reference);
		if (referenced && referenced.id !== refund.id) fail(409, "REFUND_REFERENCE_IN_USE", "This reference belongs to a different refund");
		if (refund.status === "submitted") {
			if (refund.provider_refund_id?.toLowerCase() === input.reference.toLowerCase()) return null;
			fail(409, "REFUND_ALREADY_SUBMITTED", "Resolve the current external submission before recording another");
		}
		if (refund.status === "failed" && referenced?.id === refund.id ||
		    !referenced && await previouslySubmittedReference(input.reference)) {
			fail(409, "REFUND_REFERENCE_ALREADY_USED", "Use the reference for the new external attempt");
		}
		await query(
			`UPDATE payment_refunds SET status = 'submitted', provider_refund_id = ?, attempts = attempts + 1,
			        last_attempt_at = ?, failed_at = NULL, failure_reason = NULL WHERE id = ?`,
			[input.reference, input.now, refund.id],
		);
	} else {
		if (refund.provider_refund_id?.toLowerCase() !== input.reference.toLowerCase()) {
			fail(409, "REFUND_REFERENCE_MISMATCH", "The failure must match the current external submission");
		}
		if (refund.status === "failed" && refund.failure_reason === input.note) return null;
		if (refund.status !== "submitted") fail(409, "REFUND_NOT_SUBMITTED", "Record the external submission before its failure");
		await query(
			"UPDATE payment_refunds SET status = 'failed', failed_at = ?, failure_reason = ? WHERE id = ?",
			[input.now, input.note, refund.id],
		);
	}
	return { id: refund.id, amountPaise: refund.amount_paise, previousStatus: refund.status,
		status: input.status, reference: input.status === "submitted" ? input.reference : refund.provider_refund_id };
}

/** Record confirmed external evidence. The caller holds the transaction and finance permission. */
export async function recordExternalRefund(input: {
	registrationId: string;
	amount: number;
	reference: string;
	actorId: string;
	note: string;
	now: string;
	/** The approval the operator was looking at; rejects a withdrawn one. */
	expectedRefundId?: string;
}) {
	validateReference(input.reference);
	const recorded = await referencedRefund(input.reference);
	if (recorded?.status === "processed") {
		if (recorded.registration_id === input.registrationId &&
		    recorded.amount_paise === input.amount) return { duplicate: true } as const;
		fail(409, "REFUND_REFERENCE_IN_USE", "This reference already records a different refund");
	}
	if (input.expectedRefundId) {
		const expected = await refundById(input.expectedRefundId);
		if (!expected || expected.status === "cancelled") {
			fail(409, "REFUND_APPROVAL_WITHDRAWN", "This refund approval was withdrawn. Refresh before recording a refund.");
		}
	}

	const payment = await refundablePayment(input.registrationId);
	verifyBalance(payment, input.amount);
	const queued = await activeRefund(payment.id);
	if (recorded && recorded.id !== queued?.id || !recorded && await previouslySubmittedReference(input.reference)) {
		fail(409, "REFUND_REFERENCE_IN_USE", "This reference belongs to a different refund");
	}
	if (queued) {
		if (queued.amount_paise !== input.amount) {
			fail(409, "REFUND_APPROVAL_MISMATCH", "The recorded amount must match the approved refund");
		}
		if (queued.provider_refund_id && queued.provider_refund_id.toLowerCase() !== input.reference.toLowerCase()) {
			fail(409, "REFUND_REFERENCE_MISMATCH", "Confirm the reference recorded on the submitted refund");
		}
		await query(
			`UPDATE payment_refunds SET status = 'processed', provider_refund_id = ?, processed_at = ?
			  WHERE id = ?`,
			[input.reference, input.now, queued.id],
		);
	} else {
		await query(
			`INSERT INTO payment_refunds (id, payment_id, idempotency_key, provider_refund_id, amount_paise,
			                              status, reason, source, requested_by, requested_at, processed_at)
			 VALUES (?, ?, ?, ?, ?, 'processed', ?, ?, ?, ?, ?)`,
			[crypto.randomUUID(), payment.id, `external-refund:${input.reference.toLowerCase()}`,
				input.reference, input.amount, input.note, payment.manual_review ? "reconciliation" : "admin",
				input.actorId, input.now, input.now],
		);
	}

	const newTotal = payment.refunded_paise + input.amount;
	const full = newTotal === payment.collected_paise;
	await query(
		`UPDATE payments SET status = ?, refunded_paise = ?, manual_review = ?, review_reason = ? WHERE id = ?`,
		[full ? "refunded" : "partially_refunded", newTotal, full ? 0 : payment.manual_review,
			full ? "" : payment.review_reason, payment.id],
	);
	return { duplicate: false, full, paymentId: payment.id } as const;
}
