import { query, withTransaction } from "@/lib/db.server";
import { audit } from "@/server/audit";
import { enqueueEventCancellation } from "@/server/notifications/outbox";
import {
	hasEventCapability,
	type Actor,
} from "@/server/authz/capabilities";
import { loadAssignments } from "@/server/workspace/service";
import { fail } from "@/server/http/errors";
import { recomputeEventCounters, reconcileEventWaitlist } from "@/server/registration/waitlist";
import { buildEventCloseout } from "@/server/admin/closeout";
import { num } from "./service-shared";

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

	await withTransaction(async () => {
		await recomputeEventCounters(eventId);
		await audit({ actorId: actor.id, eventId, action: "event.recompute" });
	});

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

