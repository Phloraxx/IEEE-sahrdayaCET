/**
 * Administrative reads and commands.
 *
 * Ported from `admin-registrations.pb.js`, `admin-payments.pb.js`,
 * `admin-data-health.pb.js` and the event-lifecycle routes in
 * `admin-operations.pb.js`.
 *
 * The authorization shape is the same one the hooks used:
 *
 *   - a **branch** capability (`registrations.view`, `finance.view`, …) sees
 *     every event;
 *   - otherwise the actor sees only the events where they hold the capability
 *     through an assignment.
 *
 * That second case is the one that matters for IDOR: an admin capability is
 * never inferred from a user-scoped query, and a scoped actor's list is filtered
 * by event id in SQL rather than after the fact.
 */

import { query, sessions, withTransaction } from "@/lib/db.server";
import { audit } from "@/server/audit";
import { enqueueEventCancellation } from "@/server/notifications/outbox";
import { integrationReport } from "@/server/integrations.server";
import { paymentHealth } from "@/server/jobs/scheduler.server";
import { latestBackupMs } from "@/server/jobs/backup";
import { readinessReport } from "@/server/readiness.server";
import {
	hasCapability,
	hasEventCapability,
	type Actor,
	type Capability,
} from "@/server/authz/capabilities";
import { loadAssignments } from "@/server/workspace/service";
import { fail } from "@/server/http/errors";
import { registrationSettlementColumns, collectedAmount, parsePaymentData, paymentMethodOf, refundedAmount } from "@/server/registration/projection";
import { discountPaise } from "@/server/registration/helpers";
import { recomputeEventCounters, reconcileEventWaitlist } from "@/server/registration/waitlist";
import { buildEventCloseout } from "@/server/admin/closeout";

function num(value: unknown, fallback = 0): number {
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : fallback;
}

/** One row of `dataHealth`'s UNION ALL count query. */
interface TableCountRow {
	table_name: string;
	count: number;
}

/** A single data-health finding, rendered as one row of the triage list. */
export interface DataHealthIssue {
	id: string;
	severity: "critical" | "warning";
	category: string;
	title: string;
	detail: string;
	href?: string;
}

/** Read one table's count out of the UNION ALL result, defaulting to 0. */
function tableCount(rows: readonly TableCountRow[], table: string): number {
	return num(rows.find((row) => row.table_name === table)?.count);
}

/**
 * The events an actor may act on for a capability.
 *
 * `null` means "all events" (branch scope). An array means "only these".
 */
export async function accessibleEventIds(
	actor: Actor,
	capability: Capability,
): Promise<string[] | null> {
	const assignments = await loadAssignments(actor.id);
	if (hasCapability(actor, capability, {}, assignments)) return null;

	const scoped = assignments.filter((row) => row.active);

	// Resolve every referenced event in two reads rather than one per assignment.
	// better-sqlite3 is synchronous, so the loop this replaces stalled the event
	// loop once per assignment with no concurrency to show for it.
	type EventRef = { id: string; society_id: string | null };

	const directEventIds = new Set<string>();
	const societyIds = new Set<string>();
	for (const assignment of scoped) {
		if (assignment.eventId) directEventIds.add(assignment.eventId);
		else if (assignment.societyId) societyIds.add(assignment.societyId);
	}

	const eventsById = new Map<string, EventRef>();
	const eventsBySociety = new Map<string, EventRef[]>();

	if (directEventIds.size > 0) {
		const direct = [...directEventIds];
		const rows = await query<EventRef>(
			`SELECT id, society_id FROM events WHERE id IN (${direct.map(() => "?").join(",")})`,
			direct,
		);
		for (const row of rows.rows) eventsById.set(row.id, row);
	}

	if (societyIds.size > 0) {
		const societies = [...societyIds];
		const rows = await query<EventRef>(
			`SELECT id, society_id FROM events WHERE society_id IN (${societies.map(() => "?").join(",")})`,
			societies,
		);
		for (const row of rows.rows) {
			const key = String(row.society_id ?? "");
			const bucket = eventsBySociety.get(key);
			if (bucket) bucket.push(row);
			else eventsBySociety.set(key, [row]);
		}
	}

	// Walk the assignments in their original order so the resulting id order is
	// unchanged from the per-assignment version.
	const ids = new Set<string>();
	for (const assignment of scoped) {
		if (assignment.eventId) {
			const row = eventsById.get(assignment.eventId);
			if (row && hasEventCapability(actor, capability, { id: row.id, societyId: row.society_id }, assignments)) {
				ids.add(row.id);
			}
		}
		if (assignment.societyId && !assignment.eventId) {
			for (const row of eventsBySociety.get(assignment.societyId) ?? []) {
				if (hasEventCapability(actor, capability, { id: row.id, societyId: row.society_id }, assignments)) {
					ids.add(row.id);
				}
			}
		}
	}
	return [...ids];
}

