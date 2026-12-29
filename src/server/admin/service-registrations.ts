import type { ManualQuote } from "@/lib/offline-payment";
import { query } from "@/lib/db.server";
import { hasCapability, hasEventCapability, type Actor } from "@/server/authz/capabilities";
import { loadAssignments } from "@/server/workspace/service";
import { fail } from "@/server/http/errors";
import {
	parsePaymentData,
	registrationSettlementColumns,
	registrationSnapshot,
} from "@/server/registration/projection";
import { accessibleEventIds } from "./service-shared";

// ---------------------------------------------------------------------------
// Registrations
// ---------------------------------------------------------------------------

export interface RegistrationFilters {
 memberId?:string;
	eventId?: string;
	status?: string;
	paymentStatus?: string;
	source?: string;
	q?: string;
	registeredFrom?: string;
	registeredTo?: string;
	attention?: boolean;
	deliveryFailed?: boolean;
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
    updatedAt?: string;
    editor?: { festival:boolean; assigned:string; workshops:{id:string;title:string;full:boolean}[] };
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
	manualQuote?: ManualQuote | null;
  manualConfirmation?: Record<string, unknown> | null;
	internalNotes?: string;
}

/**
 * The admin list/detail row, built on the shared snapshot.
 *
 * The snapshot owns how money and dispute state are read; this adds the
 * event context and academic fields the lists show, and strips every finance
 * field unless the caller holds finance access for the whole result.
 */
function registrationProjection(
	row: Record<string, unknown>,
	eventTitle: string,
	eventSocietyId: string,
	includeFinance: boolean,
	includeProfile = true,
): AdminRegistrationRow {
	const snap = registrationSnapshot(row)!;
	const base: AdminRegistrationRow = {
		id: snap.id,
        updatedAt:String(row.updated_at??""),
		event: snap.event,
		eventId: snap.event,
		eventTitle,
		eventSocietyId,
		user: includeProfile ? snap.user : "",
		userName: snap.userName,
		userEmail: snap.userEmail,
		userPhone: includeProfile ? snap.userPhone : "",
		registrationStatus: snap.registrationStatus,
		checkedIn: snap.checkedIn,
		checkedInAt: typeof row.checked_in_at === "string" ? row.checked_in_at : null,
		ticketId: snap.ticketId,
		registrationDate: snap.registrationDate,
		createdAt: String(row.created_at ?? ""),
		registrationSource: snap.registrationSource,
		programmeCode: includeProfile ? String(row.programme_code ?? "") : "",
		programme: includeProfile ? String(row.programme_code ?? "") : "",
		semester: includeProfile ? String(row.semester ?? "") : "",
		studyYear: null,
		ieeeMember: includeProfile ? row.ieee_member === 1 : false,
		ieeeMemberId: includeProfile ? String(row.ieee_member_id ?? "") : "",
		formResponses: includeProfile
			? row.form_responses
				? (JSON.parse(String(row.form_responses)) as Record<string, unknown>)
				: null
			: null,
	};

	if (!includeFinance) return base;
	const data = parsePaymentData(row.payment_data) as Record<string, unknown> | null;
	const allowed = [
		"provider",
		"providerStatus",
		"paymentId",
		"requestedAmountPaise",
		"payableAmountPaise",
		"payableAmount",
		"expiresAt",
		"paidAt",
		"manualReview",
		"reviewReason",
	];

	return {
		...base,
		paymentStatus: snap.paymentStatus,
		amount: snap.amount,
		collectedAmount: snap.collectedAmount,
		refundedAmount: snap.refundedAmount,
		netCollectedAmount: snap.netCollectedAmount,
		paymentMethod: snap.paymentMethod,
		couponCode: snap.couponCode,
		discountSource: String(row.discount_source ?? ""),
		discountAmount: snap.discountAmount,
		paymentData: data
			? Object.fromEntries(
					allowed
						.filter((key) => ["string", "number", "boolean"].includes(typeof data[key]))
						.map((key) => [key, data[key]]),
				)
			: null,
		paymentTicketId: String(row.payment_ticket_id ?? ""),
		provider: snap.provider,
		providerStatus: snap.providerStatus,
		manualReview: snap.manualReview,
		reviewReason: snap.reviewReason,
		manualConfirmation: snap.manualConfirmation,
		manualQuote: snap.manualQuote,
		internalNotes: snap.internalNotes,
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

	const where: string[] = [];
	const params: unknown[] = [];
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
			where.push(`r.event_id IN (${[...mergedFinance].map(() => "?").join(",")})`);
			params.push(...mergedFinance);
			if (mergedFinance.size === 0) {
				fail(403, "FORBIDDEN", "Finance access is required for payment filters");
			}
		}
	}

	if (filters.eventId) {
		where.push("r.event_id = ?");
		params.push(filters.eventId);
	} else if (allowed !== null) {
		where.push(`r.event_id IN (${allowed.map(() => "?").join(", ")})`);
		params.push(...allowed);
	}
	if (filters.deliveryFailed)
		where.push(
			"EXISTS (SELECT 1 FROM notification_outbox n WHERE n.registration_id=r.id AND n.kind IN ('ticket','receipt') AND n.status='failed' AND n.attempts>=8)",
		);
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
	if(filters.memberId){where.push("r.user_id=?");params.push(filters.memberId);}
 if (filters.q) {
		// `instr`, not `LIKE`: a search term containing `%` or `_` must not become
		// a wildcard. The payment ledger already works this way.
		const term = filters.q.toLowerCase();
		where.push(
			"(instr(lower(r.id), ?) > 0 OR instr(COALESCE(r.user_phone, ''), ?) > 0 OR instr(lower(COALESCE(r.user_name, '')), ?) > 0 OR instr(lower(COALESCE(r.user_email, '')), ?) > 0 OR instr(lower(COALESCE(r.ticket_id, '')), ?) > 0)",
		);
		params.push(term, term, term, term, term);
        if (actor.role === "admin") {
            const base = where.pop();
            where.push(`(${base} OR r.ieee_member_id = ? OR lower(json_extract(r.form_responses, '$.referralCode')) = ?)`);
            params.push(term,term);
        }
	}

	const whereSql = where.length ? ` WHERE ${where.join(" AND ")}` : "";

	const total = await query<{ count: number }>(`SELECT COUNT(*) AS count FROM registrations r${whereSql}`, params);
	const rows = await query<Record<string, unknown>>(
		`SELECT r.*, ${registrationSettlementColumns}, e.title AS event_title, e.society_id AS event_society_id
		   FROM registrations r
		   LEFT JOIN events e ON e.id = r.event_id
		   ${whereSql}
		  ORDER BY r.created_at DESC, r.id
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
		registrationProjection(row, String(row.event_title ?? ""), String(row.event_society_id ?? ""), finance),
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
			canView,
		),
	};
}
