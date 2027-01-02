import { query } from "@/lib/db.server";
import {
	hasCapability,
	type Actor,
} from "@/server/authz/capabilities";
import { loadAssignments } from "@/server/workspace/service";
import { fail } from "@/server/http/errors";
import { num } from "./service-shared";

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

export interface PaymentLedgerFilters {
	/** Raw query values are accepted: validation, not coercion, happens below. */
	page?: number | string;
	perPage?: number | string;
	search?: string;
	attention?: boolean;
}

/**
 * Pagination guard, ported from `admin-payments-helpers.js`.
 *
 * The API answers 400 for a non-integer page or perPage rather than
 * silently clamping, and the admin page relies on that: a mistyped page must
 * not look like a short page.
 */
function positiveInt(value: unknown, fallback: number, maximum: number): number | null {
	if (value === undefined || value === null || value === "") return fallback;
	if (!/^\d+$/.test(String(value))) return null;
	const parsed = Number(value);
	if (!Number.isFinite(parsed) || parsed < 1 || parsed > maximum) return null;
	return parsed;
}

/**
 * The branch-wide payment ledger.
 *
 * Ported from `admin-payments.pb.js` and `admin-payments-helpers.js`. The ledger
 * is the `payments` table — not the registrations projection — joined to its
 * registration and event so attendee identity is projected server-side only
 * after `finance.view` passes. Amounts are integer paise in the database and
 * rupees in the response, which is what the admin page formats.
 */
export async function listPayments(actor: Actor, filters: PaymentLedgerFilters = {}) {
	const assignments = await loadAssignments(actor.id);
	if (!hasCapability(actor, "finance.view", {}, assignments)) {
		fail(403, "FORBIDDEN", "Branch finance access is required to view the payment desk");
	}

	const page = positiveInt(filters.page, 1, 1_000_000);
	const perPage = positiveInt(filters.perPage, 40, 100);
	if (page === null || perPage === null) {
		fail(400, "INVALID_QUERY", "Pagination must use positive integer page and perPage values");
	}

	const where: string[] = [];
	const params: unknown[] = [];

	const search = (filters.search ?? "").trim().toLowerCase();
	if (search) {
		// `instr` rather than `LIKE`: a search term containing `%` or `_` must not
		// become a wildcard.
		where.push(
			`(${[
				"p.provider_order_id",
				"p.captured_payment_id",
				"r.user_name",
				"r.user_email",
				"r.user_phone",
				"r.ticket_id",
				"e.title",
			]
				.map((column) => `instr(lower(COALESCE(${column}, '')), ?) > 0`)
				.join(" OR ")})`,
		);
		for (let i = 0; i < 7; i += 1) params.push(search);
	}
	if (filters.attention) {
		where.push("(p.manual_review = 1 OR p.status = 'partially_refunded')");
	}

	const whereSql = where.length ? ` WHERE ${where.join(" AND ")}` : "";
	const from = `FROM payments p
		LEFT JOIN registrations r ON r.id = p.registration_id
		LEFT JOIN events e ON e.id = p.event_id`;

	const total = await query<{ total: number }>(
		`SELECT COUNT(*) AS total ${from}${whereSql}`,
		params,
	);
	const rows = await query<Record<string, unknown>>(
		`SELECT p.id, p.registration_id, p.event_id,
		        COALESCE(r.user_name, '') AS attendee_name,
		        COALESCE(r.user_email, '') AS attendee_email,
		        COALESCE(e.title, '') AS event_title,
		        CASE WHEN p.confirmation_source='admin' THEN 'manual' ELSE p.provider END AS provider,
		        COALESCE(p.status, '') AS status,
		        COALESCE(r.registration_status, '') AS registration_status,
		        COALESCE(r.payment_status, '') AS payment_status,
		        COALESCE(p.final_fee_paise, 0) AS final_fee_paise,
		        COALESCE(p.collected_paise, 0) AS collected_paise,
		        COALESCE(p.refunded_paise, 0) AS refunded_paise,
		        COALESCE(p.payment_method, '') AS payment_method,
		        COALESCE(p.provider_order_id, '') AS provider_order_id,
		        COALESCE(p.captured_payment_id, '') AS captured_payment_id,
		        COALESCE(p.manual_review, 0) AS manual_review,
		        COALESCE(p.review_reason, '') AS review_reason,
		        COALESCE(p.created_at, '') AS created_at,
		        COALESCE(p.captured_at, '') AS captured_at
		   ${from}${whereSql}
		  ORDER BY p.created_at DESC, p.id DESC LIMIT ? OFFSET ?`,
		[...params, perPage, (page - 1) * perPage],
	);

	const payments = rows.rows.map((row) => ({
		id: String(row.id ?? ""),
		registrationId: String(row.registration_id ?? ""),
		eventId: String(row.event_id ?? ""),
		attendeeName: String(row.attendee_name ?? ""),
		attendeeEmail: String(row.attendee_email ?? ""),
		eventTitle: String(row.event_title ?? ""),
		provider: String(row.provider ?? "unknown"),
		status: String(row.status ?? "unknown"),
		registrationStatus: String(row.registration_status ?? ""),
		paymentStatus: String(row.payment_status ?? ""),
		feeAmount: num(row.final_fee_paise) / 100,
		collectedAmount: num(row.collected_paise) / 100,
		refundedAmount: num(row.refunded_paise) / 100,
		paymentMethod: String(row.payment_method ?? ""),
		providerOrderId: String(row.provider_order_id ?? ""),
		capturedPaymentId: String(row.captured_payment_id ?? ""),
		manualReview: num(row.manual_review) === 1,
		reviewReason: String(row.review_reason ?? ""),
		createdAt: String(row.created_at ?? ""),
		capturedAt: String(row.captured_at ?? ""),
	}));

	const totalCount = num(total.rows[0]?.total);
	return {
		payments,
		total: totalCount,
		page,
		perPage,
		hasMore: (page - 1) * perPage + payments.length < totalCount,
	};
}

