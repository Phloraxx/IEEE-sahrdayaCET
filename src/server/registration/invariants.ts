/**
 * Authoritative registration creation invariants shared between self-service
 * (`src/server/registration/create.ts`) and staff manual registration
 * (`src/server/admin/operations.ts`).
 */

import { query } from "@/lib/db.server";
import {
	activeOffers,
	activeRegistrations,
	reconcileEventWaitlist,
	validOfferForUser,
	type WaitlistRow,
} from "./waitlist";

export function validateRequiredFormFields(
	formTemplateRaw: string | null | undefined,
	responses: Record<string, unknown>,
): { ok: true } | { ok: false; label: string } {
	let fields: unknown;
	try {
		fields = formTemplateRaw ? JSON.parse(formTemplateRaw) : [];
	} catch {
		fields = [];
	}
	if (!Array.isArray(fields)) return { ok: true };

	for (const raw of fields) {
		if (!raw || typeof raw !== "object") continue;
		const field = raw as Record<string, unknown>;
		if (!field.required) continue;
		const key = String(field.name ?? field.id ?? "");
		let value = responses[key];
		if (value === undefined && field.id) value = responses[String(field.id)];
		const missing =
			value === undefined ||
			value === null ||
			(typeof value === "string" && value.trim() === "");
		if (missing) {
			return { ok: false, label: String(field.label ?? key) };
		}
	}
	return { ok: true };
}

export type CapacityCheckResult =
	| { available: true; offer: WaitlistRow | null }
	| { available: false; offer: WaitlistRow | null };

/**
 * Reconcile waitlist offers and enforce event capacity against active seats plus
 * unexpired waitlist reservations. Must run inside `withTransaction`.
 */
export async function reserveEventCapacity(
	eventId: string,
	maxCapacity: number,
	userId: string | null,
	nowMs: number,
	nowIso: string,
	capacityOverride = false,
): Promise<CapacityCheckResult> {
	await reconcileEventWaitlist(eventId, nowIso);
	const active = await activeRegistrations(eventId);
	const reserved = await activeOffers(eventId, nowMs);
	const offer = userId ? await validOfferForUser(eventId, userId, nowMs) : null;

	if (maxCapacity > 0 && !capacityOverride) {
		const occupied = active.length + reserved.length;
		const blocked = offer ? active.length >= maxCapacity : occupied >= maxCapacity;
		if (blocked) {
			return { available: false, offer };
		}
	}
	return { available: true, offer };
}

/** Mark an accepted waitlist offer and clear its partial-unique `active_key` with NULL. */
export async function finalizeAcceptedOffer(
	offerId: string,
	registrationId: string,
	nowIso: string,
): Promise<void> {
	await query(
		`UPDATE event_waitlist
		    SET status = 'accepted', active_key = NULL, accepted_registration = ?, updated_at = ?
		  WHERE id = ?`,
		[registrationId, nowIso, offerId],
	);
}

export interface RegistrationInsertInput {
	id: string;
	userId: string | null;
	eventId: string;
	userName: string;
	userEmail: string;
	userPhone: string;
	formResponses: Record<string, unknown>;
	programmeCode: string | null;
	semester: string | null;
	ieeeMember: boolean;
	ieeeMembershipId: string | null;
	discountSource: string;
	couponCode: string | null;
	baseFeePaise: number;
	discountPaise: number;
	finalFeePaise: number;
	paymentStatus: string;
	registrationStatus: string;
	registrationDate: string;
	ticketId: string | null;
	paymentTicketId: string | null;
	paymentData: string | null;
	registrationSource: "self_service" | "admin";
	internalNotes?: string | null;
	createdBy?: string | null;
	nowIso: string;
}

/** Shared single SQL insertion into `registrations` enforcing consistent columns. */
export async function insertRegistrationRow(input: RegistrationInsertInput): Promise<void> {
	await query(
		`INSERT INTO registrations (
		   id, user_id, event_id, user_name, user_email, user_phone, form_responses,
		   programme_code, semester, ieee_member, ieee_member_id, discount_source,
		   coupon_code, amount, discount_amount, base_fee_paise, discount_paise,
		   final_fee_paise, payment_status, registration_status, registration_date,
		   ticket_id, payment_ticket_id, payment_data, checked_in, checked_in_at,
		   registration_source, internal_notes, created_by, created_at, updated_at
		 ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,'',?,?,?,?,?)`,
		[
			input.id,
			input.userId,
			input.eventId,
			input.userName,
			input.userEmail,
			input.userPhone,
			JSON.stringify(input.formResponses),
			input.programmeCode,
			input.semester,
			input.ieeeMember ? 1 : 0,
			input.ieeeMembershipId,
			input.discountSource,
			input.couponCode,
			input.finalFeePaise / 100,
			input.discountPaise / 100,
			input.baseFeePaise,
			input.discountPaise,
			input.finalFeePaise,
			input.paymentStatus,
			input.registrationStatus,
			input.registrationDate,
			input.ticketId,
			input.paymentTicketId,
			input.paymentData,
			input.registrationSource,
			input.internalNotes ?? "",
			input.createdBy ?? null,
			input.nowIso,
			input.nowIso,
		],
	);
}
