/**
 * Shared internals for the admin event-operations modules.
 *
 * Split out of `operations.ts` by subdomain (read feed / manual
 * registration / registration commands / cancellation decisions); the
 * public entry point remains `@/server/admin/operations`, which
 * re-exports the four subdomain APIs. This module is internal to that
 * family — nothing outside `admin/operations-*` should import it.
 */

import { query } from "@/lib/db.server";
import { parseJsonArray, parseJsonObject, parseJsonStringArray } from "@/lib/json";
import {
	hasEventCapability,
	type Actor,
	type Capability,
} from "@/server/authz/capabilities";
import { loadAssignments } from "@/server/workspace/service";
import { fail } from "@/server/http/errors";
import {
	collectedAmount as sharedCollectedAmount,
	providerKind as sharedProviderKind,
	refundedAmount as sharedRefundedAmount,
	registrationSettlementColumns,
	type registrationSnapshot,
} from "@/server/registration/projection";
import { discountPaise, finalFeePaise } from "@/server/registration/helpers";

export function str(value: unknown): string {
	return typeof value === "string" ? value : value == null ? "" : String(value);
}

export function num(value: unknown, fallback = 0): number {
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : fallback;
}

// ---------------------------------------------------------------------------
// rows
// ---------------------------------------------------------------------------

export interface EventRow {
	id: string;
	title: string;
	slug: string;
	date: string;
	end_date: string | null;
	venue: string | null;
	status: string | null;
	price: number | null;
	base_fee_paise: number | null;
	society_id: string | null;
	max_capacity: number | null;
	registration_open: number | null;
	registration_start: string | null;
	time_tbc: number;
	registration_mode: string | null;
	collect_ieee_member: number | null;
	check_in_enabled: number | null;
	is_deleted: number | null;
	form_template: string | null;
	registered_count: number | null;
	checked_in_count: number | null;
	eligible_semesters: string | null;
	eligible_programmes: string | null;
	waitlist_reserved_count: number | null;
	ieee_member_discount_percent: number | null;
	refund_policy: string | null;
	refund_request_until: string | null;
	self_cancellation_until: string | null;
	registration_deadline: string | null;
}

export type RegistrationRow = Record<string, unknown> & { id: string; collected_paise?: number; refunded_paise?: number };

export async function loadEvent(eventId: string): Promise<EventRow> {
	const result = await query<EventRow>(`SELECT * FROM events WHERE id = ?`, [eventId]);
	const row = result.rows[0];
	if (!row) fail(404, "EVENT_NOT_FOUND", "Event not found");
	return row;
}

export async function loadRegistration(id: string): Promise<RegistrationRow> {
	const result = await query<RegistrationRow>(`SELECT r.*, ${registrationSettlementColumns} FROM registrations r WHERE id = ?`, [id]);
	const row = result.rows[0];
	if (!row) fail(404, "REGISTRATION_NOT_FOUND", "Registration not found");
	return row;
}

// ---------------------------------------------------------------------------
// permissions and projection
// ---------------------------------------------------------------------------

export const PERMISSION_CAPABILITIES: Capability[] = [
	"events.view", "events.edit", "events.publish", "events.cancel", "events.archive", "events.complete",
	"registrations.view", "registrations.manage", "registrations.manual", "checkin.manage",
	"finance.view", "finance.manage", "assignments.manage", "content.manage", "reports.view",
	"certificates.view", "certificates.manage_templates", "certificates.issue", "certificates.send",
	"certificates.revoke",
];

export async function eventPermissions(actor: Actor, event: EventRow): Promise<Record<string, boolean>> {
	const assignments = await loadAssignments(actor.id);
	const context = { id: event.id, societyId: event.society_id };
	const result: Record<string, boolean> = {};
	for (const capability of PERMISSION_CAPABILITIES) {
		result[capability] = hasEventCapability(actor, capability, context, assignments);
	}
	return result;
}

export interface Projection {
	finance: boolean;
	reports: boolean;
	edit: boolean;
	registrations: boolean;
	attendance: boolean;
	audience: boolean;
	workflow: boolean;
}