/**
 * Payment desk totals.
 *
 * Ported from the `/api/admin/payments/summary` route in
 * `admin-operations.pb.js`. Every figure is an application-ledger value, not a
 * bank settlement balance — the disclaimer says so on the page, and it is the
 * reason the numbers are allowed to differ from the provider's own dashboard.
 */
export async function paymentsSummary(actor: Actor) {
	const assignments = await loadAssignments(actor.id);
	if (!hasCapability(actor, "finance.view", {}, assignments)) {
		fail(403, "FORBIDDEN", "Branch finance access is required to view the payment desk");
	}

	const aggregate = await query<{
		payment_count: number;
		gross_collected_paise: number;
		refunded_paise: number;
		paygate_count: number;
		paygate_collected_paise: number;
		manual_count: number;
		manual_collected_paise: number;
		historical_count: number;
		historical_collected_paise: number;
		attention_count: number;
		outstanding_refund_paise: number;
	}>(
		`SELECT COUNT(*) FILTER (WHERE collected_paise > 0) AS payment_count,
		        COALESCE(SUM(CASE WHEN collected_paise > 0 THEN collected_paise ELSE 0 END), 0) AS gross_collected_paise,
		        COALESCE(SUM(CASE WHEN refunded_paise > 0 THEN refunded_paise ELSE 0 END), 0) AS refunded_paise,
		        COALESCE(SUM(CASE WHEN provider = 'paygate' AND confirmation_source <> 'admin' AND collected_paise > 0 THEN 1 ELSE 0 END), 0) AS paygate_count,
		        COALESCE(SUM(CASE WHEN provider = 'paygate' AND confirmation_source <> 'admin' AND collected_paise > 0 THEN collected_paise ELSE 0 END), 0) AS paygate_collected_paise,
		        COALESCE(SUM(CASE WHEN (provider = 'manual' OR confirmation_source = 'admin') AND collected_paise > 0 THEN 1 ELSE 0 END), 0) AS manual_count,
		        COALESCE(SUM(CASE WHEN (provider = 'manual' OR confirmation_source = 'admin') AND collected_paise > 0 THEN collected_paise ELSE 0 END), 0) AS manual_collected_paise,
		        COALESCE(SUM(CASE WHEN provider NOT IN ('paygate', 'manual') AND confirmation_source <> 'admin' AND collected_paise > 0 THEN 1 ELSE 0 END), 0) AS historical_count,
		        COALESCE(SUM(CASE WHEN provider NOT IN ('paygate', 'manual') AND confirmation_source <> 'admin' AND collected_paise > 0 THEN collected_paise ELSE 0 END), 0) AS historical_collected_paise,
		        COALESCE(SUM(CASE WHEN manual_review = 1 OR status = 'partially_refunded' THEN 1 ELSE 0 END), 0) AS attention_count,
		        (SELECT COALESCE(SUM(amount_paise), 0) FROM payment_refunds
		          WHERE status IN ('queued', 'submitted', 'failed')) AS outstanding_refund_paise
		   FROM (
		     SELECT provider, confirmation_source, manual_review, status,
		            min(collected_paise, final_fee_paise) AS collected_paise,
		            min(refunded_paise, final_fee_paise) AS refunded_paise
		       FROM payments
		   ) AS registration_fees`,
	);

	const row = aggregate.rows[0];
	const rupees = (paise: unknown) => Math.max(0, num(paise)) / 100;
	const gross = rupees(row?.gross_collected_paise);
	const refunded = rupees(row?.refunded_paise);

	return {
		summary: {
			paymentCount: num(row?.payment_count),
			grossCollectedAmount: gross,
			refundedAmount: refunded,
			netCollectedAmount: (num(row?.gross_collected_paise) - num(row?.refunded_paise)) / 100,
			outstandingRefundAmount: rupees(row?.outstanding_refund_paise),
			paygateCount: num(row?.paygate_count),
			paygateCollectedAmount: rupees(row?.paygate_collected_paise),
			manualCount: num(row?.manual_count),
			manualCollectedAmount: rupees(row?.manual_collected_paise),
			historicalCount: num(row?.historical_count),
			historicalCollectedAmount: rupees(row?.historical_collected_paise),
			attentionCount: num(row?.attention_count),
		},
		financeDisclaimer:
			"Gross collection, refunds and net collection are application ledger values from the UPI gateway, manual confirmations and preserved historical provider evidence; they are not a live bank settlement balance.",
	};
}

