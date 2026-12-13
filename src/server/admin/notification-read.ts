/**
 * One registration's email delivery state, as the attendee drawer shows it.
 *
 * Read by the route that owns the page. It was an API endpoint called by the
 * browser; the shape and the authorization are the same.
 */
import { audit } from "@/server/audit";
import { withTransaction } from "@/lib/db.server";
import { fail } from "@/server/http/errors";
import { canManageRegistration } from "@/server/registration/attendee-surfaces";
import { notificationSnapshot } from "@/server/notifications/outbox";
import { enqueue } from "@/server/notifications/outbox";
import { finalFeePaise } from "@/server/registration/helpers";
import type { Actor } from "@/server/authz/capabilities";

export interface RegistrationDelivery {
	ticketAvailable: boolean;
	receiptAvailable: boolean;
	notifications: Awaited<ReturnType<typeof notificationSnapshot>>;
}

export async function getRegistrationDelivery(
	actor: Actor,
	registrationId: string,
): Promise<RegistrationDelivery> {
	const { registration } = await canManageRegistration(actor, registrationId);
	const hasTicket = Boolean(registration.ticket_id);
	const settled = registration.payment_status === "paid" || registration.payment_status === "refunded";
	return {
		ticketAvailable: registration.registration_status === "confirmed" && hasTicket,
		receiptAvailable: settled && finalFeePaise(registration) > 0 && hasTicket,
		notifications: await notificationSnapshot(registration.id),
	};
}

/** Requeue one email for a registration, through the outbox. */
export async function resendRegistrationEmail(actor: Actor, registrationId: string, kind: "ticket" | "receipt") {
	return withTransaction(async () => {
		const { registration } = await canManageRegistration(actor, registrationId);
		const delivery = (await notificationSnapshot(registration.id))[kind];
		if (delivery?.status === "sending" || delivery?.status === "pending")
			fail(409, "ALREADY_QUEUED", "This email is already queued.");
		const id = await enqueue(
			{
				registrationId: registration.id,
				registrationStatus: registration.registration_status ?? "",
				paymentStatus: registration.payment_status ?? "",
				ticketId: registration.ticket_id,
				userEmail: registration.user_email,
				finalFeePaise: finalFeePaise(registration),
			},
			kind,
			true,
		);
		if (!id) fail(409, "EMAIL_UNAVAILABLE", "Check the email address and registration status before resending.");
		await audit({
			actorId: actor.id,
			registrationId,
			eventId: registration.event_id,
			action: `resend.${kind}`,
			before: delivery?.status,
			after: "pending",
		});
		return { success: true };
	});
}
