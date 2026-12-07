/**
 * Shared financial metrics projection from a registration row (`registrations.*`).
 *
 * Keeps both the per-event operations desk (`registrationSnapshot`) and the
 * admin registrations list/detail (`registrationProjection`) aligned on how
 * collected amount, refunded amount, payment method, and provider kind are
 * derived from `payment_data` and `payment_status`.
 */

function asString(value: unknown): string {
	return typeof value === "string" ? value : value == null ? "" : String(value);
}

function asNumber(value: unknown, fallback = 0): number {
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : fallback;
}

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
	const data = parsePaymentData(row.payment_data);
	const paise = Number(data.payableAmountPaise);
	if (Number.isFinite(paise) && paise >= 0 && Math.floor(paise) === paise) return paise / 100;
	const exact = Number(data.payableAmount);
	if (Number.isFinite(exact) && exact >= 0) return exact;
	const rowFinalPaise = Number(row.final_fee_paise);
	if (Number.isFinite(rowFinalPaise) && rowFinalPaise >= 0) return rowFinalPaise / 100;
	return asNumber(row.amount);
}

export function refundedAmount(row: PaymentProjectionRow): number {
	const data = parsePaymentData(row.payment_data);
	const paise = Number(data.amountRefundedPaise);
	if (Number.isFinite(paise) && paise >= 0 && Math.floor(paise) === paise) return paise / 100;
	if (asString(row.payment_status) === "refunded") return collectedAmount(row);
	return 0;
}

export function paymentMethodOf(row: PaymentProjectionRow): string {
	return asString(parsePaymentData(row.payment_data).paymentMethod);
}
