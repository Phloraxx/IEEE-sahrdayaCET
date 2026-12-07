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
	if (!payment) fail(409, "NO_REFUNDABLE_PAYMENT", "This registration has no remaining recorded collection");
	if (result.rows.length !== 1) fail(409, "AMBIGUOUS_PAYMENT", "Reconcile the payment rows before recording a refund");
	return payment;
}

function verifyBalance(payment: RefundablePayment, amount: number) {
	if (amount > payment.collected_paise - payment.refunded_paise) {
		fail(409, "REFUND_EXCEEDS_BALANCE", "The refund exceeds the remaining recorded collection");
	}
}

/** Reserve an approved amount without changing collection, refund, or ticket state. */
export async function approveRefund(input: {
	registrationId: string;
	requestId: string;
	amount: number;
	actorId: string;
	note: string;
	now: string;
}) {
	const payment = await refundablePayment(input.registrationId);
	verifyBalance(payment, input.amount);
	await query(
		`INSERT INTO payment_refunds (id, payment_id, idempotency_key, amount_paise, status,
		                             reason, source, requested_by, requested_at)
		 VALUES (?, ?, ?, ?, 'queued', ?, 'admin', ?, ?)`,
		[crypto.randomUUID(), payment.id, `refund-request:${input.requestId}`,
			input.amount, input.note, input.actorId, input.now],
	);
}

/** Record confirmed external evidence. The caller holds the transaction and finance permission. */
export async function recordExternalRefund(input: {
	registrationId: string;
	amount: number;
	reference: string;
	actorId: string;
	note: string;
	now: string;
}) {
	if (!input.reference || input.reference.length > 120) {
		fail(400, "REFUND_REFERENCE_REQUIRED", "Enter the confirmed external refund reference");
	}

	const duplicate = await query<{ registration_id: string; amount_paise: number }>(
		`SELECT p.registration_id, f.amount_paise
		   FROM payment_refunds f JOIN payments p ON p.id = f.payment_id
		  WHERE lower(f.provider_refund_id) = lower(?) AND f.status = 'processed'`,
		[input.reference],
	);
	const recorded = duplicate.rows[0];
	if (recorded) {
		if (recorded.registration_id === input.registrationId &&
		    recorded.amount_paise === input.amount) return { duplicate: true } as const;
		fail(409, "REFUND_REFERENCE_IN_USE", "This reference already records a different refund");
	}

	const payment = await refundablePayment(input.registrationId);
	verifyBalance(payment, input.amount);
	const approved = await query<{ id: string; amount_paise: number }>(
		"SELECT id, amount_paise FROM payment_refunds WHERE payment_id = ? AND status = 'queued'",
		[payment.id],
	);
	const queued = approved.rows[0];
	if (queued) {
		if (approved.rows.length !== 1 || queued.amount_paise !== input.amount) {
			fail(409, "REFUND_APPROVAL_MISMATCH", "The recorded amount must match the approved refund");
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