export function projectionOf(permissions: Record<string, boolean>): Projection {
	return {
		finance: permissions["finance.view"] === true || permissions["finance.manage"] === true,
		reports: permissions["reports.view"] === true,
		edit: permissions["events.edit"] === true,
		registrations:
			permissions["registrations.view"] === true ||
			permissions["registrations.manage"] === true ||
			permissions["registrations.manual"] === true,
		attendance: permissions["events.edit"] === true || permissions["checkin.manage"] === true,
		audience: permissions["events.edit"] === true || permissions["registrations.manual"] === true,
		workflow:
			permissions["events.edit"] === true ||
			permissions["events.publish"] === true ||
			permissions["events.cancel"] === true ||
			permissions["events.archive"] === true ||
			permissions["events.complete"] === true,
	};
}

// ---------------------------------------------------------------------------
// snapshots
// ---------------------------------------------------------------------------

export function providerKind(row: RegistrationRow): string {
	return sharedProviderKind(row as never);
}

export function collectedAmount(row: RegistrationRow): number {
	return sharedCollectedAmount(row);
}

export function refundedAmount(row: RegistrationRow): number {
	return sharedRefundedAmount(row);
}

export function emptySummary() {
	return {
		totalRecords: 0, active: 0, confirmed: 0, pending: 0, cancelled: 0, checkedIn: 0,
		paidCount: 0, paidAmount: 0, confirmedPaidAmount: 0,
		pendingPaymentCount: 0, pendingPaymentAmount: 0,
		failedCount: 0, notRequiredCount: 0,
		refundedCount: 0, refundedAmount: 0,
		manualPaidCount: 0, manualPaidAmount: 0,
		providerPaidCount: 0, providerPaidAmount: 0,
		cancelledPaidCount: 0, cancelledPaidAmount: 0,
		reviewCount: 0, discountAmount: 0,
		adminCreatedCount: 0, selfServiceCount: 0,
		providers: {} as Record<string, { count: number; paidCount: number; amount: number }>,
	};
}

export function addToSummary(summary: ReturnType<typeof emptySummary>, rows: RegistrationRow[]) {
	summary.totalRecords += rows.length;
	for (const row of rows) {
		const registrationStatus = str(row.registration_status);
		const paymentStatus = str(row.payment_status);
		const amount = finalFeePaise(row as never) / 100;
		// Summaries report registration fees, not the provider's checkout total.
		const collected = Math.min(amount, collectedAmount(row));
		const refunded = Math.min(amount, refundedAmount(row));
		const source = str(row.registration_source) || "self_service";
		const data = parseJsonObject(row.payment_data);
		const kind = providerKind(row);

		if (registrationStatus !== "cancelled") summary.active++;
		if (registrationStatus === "confirmed") summary.confirmed++;
		if (registrationStatus === "pending") summary.pending++;
		if (registrationStatus === "cancelled") summary.cancelled++;
		if (num(row.checked_in) === 1) summary.checkedIn++;
		if (source === "admin") summary.adminCreatedCount++;
		else summary.selfServiceCount++;

		if (registrationStatus !== "cancelled") {
			summary.discountAmount += discountPaise(row as never) / 100;
		}

		if (collected > 0) {
			summary.paidCount++;
			summary.paidAmount += collected;
			if (registrationStatus === "confirmed") summary.confirmedPaidAmount += collected;
			if (registrationStatus === "cancelled") {
				summary.cancelledPaidCount++;
				summary.cancelledPaidAmount += collected;
			}
			if (kind === "manual") {
				summary.manualPaidCount++;
				summary.manualPaidAmount += collected;
			} else {
				summary.providerPaidCount++;
				summary.providerPaidAmount += collected;
			}
		}
		if (paymentStatus === "pending" && registrationStatus !== "cancelled") {
			summary.pendingPaymentCount++;
			summary.pendingPaymentAmount += Math.max(0, amount - collected);
		} else if (paymentStatus === "failed") {
			summary.failedCount++;
		} else if (paymentStatus === "not_required") {
			summary.notRequiredCount++;
		}
		if (refunded > 0) {
			summary.refundedCount++;
			summary.refundedAmount += refunded;
		}

		if (data.manualReview === true || (registrationStatus === "cancelled" && paymentStatus === "paid")) {
			summary.reviewCount++;
		}

		summary.providers[kind] ??= { count: 0, paidCount: 0, amount: 0 };
		summary.providers[kind].count++;
		if (collected > 0) {
			summary.providers[kind].paidCount++;
			summary.providers[kind].amount += collected;
		}
	}
	return summary;
}