// ---------------------------------------------------------------------------
// Registrations
// ---------------------------------------------------------------------------

export interface RegistrationFilters {
	eventId?: string;
	status?: string;
	paymentStatus?: string;
	source?: string;
	q?: string;
	registeredFrom?: string;
	registeredTo?: string;
	attention?: boolean;
	page?: number;
	perPage?: number;
}

/**
 * The registration row the administrative pages render.
 *
 * Named and typed here because two routes now return it from a loader: an
 * `unknown`-valued projection made every page cast, and a cast is where a column
 * rename silently turns into `[object Object]` on screen.
 */
export interface AdminRegistrationRow {
	id: string;
	event: string;
	eventId: string;
	eventTitle: string;
	eventSocietyId: string;
	user: string;
	userName: string;
	userEmail: string;
	userPhone: string;
	registrationStatus: string;
	checkedIn: boolean;
	checkedInAt: string | null;
	ticketId: string;
	registrationDate: string;
	createdAt: string;
	registrationSource: string;
	programmeCode: string;
	programme: string;
	semester: string;
	studyYear: number | null;
	ieeeMember: boolean;
	ieeeMemberId: string;
	formResponses: Record<string, unknown> | null;
	paymentStatus?: string;
	amount?: number;
	collectedAmount?: number;
	refundedAmount?: number;
	netCollectedAmount?: number;
	paymentMethod?: string;
	couponCode?: string;
	discountSource?: string;
	discountAmount?: number;
	paymentData?: Record<string, unknown> | null;
	paymentTicketId?: string;
	provider?: string;
	providerStatus?: string;
	manualReview?: boolean;
	reviewReason?: string;
	manualConfirmation?: Record<string, unknown> | null;
	internalNotes?: string;
}

function registrationProjection(
	row: Record<string, unknown>,
	eventTitle: string,
	eventSocietyId: string,
	includeFinance: boolean,
): AdminRegistrationRow {
	const base: AdminRegistrationRow = {
		id: String(row.id),
		event: String(row.event_id ?? ""),
		eventId: String(row.event_id ?? ""),
		eventTitle,
		eventSocietyId,
		user: String(row.user_id ?? ""),
		userName: String(row.user_name ?? ""),
		userEmail: String(row.user_email ?? ""),
		userPhone: String(row.user_phone ?? ""),
		registrationStatus: String(row.registration_status ?? ""),
		checkedIn: row.checked_in === 1,
		checkedInAt: typeof row.checked_in_at === "string" ? row.checked_in_at : null,
		ticketId: String(row.ticket_id ?? ""),
		registrationDate: String(row.registration_date ?? ""),
		createdAt: String(row.created_at ?? ""),
		registrationSource: String(row.registration_source ?? ""),
		programmeCode: String(row.programme_code ?? ""),
		programme: String(row.programme_code ?? ""),
		semester: String(row.semester ?? ""),
		studyYear: null,
		ieeeMember: row.ieee_member === 1,
		ieeeMemberId: String(row.ieee_member_id ?? ""),
		formResponses: row.form_responses ? (JSON.parse(String(row.form_responses)) as Record<string, unknown>) : null,
	};

	if (!includeFinance) return base;

	const paymentData = parsePaymentData(row.payment_data);
	const projectionRow = {
		collected_paise: num(row.collected_paise),
		refunded_paise: num(row.refunded_paise),
		amount: num(row.amount),
		final_fee_paise: row.final_fee_paise as number | null | undefined,
		payment_status: String(row.payment_status ?? ""),
		payment_data: row.payment_data as string | null | undefined,
	};
	return {
		...base,
		paymentStatus: String(row.payment_status ?? ""),
		amount: num(row.amount),
		collectedAmount: collectedAmount(projectionRow),
		refundedAmount: refundedAmount(projectionRow),
		netCollectedAmount: collectedAmount(projectionRow) - refundedAmount(projectionRow),
		paymentMethod: paymentMethodOf(projectionRow),
		couponCode: String(row.coupon_code ?? ""),
		discountSource: String(row.discount_source ?? ""),
		discountAmount: discountPaise(row) / 100,
		paymentData: paymentData as Record<string, unknown> | null,
		paymentTicketId: String(row.payment_ticket_id ?? ""),
		provider: String(paymentData?.provider ?? ""),
		providerStatus: String(paymentData?.providerStatus ?? ""),
		manualReview: paymentData?.manualReview === true,
		reviewReason: String(paymentData?.reviewReason ?? ""),
		manualConfirmation: (paymentData?.manualConfirmation as Record<string, unknown> | null) ?? null,
		internalNotes: String(row.internal_notes ?? ""),
	};
}

