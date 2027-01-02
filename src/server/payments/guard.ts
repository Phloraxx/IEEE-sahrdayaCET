/**
 * Payment confirmation guard — port of the legacy helper.
 *
 * The scenario this exists for: a payment is real, but the seat it was meant to
 * buy is gone. The event was cancelled, the registration was cancelled and its
 * capacity released, or the event was soft-deleted. Issuing a ticket would
 * resurrect released capacity or a cancelled event, so the payment is recorded
 * for manual review instead.
 *
 * Money is never discarded — it is parked, not applied.
 */

import { query } from "@/lib/db.server";

export interface GuardRegistration {
	id: string;
	event_id: string;
	registration_status: string | null;
}

export interface Disposition {
	blocked: boolean;
	reason: string;
}

/**
 * May a successful payment mint/confirm a ticket for this registration?
 *
 * A missing registration, a cancelled registration, a missing/cancelled/deleted
 * event all block. Everything else allows.
 */
export async function paymentConfirmationDisposition(
	registration: GuardRegistration | undefined,
): Promise<Disposition> {
	if (!registration) {
		return { blocked: true, reason: "Payment arrived for an unavailable registration" };
	}
	if (registration.registration_status === "cancelled") {
		return {
			blocked: true,
			reason: "The payment gateway reported a successful payment after the registration seat was released",
		};
	}
	if (!registration.event_id) {
		return { blocked: true, reason: "Payment arrived for a registration with no event" };
	}

	const found = await query<{ status: string | null; is_deleted: number }>(
		"SELECT status, is_deleted FROM events WHERE id = ?",
		[registration.event_id],
	);
	const event = found.rows[0];
	if (!event) {
		return { blocked: true, reason: "Payment arrived after the event became unavailable" };
	}
	if (event.is_deleted === 1) {
		return { blocked: true, reason: "Payment arrived after the event was archived" };
	}
	if (event.status === "cancelled") {
		return { blocked: true, reason: "Payment arrived after the event was cancelled" };
	}
	return { blocked: false, reason: "" };
}