export function projectSummary(summary: ReturnType<typeof emptySummary>, flags: Projection) {
	if (flags.finance) return summary;
	const keys = [
		"totalRecords", "active", "confirmed", "pending", "cancelled",
		"checkedIn", "adminCreatedCount", "selfServiceCount",
	] as const;
	const projected: Record<string, number> = {};
	for (const key of keys) projected[key] = summary[key];
	return projected;
}

export function eventPayload(event: EventRow) {
	const formTemplate = parseJsonArray(event.form_template);
	return {
		id: event.id,
		title: event.title ?? "",
		slug: event.slug ?? "",
		date: event.date ?? "",
		endDate: event.end_date ?? "",
		venue: event.venue ?? "",
		status: event.status ?? "",
		price: num(event.price),
		registrationOpen: num(event.registration_open) === 1,
		registrationStart: event.registration_start,
		registrationDeadline: event.registration_deadline,
		timeTbc: Boolean(event.time_tbc),
		registrationMode: event.registration_mode ?? "",
		collectIeeeMember: num(event.collect_ieee_member) === 1,
		eligibleSemesters: parseJsonStringArray(event.eligible_semesters),
		eligibleProgrammes: parseJsonStringArray(event.eligible_programmes),
		formTemplate: Array.isArray(formTemplate) ? formTemplate : [],
		checkInEnabled: num(event.check_in_enabled) === 1,
		isArchived: num(event.is_deleted) === 1,
		maxCapacity: num(event.max_capacity),
		registeredCount: num(event.registered_count),
		checkedInCount: num(event.checked_in_count),
		society: event.society_id ?? "",
	};
}

export function projectEvent(payload: ReturnType<typeof eventPayload>, flags: Projection) {
	if (flags.finance && flags.edit) return payload;
	const keys = [
		"id", "title", "slug", "date", "endDate", "venue", "status", "price",
		"registrationOpen", "registrationStart","registrationDeadline","timeTbc","registrationMode", "checkInEnabled", "isArchived",
		"maxCapacity", "registeredCount", "checkedInCount", "society",
	] as const;
	const projected: Record<string, unknown> = {};
	for (const key of keys) projected[key] = payload[key];
	if (flags.audience) {
		projected.collectIeeeMember = payload.collectIeeeMember;
		projected.eligibleSemesters = payload.eligibleSemesters;
		projected.eligibleProgrammes = payload.eligibleProgrammes;
	}
	if (flags.edit) projected.formTemplate = payload.formTemplate;
	return projected;
}

export function projectSnapshot(snapshot: ReturnType<typeof registrationSnapshot>, flags: Projection) {
	if (!snapshot) return null;
	if (flags.finance) return snapshot;
	const keys = [
		"id", "event", "user", "userName", "userEmail", "userPhone",
		"registrationStatus", "ticketId", "checkedIn", "checkedInAt",
		"registrationDate", "registrationSource",
	] as const;
	const projected: Record<string, unknown> = {};
	for (const key of keys) projected[key] = snapshot[key];
	return projected;
}

// ---------------------------------------------------------------------------
// the operations feed
// ---------------------------------------------------------------------------


export function cancellationRequestSnapshot(row: Record<string, unknown>) {
	return {
		id: str(row.id),
		kind: str(row.kind),
		status: str(row.status),
		reason: str(row.reason),
		requestedAt: str(row.requested_at),
		decisionAt: str(row.decision_at),
		resolutionNote: str(row.resolution_note),
		resolvedAt: str(row.resolved_at),
	};
}
