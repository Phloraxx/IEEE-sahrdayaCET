/** The operations feed: one event's workspace snapshot, projected per caller. */

import { query } from "@/lib/db.server";
import type { Actor } from "@/server/authz/capabilities";
import { fail } from "@/server/http/errors";
import { registrationSettlementColumns, registrationSnapshot } from "@/server/registration/projection";
import { eventHasSessions } from "@/server/attendance/service";
import { buildEventCloseout } from "@/server/admin/closeout";
import type { AdminEventOperations } from "./operations-types";
import {
	addToSummary,
	emptySummary,
	eventPayload,
	eventPermissions,
	loadEvent,
	num,
	projectEvent,
	projectSummary,
	projectionOf,
	cancellationRequestSnapshot,
	str,
	type RegistrationRow,
} from "./operations-shared";

// ---------------------------------------------------------------------------
// the operations feed
// ---------------------------------------------------------------------------

export async function getEventOperations(actor: Actor, eventId: string): Promise<AdminEventOperations> {
	const event = await loadEvent(eventId);
	const permissions = await eventPermissions(actor, event);

	const mayView =
		permissions["registrations.view"] === true ||
		permissions["events.edit"] === true ||
		permissions["finance.view"] === true;
	// 404, not 403: a foreign event must not confirm its own existence.
	if (!mayView && !permissions["events.view"]) fail(404, "EVENT_NOT_FOUND", "Event not found");

	const flags = projectionOf(permissions);

	if (!mayView)
		return {
			event: projectEvent(eventPayload(event), flags),
			permissions,
			summary: {},
		} as unknown as AdminEventOperations;
	const registrations = await query<RegistrationRow>(
		`SELECT r.*, ${registrationSettlementColumns} FROM registrations r WHERE event_id = ? ORDER BY registration_date DESC, id DESC`,
		[eventId],
	);
	const summary = addToSummary(emptySummary(), registrations.rows);

	const attention: unknown[] = [];
	const nowMs = Date.now();
	for (const row of flags.finance ? registrations.rows : []) {
		const snapshot = registrationSnapshot(row);
		if (!snapshot) continue;
		const registrationTime = Date.parse(snapshot.registrationDate || "");
		const stalePending =
			snapshot.registrationStatus === "pending" &&
			snapshot.paymentStatus === "pending" &&
			Number.isFinite(registrationTime) &&
			nowMs - registrationTime >= 10 * 60 * 1000;
		if (
			flags.finance &&
			(snapshot.manualReview ||
				(snapshot.registrationStatus === "cancelled" && snapshot.paymentStatus === "paid") ||
				stalePending)
		) {
			// Attention rows are always the full snapshot: they exist to be acted on.
			if (attention.length < 30) attention.push(snapshot);
		}
	}

	const response: Record<string, unknown> = {
		event: projectEvent(eventPayload(event), flags),
		summary: projectSummary(summary, flags),
		permissions,
	};

	if (flags.registrations) {
		const waiting = await query<{ n: number }>(
			`SELECT COUNT(*) AS n FROM event_waitlist WHERE event_id = ? AND status = 'waiting'`,
			[eventId],
		);
		const offered = await query<{ n: number }>(
			`SELECT COUNT(*) AS n FROM event_waitlist WHERE event_id = ? AND status = 'offered'`,
			[eventId],
		);
		response.waitlist = {
			waiting: num(waiting.rows[0]?.n),
			offered: num(offered.rows[0]?.n),
			reserved: num(event.waitlist_reserved_count),
		};
	}

	if (flags.finance) {
		response.attention = attention;
		const requests = await query<Record<string, unknown>>(
			`SELECT * FROM registration_cancellation_requests
			  WHERE event_id = ? AND status IN ('open','accepted')
			  ORDER BY requested_at, id LIMIT 100`,
			[eventId],
		);
		// One `IN (...)` read instead of one read per request. better-sqlite3 is
		// synchronous, so a 100-row loop was 100 sequential event-loop stalls with
		// no concurrency to gain from them.
		const registrationIds = requests.rows
			.map((request) => str(request.registration_id))
			.filter((id) => id.length > 0);

		const registrationsById = new Map<string, RegistrationRow>();
		if (registrationIds.length > 0) {
			const registrations = await query<RegistrationRow>(
				`SELECT r.*, ${registrationSettlementColumns} FROM registrations r WHERE id IN (${registrationIds.map(() => "?").join(",")})`,
				registrationIds,
			);
			for (const row of registrations.rows) registrationsById.set(String(row.id), row);
		}

		const cancellationRequests = requests.rows.map((request) => ({
			request: cancellationRequestSnapshot(request),
			registration: registrationSnapshot(registrationsById.get(str(request.registration_id))),
		}));
		response.cancellationRequests = cancellationRequests;
		response.financeDisclaimer = "Recorded collections are an application ledger, not a live bank balance.";
	}

	if (flags.edit) {
		const coupons = await query<Record<string, unknown>>(
			`SELECT * FROM coupons WHERE event_id = ? ORDER BY created_at`,
			[eventId],
		);
		response.coupons = coupons.rows.map((row) => ({
			id: str(row.id),
			code: str(row.code),
			discountPercent: num(row.discount_percent),
			maxUses: num(row.max_uses),
			usedCount: num(row.used_count),
			expiresAt: str(row.expires_at),
			isActive: num(row.is_active) === 1,
		}));
	}

	if (flags.reports) {
		const rows = await query<Record<string, unknown>>(
			`SELECT * FROM admin_audit_log WHERE event_id = ? ORDER BY created_at DESC LIMIT 25`,
			[eventId],
		);
		response.audit = rows.rows.map((row) => ({
			id: str(row.id),
			action: str(row.action),
			note: flags.finance ? str(row.note) : "",
			actor: str(row.actor_id),
			registration: str(row.registration_id),
			created: str(row.created_at),
		}));
	}

	if (flags.attendance) {
		const hasSessions = await eventHasSessions(eventId);
		const count = await query<{ n: number }>(`SELECT COUNT(*) AS n FROM event_sessions WHERE event_id = ?`, [
			eventId,
		]);
		response.attendance = {
			mode: hasSessions ? "sessions" : "legacy",
			sessionCount: num(count.rows[0]?.n),
		};
	}

	// Closeout readiness is derived from the rows above and below it, not from
	// the caller's paged view, so the tab and the archive command agree.
	if (flags.edit || flags.reports) {
		const closeout = await buildEventCloseout(eventId);
		if (!flags.finance) {
			const hidden = closeout.blockers.some((b) => b.restricted);
			closeout.blockers = closeout.blockers.filter((b) => !b.restricted);
			if (hidden)
				closeout.blockers.push({
					area: "overview",
					code: "restricted",
					label: "Ask the finance lead to finish reconciliation",
					restricted: true,
					count: 1,
				});
			const { paymentExceptions: _payments, unresolvedRefundRequests: _requests, ...metrics } = closeout.metrics;
			response.closeout = { ...closeout, metrics };
		} else response.closeout = closeout;
	}

	// The projections above strip finance/edit fields per caller; the DTO
	// type is the contract the workspace renders against (absent fields are
	// optional on it), so the assembled snapshot is claimed once, here.
	return response as unknown as AdminEventOperations;
}