export async function listRegistrations(actor: Actor, filters: RegistrationFilters) {
	const page = Math.max(1, filters.page ?? 1);
	const perPage = Math.min(100, Math.max(1, filters.perPage ?? 25));

	// A specific event must be one the actor can read; otherwise the whole list is
	// narrowed to the accessible set.
	const assignments = await loadAssignments(actor.id);
	const allowed = await accessibleEventIds(actor, "registrations.view");
	if (filters.eventId) {
		if (allowed !== null && !allowed.includes(filters.eventId)) {
			fail(403, "FORBIDDEN", "You cannot view registrations for this event");
		}
	} else if (allowed !== null && allowed.length === 0) {
		return { registrations: [], total: 0, page, perPage, hasMore: false, finance: false };
	}

	const canSeeEventFinance = (eventId: string, societyId: string | null) =>
		hasCapability(actor, "finance.view", {}, assignments) ||
		hasEventCapability(actor, "finance.view", { id: eventId, societyId }, assignments) ||
		hasEventCapability(actor, "finance.manage", { id: eventId, societyId }, assignments);

	if (filters.paymentStatus || filters.attention) {
		if (filters.eventId) {
			const eventRow = await query<{ id: string; society_id: string | null }>(
				`SELECT id, society_id FROM events WHERE id = ?`,
				[filters.eventId],
			);
			const scope = eventRow.rows[0];
			if (!scope || !canSeeEventFinance(scope.id, scope.society_id)) {
				fail(403, "FORBIDDEN", "Finance access is required for payment filters");
			}
		} else if (!hasCapability(actor, "finance.view", {}, assignments)) {
			const financeEvents = await accessibleEventIds(actor, "finance.view");
			const financeManageEvents = await accessibleEventIds(actor, "finance.manage");
			const mergedFinance = new Set([...(financeEvents ?? []), ...(financeManageEvents ?? [])]);
			if (mergedFinance.size === 0) {
				fail(403, "FORBIDDEN", "Finance access is required for payment filters");
			}
		}
	}

	const where: string[] = [];
	const params: unknown[] = [];

	if (filters.eventId) {
		where.push("r.event_id = ?");
		params.push(filters.eventId);
	} else if (allowed !== null) {
		where.push(`r.event_id IN (${allowed.map(() => "?").join(", ")})`);
		params.push(...allowed);
	}
	if (filters.status) {
		where.push("r.registration_status = ?");
		params.push(filters.status);
	}
	if (filters.paymentStatus) {
		where.push("r.payment_status = ?");
		params.push(filters.paymentStatus);
	}
	if (filters.source) {
		where.push("r.registration_source = ?");
		params.push(filters.source);
	}
	if (filters.registeredFrom) {
		where.push("COALESCE(NULLIF(r.registration_date, ''), r.created_at) >= ?");
		params.push(filters.registeredFrom);
	}
	if (filters.registeredTo) {
		where.push("COALESCE(NULLIF(r.registration_date, ''), r.created_at) <= ?");
		params.push(filters.registeredTo);
	}
	if (filters.attention) {
		const staleCutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
		where.push(
			"(json_extract(r.payment_data, '$.manualReview') = 1 OR (r.registration_status = 'cancelled' AND r.payment_status = 'paid') OR (r.registration_status = 'pending' AND r.payment_status = 'pending' AND COALESCE(NULLIF(r.registration_date, ''), r.created_at) <= ?))",
		);
		params.push(staleCutoff);
	}
	if (filters.q) {
		// `instr`, not `LIKE`: a search term containing `%` or `_` must not become
		// a wildcard. The payment ledger already works this way.
		const term = filters.q.toLowerCase();
		where.push(
			"(instr(lower(COALESCE(r.user_name, '')), ?) > 0 OR instr(lower(COALESCE(r.user_email, '')), ?) > 0 OR instr(lower(COALESCE(r.ticket_id, '')), ?) > 0)",
		);
		params.push(term, term, term);
	}

	const whereSql = where.length ? ` WHERE ${where.join(" AND ")}` : "";

	const total = await query<{ count: number }>(
		`SELECT COUNT(*) AS count FROM registrations r${whereSql}`,
		params,
	);
	const rows = await query<Record<string, unknown>>(
		`SELECT r.*, ${registrationSettlementColumns}, e.title AS event_title, e.society_id AS event_society_id
		   FROM registrations r
		   LEFT JOIN events e ON e.id = r.event_id
		   ${whereSql}
		  ORDER BY r.created_at DESC
		  LIMIT ? OFFSET ?`,
		[...params, perPage, (page - 1) * perPage],
	);

	// Finance columns are projected only when the actor holds finance access for
	// every event in the result — the same rule the hook applied.
	let finance = true;
	for (const row of rows.rows) {
		const eventId = String(row.event_id ?? "");
		const societyId = (row.event_society_id as string | null) ?? null;
		if (!eventId || !canSeeEventFinance(eventId, societyId)) {
			finance = false;
			break;
		}
	}

	const registrations = rows.rows.map((row) =>
		registrationProjection(
			row,
			String(row.event_title ?? ""),
			String(row.event_society_id ?? ""),
			finance,
		),
	);
	const totalCount = total.rows[0]?.count ?? 0;

	return {
		registrations,
		total: totalCount,
		page,
		perPage,
		hasMore: (page - 1) * perPage + registrations.length < totalCount,
		finance,
	};
}

