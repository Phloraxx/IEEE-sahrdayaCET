/**
 * Shared financial metrics projection from a registration row (`registrations.*`).
 *
 * Keeps both the per-event operations desk (`registrationSnapshot`) and the
 * admin registrations list/detail (`registrationProjection`) aligned on how
 * collected amount, refunded amount, payment method, and provider kind are
 * read from the payments ledger and registration metadata.
 */

function asString(value: unknown): string {
	return typeof value === "string" ? value : value == null ? "" : String(value);
}

/** Use with a registrations alias of r. Totals include historical ledger rows. */
export const registrationSettlementColumns = `
	COALESCE((SELECT SUM(p.collected_paise) FROM payments p WHERE p.registration_id = r.id), 0) AS collected_paise,
	COALESCE((SELECT SUM(p.refunded_paise) FROM payments p WHERE p.registration_id = r.id), 0) AS refunded_paise,
	(SELECT json_object('id', f.id, 'amountPaise', f.amount_paise, 'status', f.status, 'reference', f.provider_refund_id,
	                    'failureReason', f.failure_reason)
	   FROM payment_refunds f JOIN payments p ON p.id = f.payment_id
	  WHERE p.registration_id = r.id AND f.status IN ('queued', 'submitted', 'failed')
	  ORDER BY f.created_at DESC, f.id DESC LIMIT 1) AS active_refund
`;

export function parsePaymentData(value: unknown): Record<string, unknown> {
	if (typeof value !== "string" || !value) return {};
	try {
		const parsed = JSON.parse(value);
		return parsed && typeof parsed === "object" && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: {};
	} catch {
		return {};
	}
}

export interface PaymentProjectionRow {
	collected_paise?: number;
	refunded_paise?: number;
	amount?: number | null;
	final_fee_paise?: number | null;
	payment_status?: string | null;
	payment_data?: string | null;
}

export function providerKind(row: PaymentProjectionRow): string {
	const data = parsePaymentData(row.payment_data);
	if (data.manualConfirmation || data.provider === "manual") return "manual";
	if (data.provider === "razorpay" || data.provider === "razorpay_live") return "razorpay";
	if (data.provider === "paygate") return "paygate";
	if (data.provider === "legacy_paygate") return "legacy_paygate";
	if (asString(row.payment_status) === "not_required") return "not_required";
	return "unknown";
}

export function collectedAmount(row: PaymentProjectionRow): number {
	return (row.collected_paise ?? 0) / 100;
}

export function refundedAmount(row: PaymentProjectionRow): number {
	return (row.refunded_paise ?? 0) / 100;
}

export function paymentMethodOf(row: PaymentProjectionRow): string {
	return asString(parsePaymentData(row.payment_data).paymentMethod);
}

import { parseJsonObject } from "@/lib/json";
import { discountPaise } from "./helpers";
import type { RegistrationRow } from "./waitlist";

/**
 * The operations-desk snapshot of one registration row.
 *
 * The one place registration + payment state is read for display: money from
 * the shared ledger helpers above, dispute/review state from `payment_data`.
 * The admin list projection builds on this rather than re-deriving it.
 */
export function registrationSnapshot(input: Record<string, unknown> | null | undefined) {
	if (!input) return null;
	const row = input as unknown as RegistrationRow;
	const data = parseJsonObject(row.payment_data);
	const collected = collectedAmount(row);
	const refunded = refundedAmount(row);
	return {
		id: row.id,
		event: asString(row.event_id),
		user: asString(row.user_id),
		userName: asString(row.user_name),
		userEmail: asString(row.user_email),
		userPhone: asString(row.user_phone),
		registrationStatus: asString(row.registration_status),
		paymentStatus: asString(row.payment_status),
		amount: Number(row.amount ?? 0) || 0,
		collectedAmount: collected,
		refundedAmount: refunded,
		activeRefund: input.active_refund ? parseJsonObject(input.active_refund) : null,
		netCollectedAmount: collected - refunded,
		paymentMethod: paymentMethodOf(row),
		couponCode: asString(row.coupon_code),
		discountAmount: discountPaise(row as never) / 100,
		ticketId: asString(row.ticket_id),
		checkedIn: Number(row.checked_in ?? 0) === 1,
		checkedInAt: asString(row.checked_in_at),
		registrationDate: asString(row.registration_date),
		registrationSource: asString(input.registration_source) || "self_service",
		internalNotes: asString(input.internal_notes),
		provider: providerKind(row),
		providerStatus: asString(data.providerStatus),
		manualReview: data.manualReview === true,
		reviewReason: asString(data.reviewReason),
		manualConfirmation: (data.manualConfirmation as Record<string, unknown> | null) ?? null,
	};
}
