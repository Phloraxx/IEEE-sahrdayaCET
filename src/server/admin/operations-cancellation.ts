/** Cancellation-request decisions (accept/decline with refund handling). */

import { query, withTransaction } from "@/lib/db.server";
import { audit } from "@/server/audit";
import { hasEventCapability, type Actor } from "@/server/authz/capabilities";
import { loadAssignments } from "@/server/workspace/service";
import { fail } from "@/server/http/errors";
import { approveRefund, refundAmountPaise } from "@/server/payments/refunds";
import { cancellationRequestSnapshot, loadEvent, str } from "./operations-shared";

// ---------------------------------------------------------------------------
// cancellation decisions
// ---------------------------------------------------------------------------

export async function decideCancellationRequest(
	actor: Actor,
	requestId: string,
	input: { action?: unknown; note?: unknown; amountPaise?: unknown },
) {
	const action = str(input.action).trim();
	const note = str(input.note).trim();

	if (action !== "accept" && action !== "decline") {
		fail(400, "INVALID_DECISION", "Decision must be accept or decline");
	}
	if (!note) fail(400, "NOTE_REQUIRED", "A decision note is required");

	return withTransaction(async () => {
		const found = await query<Record<string, unknown>>(
			`SELECT * FROM registration_cancellation_requests WHERE id = ?`,
			[requestId],
		);
		const request = found.rows[0];
		// 404 for a missing request, and 404 for one the actor cannot reach.
		if (!request) fail(404, "REQUEST_NOT_FOUND", "Cancellation request not found");

		const event = await loadEvent(str(request.event_id));
		const assignments = await loadAssignments(actor.id);
		if (
			!hasEventCapability(actor, "finance.manage", { id: event.id, societyId: event.society_id }, assignments)
		) {
			fail(404, "REQUEST_NOT_FOUND", "Cancellation request not found");
		}

		const current = str(request.status);
		const target = action === "accept" ? "accepted" : "declined";
		if (current === target) return { request: cancellationRequestSnapshot(request) };
		if (current !== "open") {
			fail(409, "REQUEST_ALREADY_DECIDED", "This request has already been decided");
		}

		const now = new Date().toISOString();
		if (action === "accept") {
			await approveRefund({
				registrationId: str(request.registration_id), requestId, amount: refundAmountPaise(input.amountPaise),
				actorId: actor.id, note: note.slice(0, 2000), now,
			});
		}
		await query(
			`UPDATE registration_cancellation_requests
			    SET status = ?, active_key = ?, decision_at = ?, decision_by = ?,
			        resolution_note = ?, updated_at = ?
			  WHERE id = ?`,
			[target, target === "declined" ? "" : str(request.active_key), now, actor.id, note.slice(0, 2000), now, requestId],
		);

		await audit({
			eventId: event.id,
			registrationId: str(request.registration_id),
			actorId: actor.id,
			action: `registration.refund-request.${target}`,
			note,
			entityType: "registration_cancellation_request",
			entityId: requestId,
		});

		const updated = await query<Record<string, unknown>>(
			`SELECT * FROM registration_cancellation_requests WHERE id = ?`,
			[requestId],
		);
		const row = updated.rows[0];
		if (!row) fail(404, "REQUEST_NOT_FOUND", "Cancellation request not found");
		return { request: cancellationRequestSnapshot(row) };
	});
}