export async function getRegistration(actor: Actor, id: string) {
	const found = await query<Record<string, unknown>>(
		`SELECT r.*, ${registrationSettlementColumns}, e.title AS event_title, e.society_id AS event_society_id
		   FROM registrations r LEFT JOIN events e ON e.id = r.event_id
		  WHERE r.id = ?`,
		[id],
	);
	const row = found.rows[0];
	if (!row) fail(404, "REGISTRATION_NOT_FOUND", "Registration not found");

	const assignments = await loadAssignments(actor.id);
	const scope = { id: String(row.event_id ?? ""), societyId: (row.event_society_id as string | null) ?? null };
	const canView =
		hasCapability(actor, "registrations.view", {}, assignments) ||
		hasEventCapability(actor, "registrations.view", scope, assignments);
	const finance =
		hasCapability(actor, "finance.view", {}, assignments) ||
		hasEventCapability(actor, "finance.view", scope, assignments) ||
		hasEventCapability(actor, "finance.manage", scope, assignments);

	if (!canView && !finance) fail(403, "FORBIDDEN", "You cannot view this registration");

	return {
		registration: registrationProjection(
			row,
			String(row.event_title ?? ""),
			String(row.event_society_id ?? ""),
			finance,
		),
	};
}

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
		        COALESCE(p.provider, '') AS provider,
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
		        COALESCE(SUM(CASE WHEN provider = 'paygate' AND collected_paise > 0 THEN 1 ELSE 0 END), 0) AS paygate_count,
		        COALESCE(SUM(CASE WHEN provider = 'paygate' AND collected_paise > 0 THEN collected_paise ELSE 0 END), 0) AS paygate_collected_paise,
		        COALESCE(SUM(CASE WHEN provider = 'manual' AND collected_paise > 0 THEN 1 ELSE 0 END), 0) AS manual_count,
		        COALESCE(SUM(CASE WHEN provider = 'manual' AND collected_paise > 0 THEN collected_paise ELSE 0 END), 0) AS manual_collected_paise,
		        COALESCE(SUM(CASE WHEN provider NOT IN ('paygate', 'manual') AND collected_paise > 0 THEN 1 ELSE 0 END), 0) AS historical_count,
		        COALESCE(SUM(CASE WHEN provider NOT IN ('paygate', 'manual') AND collected_paise > 0 THEN collected_paise ELSE 0 END), 0) AS historical_collected_paise,
		        COALESCE(SUM(CASE WHEN manual_review = 1 OR status = 'partially_refunded' THEN 1 ELSE 0 END), 0) AS attention_count,
		        (SELECT COALESCE(SUM(amount_paise), 0) FROM payment_refunds
		          WHERE status IN ('queued', 'submitted', 'failed')) AS outstanding_refund_paise
		   FROM payments`,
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
			"Gross collection, refunds and net collection are application ledger values from PayGate, manual confirmations and preserved historical provider evidence; they are not a live bank settlement balance.",
	};
}

// ---------------------------------------------------------------------------
// Data health
// ---------------------------------------------------------------------------

export async function dataHealth(actor: Actor) {
	const assignments = await loadAssignments(actor.id);
	if (!hasCapability(actor, "reports.view", {}, assignments)) {
		fail(403, "FORBIDDEN", "You cannot view data health");
	}

	const counts = await query<{ table_name: string; count: number }>(
		`SELECT 'users' AS table_name, COUNT(*) AS count FROM users
		 UNION ALL SELECT 'events', COUNT(*) FROM events
		 UNION ALL SELECT 'registrations', COUNT(*) FROM registrations
		 UNION ALL SELECT 'societies', COUNT(*) FROM societies
		 UNION ALL SELECT 'organization_assignments', COUNT(*) FROM organization_assignments
		 UNION ALL SELECT 'payment_attempts', COUNT(*) FROM payment_attempts
		 UNION ALL SELECT 'admin_audit_log', COUNT(*) FROM admin_audit_log`,
	);

	const integrity = await query<{ integrity_check: string }>("PRAGMA integrity_check");
	const fk = await query<{ table: string; rowid: number; parent: string }>("PRAGMA foreign_key_check");

	const orphanTickets = await query<{ count: number }>(
		`SELECT COUNT(*) AS count FROM registrations
		  WHERE payment_status = 'paid' AND (ticket_id IS NULL OR ticket_id = '')`,
	);

	const integrityResult = integrity.rows[0]?.integrity_check ?? "unknown";
	const foreignKeyViolations = fk.rows.length;
	const paidWithoutTicket = num(orphanTickets.rows[0]?.count);

	// The page renders a triage list, not a wall of counts: each check below is
	// projected as an issue so the operator sees what is wrong and where to go.
	// A clean database yields an empty list, which the page shows as "No
	// inconsistencies found".
	const issues: DataHealthIssue[] = [];

	if (integrityResult !== "ok") {
		issues.push({
			id: "integrity",
			severity: "critical",
			category: "database",
			title: "Database integrity check failed",
			detail: `PRAGMA integrity_check returned ${JSON.stringify(integrityResult)}. Back up before writing anything further.`,
		});
	}

	if (foreignKeyViolations > 0) {
		issues.push({
			id: "foreign-keys",
			severity: "critical",
			category: "database",
			title: `${foreignKeyViolations} orphaned foreign-key ${foreignKeyViolations === 1 ? "row" : "rows"}`,
			detail: "Rows reference a parent that no longer exists. They will not appear in joined views.",
		});
	}

	if (paidWithoutTicket > 0) {
		issues.push({
			id: "paid-without-ticket",
			severity: "warning",
			category: "payments",
			title: `${paidWithoutTicket} paid ${paidWithoutTicket === 1 ? "registration has" : "registrations have"} no ticket`,
			detail: "The payment is recorded but no ticket id was issued, so the attendee cannot be checked in.",
			href: "/admin/registrations?paymentStatus=paid",
		});
	}

	// Deployment health belongs on this page because it is the triage surface an
	// operator already opens: a database that stopped answering, a backup that is
	// past its cadence, or a PayGate endpoint that refuses initiation for want of
	// `PAYGATE_SANDBOX=true` are all "something is wrong with this environment".
	//
	// A stale backup or a paused runner is reported here as a warning, not as a
	// readiness failure: it must not take the site out of rotation, and this page
	// is where an operator fixes it. `/healthz` carries the same check names
	// without the reasons.
	//
	// The readiness view here evaluates what it can without the job runner. The
	// scheduler's liveness is the web process's own healthcheck, and judging it
	// from inside the same process would be circular; the watchdog reads it from
	// outside.
	const readiness = await readinessReport({
		probeDatabase: async () => {
			await query("SELECT 1 AS ok");
		},
		lastTickMs: () => 0,
		lastError: () => "",
		expectJobs: false,
		paymentIssue: paymentHealth,
		latestBackupMs,
	});
	for (const check of readiness.checks) {
		if (check.status === "ok") continue;
		// "This build has no tree" is a deploy-gate fact (CD refuses to certify
		// it), not an operational problem for whoever is reading this page. It is
		// shown in the identity section, not as a triage row.
		if (check.name === "identity") continue;
		const deploymentCritical = check.role === "readiness";
		issues.push({
			id: `readiness-${check.name}`,
			severity: deploymentCritical ? "critical" : "warning",
			category: "deployment",
			title:
				check.name === "database"
					? "The database is not answering"
					: check.name === "schema"
						? "The database schema is behind this build"
						: check.name === "jobs"
							? "The job runner has stopped"
							: check.name === "payments"
								? "Payment reconciliation needs attention"
								: check.name === "backups"
								? "Backups are past their cadence"
								: "This build cannot be matched to a release",
			detail: deploymentCritical
				? `${check.detail}. /healthz is reporting 503 for this deployment.`
				: `${check.detail}. The site is still serving; this needs attention but does not take it offline.`,
		});
	}
	for (const integration of integrationReport()) {
		if (integration.status !== "blocked") continue;
		issues.push({
			id: `integration-${integration.name}`,
			severity: "warning",
			category: "integrations",
			title:
				integration.name === "paygate"
					? "PayGate is configured but refused"
					: "Mail is configured but refused",
			detail: integration.reason,
		});
	}

	return {
		// camelCase keys for the client type; the raw table names are not a stable
		// contract and the page labels them itself.
		counts: {
			users: tableCount(counts.rows, "users"),
			events: tableCount(counts.rows, "events"),
			registrations: tableCount(counts.rows, "registrations"),
			societies: tableCount(counts.rows, "societies"),
			organizationAssignments: tableCount(counts.rows, "organization_assignments"),
			paymentAttempts: tableCount(counts.rows, "payment_attempts"),
			auditLogEntries: tableCount(counts.rows, "admin_audit_log"),
		},
		integrity: integrityResult,
		foreignKeyViolations,
		paidWithoutTicket,
		issues,
		checkedAt: new Date().toISOString(),
	};
}

// ---------------------------------------------------------------------------
// User directory
// ---------------------------------------------------------------------------

export interface AdminUserFilters {
	q?: string;
	role?: string;
	page?: number;
	perPage?: number;
}

export interface AdminUserRow {
	id: string;
	name: string;
	email: string;
	role: string;
	avatar: string;
	createdAt: string;
	registrationsCount: number;
}

/**
 * `GET /api/admin/users` — the branch user directory.
 *
 * This exists because `/api/records/users` is a **self** policy: it is
 * always filtered to the caller's own row, and an admin capability deliberately
 * does not widen it (see `collections/policy.ts` and the e2e test that pins
 * that behaviour). The admin page therefore needs its own route, the same way
 * registrations and payments have one.
 *
 * Admin-only by role, not capability — matching `changeUserRole` and the
 * sidebar gate in `workspace-permissions.ts`, which already restricts
 * `/admin/users` to `legacyRole === "admin"`.
 */
export async function listAdminUsers(actor: Actor, filters: AdminUserFilters = {}) {
	if (actor.role !== "admin") {
		fail(403, "FORBIDDEN", "Only a branch administrator can list users");
	}

	const page = Math.max(1, filters.page ?? 1);
	const perPage = Math.min(100, Math.max(1, filters.perPage ?? 40));

	const where: string[] = [];
	const params: unknown[] = [];

	if (filters.q) {
		// `instr`, not `LIKE`: a search term containing `%` or `_` must not become
		// a wildcard. Same reasoning as `listRegistrations`.
		const term = filters.q.toLowerCase();
		where.push(
			"(instr(lower(COALESCE(u.name, '')), ?) > 0 OR instr(lower(COALESCE(u.email, '')), ?) > 0)",
		);
		params.push(term, term);
	}
	if (filters.role && filters.role !== "all") {
		where.push("u.role = ?");
		params.push(filters.role);
	}

	const whereSql = where.length ? ` WHERE ${where.join(" AND ")}` : "";

	const total =
		(
			await query<{ count: number }>(
				`SELECT COUNT(*) AS count FROM users u${whereSql}`,
				params,
			)
		).rows[0]?.count ?? 0;

	const rows = await query<{
		id: string;
		name: string | null;
		email: string | null;
		role: string | null;
		avatar: string | null;
		created_at: string | null;
		registrations_count: number;
	}>(
		`SELECT u.id, u.name, u.email, u.role, u.avatar, u.created_at,
		        (SELECT COUNT(*) FROM registrations r WHERE r.user_id = u.id) AS registrations_count
		   FROM users u${whereSql}
		  ORDER BY u.name, u.email
		  LIMIT ? OFFSET ?`,
		[...params, perPage, (page - 1) * perPage],
	);

	return {
		users: rows.rows.map((row) => ({
			id: row.id,
			name: row.name ?? "",
			email: row.email ?? "",
			role: row.role ?? "user",
			avatar: row.avatar ? `/files/users/${row.id}/${row.avatar}` : "",
			createdAt: row.created_at ?? "",
			registrationsCount: num(row.registrations_count),
		})),
		total: num(total),
		page,
		perPage,
		hasMore: page * perPage < num(total),
	};
}

// ---------------------------------------------------------------------------
// Role change
// ---------------------------------------------------------------------------

const ASSIGNABLE_ROLES = ["admin", "chair", "user", "content"];

export async function changeUserRole(actor: Actor, userId: string, role: string) {
	if (actor.role !== "admin") {
		fail(403, "FORBIDDEN", "Only a branch administrator can change a user role");
	}
	if (!ASSIGNABLE_ROLES.includes(role)) {
		fail(400, "INVALID_ROLE", "Unknown role");
	}

	let result: { user: { id: string; role: string } } | null = null;

	await withTransaction(async () => {
		// Target, administrator count and mutation share one transaction. Read
		// outside it, two concurrent demotions both see two admins and both
		// commit, leaving the application with none.
		const target = await query<{ id: string; role: string | null }>(
			`SELECT id, role FROM users WHERE id = ?`,
			[userId],
		);
		const row = target.rows[0];
		if (!row) fail(404, "USER_NOT_FOUND", "User not found");

		if (row.role === "admin" && role !== "admin") {
			const admins = await query<{ count: number }>(
				`SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`,
			);
			if ((admins.rows[0]?.count ?? 0) <= 1) {
				fail(409, "LAST_ADMIN", "Cannot remove the last branch administrator");
			}
		}

		await query(`UPDATE users SET role = ?, updated_at = ? WHERE id = ?`, [
			role,
			new Date().toISOString(),
			userId,
		]);
		if (row.role !== role) {
			await sessions.deleteForUser(userId);
		}
		await audit({
			actorId: actor.id,
			action: "access.role-change",
			entityType: "user",
			entityId: userId,
			before: { role: row.role },
			after: { role },
		});
		result = { user: { id: userId, role } };
	});

	return result ?? { user: { id: userId, role } };
}

// ---------------------------------------------------------------------------
// Event lifecycle commands
// ---------------------------------------------------------------------------

export async function archiveEvent(actor: Actor, eventId: string, note: string) {
	const event = await query<{ id: string; society_id: string | null; is_deleted: number }>(
		`SELECT id, society_id, is_deleted FROM events WHERE id = ?`,
		[eventId],
	);
	const row = event.rows[0];
	if (!row) fail(404, "EVENT_NOT_FOUND", "Event not found");

	const assignments = await loadAssignments(actor.id);
	if (!hasEventCapability(actor, "events.archive", { id: row.id, societyId: row.society_id }, assignments)) {
		fail(403, "FORBIDDEN", "You cannot archive this event");
	}
	if (row.is_deleted === 1) fail(409, "ALREADY_ARCHIVED", "This event is already archived");

	await withTransaction(async () => {
		// Archive hides history from active operations, so it must not hide an
		// unresolved obligation. The page hides the button; this refuses a caller
		// that bypasses it, inside the same transaction that flips the row.
		const closeout = await buildEventCloseout(eventId);
		if (!closeout.readyToArchive) {
			fail(
				409,
				"EVENT_NOT_SETTLED",
				`Resolve closeout blockers before archive: ${closeout.blockers.map((item) => item.label).join("; ")}`,
			);
		}
		await query(`UPDATE events SET is_deleted = 1, updated_at = ? WHERE id = ?`, [
			new Date().toISOString(),
			eventId,
		]);
		await audit({
			actorId: actor.id,
			action: "event.archive",
			eventId,
			entityType: "event",
			entityId: eventId,
			note,
			before: { isDeleted: false },
			after: { isDeleted: true },
		});
	});

	return { event: { id: eventId, isDeleted: true } };
}

export async function cancelEvent(actor: Actor, eventId: string, note: string) {
	return withTransaction(async () => {
		const event = await query<{ id: string; society_id: string | null; status: string | null }>(
			`SELECT id, society_id, status FROM events WHERE id = ?`, [eventId],
		);
		const row = event.rows[0];
		if (!row) fail(404, "EVENT_NOT_FOUND", "Event not found");
		const assignments = await loadAssignments(actor.id);
		if (!hasEventCapability(actor, "events.cancel", { id: row.id, societyId: row.society_id }, assignments)) {
			fail(403, "FORBIDDEN", "You cannot cancel this event");
		}
		if (row.status === "completed") fail(409, "EVENT_COMPLETED", "A completed event cannot be cancelled");
		const cancelledEvent = { id: eventId, status: "cancelled" };
		if (row.status === "cancelled") {
			return { event: cancelledEvent, alreadyCancelled: true, cancelled: 0, refundReview: 0, manualRefundRequired: 0, releasedPending: 0 };
		}

		const now = new Date().toISOString();
		const noticesQueued = await enqueueEventCancellation(eventId, now);
		await query("UPDATE events SET status = 'cancelled', registration_open = 0 WHERE id = ?", [eventId]);
		const pending = await query(`SELECT COUNT(*) AS n FROM registrations WHERE event_id = ?
			AND registration_status = 'pending' AND payment_status = 'pending'`, [eventId]);
		await query(
			`UPDATE payments SET manual_review = 1, review_reason = 'Event cancelled: refund amount requires finance review'
			  WHERE event_id = ? AND collected_paise > refunded_paise`,
			[eventId],
		);
		const affected = await query(
			`UPDATE registrations AS r SET registration_status = 'cancelled',
			        payment_status = CASE WHEN payment_status = 'pending' THEN 'failed' ELSE payment_status END,
			        payment_data = json_set(CASE WHEN json_valid(payment_data) THEN payment_data ELSE '{}' END,
			          '$.eventCancelledAt', ?)
			  WHERE event_id = ? AND registration_status IS NOT 'cancelled' RETURNING id`,
			[now, eventId],
		);
		await query(
			`UPDATE registrations SET payment_data = json_set(
			        CASE WHEN json_valid(payment_data) THEN payment_data ELSE '{}' END,
			        '$.manualReview', json('true'), '$.reviewReason', 'Event cancelled: refund amount requires finance review')
			  WHERE event_id = ? AND (
			    payment_status = 'paid' OR EXISTS (
			      SELECT 1 FROM payments p WHERE p.registration_id = registrations.id AND p.collected_paise > p.refunded_paise
			    )
			  )`,
			[eventId],
		);
		await query("UPDATE coupons SET used_count = 0 WHERE event_id = ?", [eventId]);
		await reconcileEventWaitlist(eventId, now);
		await recomputeEventCounters(eventId);

		// Review is derived from money the attendee actually paid, whether it is
		// itemised in the ledger or only in the legacy `payment_status` column.
		const review = await query<{ registration_id: string }>(
			`SELECT r.id AS registration_id FROM registrations r
			  WHERE r.event_id = ? AND (
			    r.payment_status = 'paid' OR EXISTS (
			      SELECT 1 FROM payments p WHERE p.registration_id = r.id AND p.collected_paise > p.refunded_paise
			    )
			  )`,
			[eventId],
		);
		const refundReview = review.rows.length;
		const releasedPending = num(pending.rows[0]?.n);
		await audit({
			actorId: actor.id, action: "event.cancel", eventId, entityType: "event", entityId: eventId, note,
			before: { status: row.status },
			after: { status: "cancelled", cancelled: affected.rows.length, refundReview, releasedPending, noticesQueued },
		});
		return { event: cancelledEvent, alreadyCancelled: false, cancelled: affected.rows.length,
			refundReview, manualRefundRequired: refundReview, releasedPending };
	});
}

export async function recomputeEvent(actor: Actor, eventId: string) {
	const event = await query<{ id: string; society_id: string | null }>(
		`SELECT id, society_id FROM events WHERE id = ?`,
		[eventId],
	);
	const row = event.rows[0];
	if (!row) fail(404, "EVENT_NOT_FOUND", "Event not found");

	const assignments = await loadAssignments(actor.id);
	if (!hasEventCapability(actor, "events.edit", { id: row.id, societyId: row.society_id }, assignments)) {
		fail(403, "FORBIDDEN", "You cannot recompute this event");
	}

	await recomputeEventCounters(eventId);

	const counters = await query<{ registered_count: number; checked_in_count: number }>(
		`SELECT registered_count, checked_in_count FROM events WHERE id = ?`,
		[eventId],
	);
	return {
		event: {
			id: eventId,
			registeredCount: counters.rows[0]?.registered_count ?? 0,
			checkedInCount: counters.rows[0]?.checked_in_count ?? 0,
		},
	};
}
