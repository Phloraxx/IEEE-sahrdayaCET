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
