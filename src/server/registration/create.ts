import { knownReferral } from "@/server/festival/referrals.server";
import { infiniaPilot } from "@/server/payments/paygate";
import {claimError} from "@/lib/festival-claim";
import {memberFeeINR,passFeeINR} from "@/server/festival/lineup.server";
import {getEdition} from '@/server/festival/edition.server';
import {verifyBooking,recordBooking,offer as festivalOffer} from '@/server/festival/booking.server';
/**
 * The registration create command.
 *
 * Port of `POST /api/events/{id}/register` from
 * the legacy helper.
 *
 * Everything below runs inside **one** `withTransaction` (BEGIN IMMEDIATE), so
 * the capacity check, the insert, the waitlist reconciliation and the counter
 * updates are a single atomic unit. That is what makes overselling impossible:
 * the read of "how many seats are taken" and the write that takes one cannot be
 * separated by another request.
 *
 * Order matters and is preserved from the hook:
 *   1. event availability
 *   2. a previous manual-review payment blocks a second attempt
 *   3. idempotent replay (before the window checks — a retry may recover its
 *      committed response even if the event closed in between)
 *   4. registration window / time semantics
 *   5. eligibility
 *   6. required form fields
 *   7. waitlist reconciliation, then capacity
 *   8. pricing
 *   9. insert + waitlist acceptance + counters
 */

import { query, withTransaction } from "@/lib/db.server";
import { evaluateAudienceEligibility } from "@/lib/event-audience";
import { getEventEndTimestamp, type EventLifecycleInput } from "@/lib/event-lifecycle";
import { parseJsonStringArray } from "@/lib/json";
import { couponLookup } from "./coupons";
import {
	amountRupees,
	finalFeePaise,
	generatePaymentTicketId,
	generateTicketId,
	jsonObject,
	replayCompatible,
} from "./helpers";
import { verifiedMembership } from "@/server/registration/membership";
import { enqueueForRegistration } from "@/server/notifications/outbox";
import { calculate } from "./pricing";
import {
	finalizeAcceptedOffer,
	insertRegistrationRow,
	reserveEventCapacity,
	validateRequiredFormFields,
} from "./invariants";
import {
	cancellationDeadline,
	dateMs,
	lifecycleOf,
	recomputeCouponUsedCount,
	registrationMode,
	updateSeatCounters,
	type EventRow,
	type RegistrationRow,
} from "./waitlist";

export interface CreateInput {
	eventId: string;
	userId: string;
	/** Free-form answers from the registration form. */
	formResponses: Record<string, unknown>;
	couponCode?: string;
	/** Injected for tests; defaults to now. */
	now?: Date;
}

export interface CreateSuccess {
	ok: true;
	status: number;
	registrationId: string;
	ticketId: string;
	paymentRequired: boolean;
	amount: number;
	registrationStatus: string;
	paymentStatus: string;
	reused: boolean;
}

export interface CreateFailure {
	ok: false;
	status: number;
	code: string;
	error: string;
}

export type CreateResult = CreateSuccess | CreateFailure;

function fail(status: number, code: string, error: string): CreateFailure {
	return { ok: false, status, code, error };
}



/**
 * Create (or idempotently replay) a registration.
 *
 * Returns a result object rather than throwing, so the route can map it to a
 * status code without a try/catch ladder.
 */
export async function createRegistration(input: CreateInput): Promise<CreateResult> {
	const requestedTime = input.now;

	const responses = input.formResponses ?? {};
	const couponCode = String(input.couponCode ?? "").trim().toUpperCase();

	try {
		return await withTransaction(async (): Promise<CreateResult> => {
			const now = requestedTime ?? new Date();
			const nowMs = now.getTime();
			const nowIsoValue = now.toISOString();
			const found = await query<EventRow>("SELECT * FROM events WHERE id = ?", [input.eventId]);
			const event = found.rows[0];
			if (!event) return fail(404, "EVENT_NOT_FOUND", "Event not found");

			if (event.is_deleted === 1 || event.status !== "published") {
				return fail(400, "EVENT_UNAVAILABLE", "Event is not available for registration");
			}

			// A cancelled registration whose payment is under organizer review is
			// financially real: never allow a second attempt (and a possible second
			// charge) while that review is open.
			const previous = await query<RegistrationRow>(
				"SELECT * FROM registrations WHERE user_id = ? AND event_id = ?",
				[input.userId, input.eventId],
			);
			for (const row of previous.rows) {
				if (row.registration_status !== "cancelled") continue;
				const data = jsonObject(row.payment_data);
				if (data.manualReview === true) {
					return fail(
						400,
						"PAYMENT_UNDER_REVIEW",
						"A previous payment for this event is under organizer review",
					);
				}
			}

			// Idempotent replay. Runs before the window checks on purpose: a retry
			// must be able to recover its committed response even if the event has
			// closed in the meantime.
			const duplicates = await query<RegistrationRow>(
				`SELECT * FROM registrations
				  WHERE user_id = ? AND event_id = ? AND registration_status <> 'cancelled'
				  LIMIT 1`,
				[input.userId, input.eventId],
			);
			const existing = duplicates.rows[0];
			if (existing) {
				const existingCoupon = existing.coupon_code ?? "";
				const sameCoupon =
					existingCoupon === couponCode ||
					(existing.discount_source === "ieee_member" && existingCoupon === "");
				if (!sameCoupon || !replayCompatible(existing.form_responses, responses)) {
					return fail(409, "ALREADY_REGISTERED", "You are already registered for this event");
				}

				const needsPayment =
					existing.registration_status === "pending" &&
					existing.payment_status === "pending" &&
					finalFeePaise(existing) > 0;

				return {
					ok: true,
					status: 200,
					registrationId: existing.id,
					ticketId: (needsPayment ? existing.payment_ticket_id : existing.ticket_id) ?? "",
					paymentRequired: needsPayment,
					amount: amountRupees(existing),
					registrationStatus: existing.registration_status ?? "",
					paymentStatus: existing.payment_status ?? "",
					reused: true,
				};
			}

			// Registration window.
			const mode = registrationMode(event);
			if (mode !== "internal") {
				return fail(
					400,
					"REGISTRATION_CLOSED",
					mode === "external"
						? "This event uses external registration"
						: "Registration is closed for this event",
				);
			}
			if (event.registration_open !== 1) {
				return fail(400, "REGISTRATION_CLOSED", "Registration is closed for this event");
			}

			const lifecycle = lifecycleOf(event);
			const end = getEventEndTimestamp(lifecycle);
			if (end !== null && end <= nowMs) {
				return fail(400, "EVENT_ENDED", "This event has already ended");
			}
			const startMs = dateMs(event.registration_start);
			if (startMs && startMs > nowMs) {
				return fail(400, "REGISTRATION_NOT_OPEN", "Registration has not opened yet");
			}
			const deadlineMs = dateMs(event.registration_deadline);
			if (deadlineMs && deadlineMs <= nowMs) {
				return fail(400, "REGISTRATION_CLOSED", "Registration deadline has passed");
			}

			const edition = await getEdition(input.eventId);
			const festival = edition ? await festivalOffer(edition,nowMs) : null;
			const acceptedTerms = festival?.terms;
			if (festival) {
				const problem = await verifyBooking(festival,event.form_template,input.userId,responses);
				if (problem) return fail(409,'FESTIVAL_UNAVAILABLE',problem);
			}

			// Eligibility, before capacity or a coupon can be consumed.
			const eligibility = evaluateAudienceEligibility(
				{
					eligibleSemesters: parseJsonStringArray(event.eligible_semesters),
					eligibleProgrammes: parseJsonStringArray(event.eligible_programmes),
				},
				{
					programmeCode: String(responses.programmeCode ?? ""),
					branch: String(responses.branch ?? ""),
					semester: String(responses.semester ?? ""),
				},
			);
			if (!eligibility.eligible) {
				return fail(400, eligibility.code, eligibility.message);
			}

			// Required dynamic form fields.
			const requiredCheck = validateRequiredFormFields(event.form_template, responses);
			if (!requiredCheck.ok) {
				return fail(400, "REQUIRED_FIELD_MISSING", `Required field '${requiredCheck.label}' is missing`);
			}

			// Reconcile waitlist and enforce capacity atomically inside the transaction.
			const capacityCheck = await reserveEventCapacity(
				input.eventId,
				festival?.capacity ?? (Number(event.max_capacity) || 0),
				input.userId,
				nowMs,
				nowIsoValue,
			);
			if (!capacityCheck.available) {
				return fail(409, "EVENT_FULL", "Event is at full capacity");
			}
			const offer = capacityCheck.offer;
			const refreshed = await query<EventRow>("SELECT * FROM events WHERE id = ?", [
				input.eventId,
			]);
			const currentEvent = refreshed.rows[0] ?? event;

			// Pricing.
			let membershipId = '';
			if (edition) {
				if(couponCode)return fail(400,'INVALID_COUPON','Referral codes are not discount coupons.');
				const id = responses.ieeeMembershipId ?? '';
				const referral = responses.referralCode ?? '';
				const error = claimError(id,referral);
				if (error) return fail(400,'INVALID_CLAIM',error);
				if (!(await knownReferral(input.eventId, String(referral))))
					return fail(400,"INVALID_CLAIM","Referral code not found. Check the code or leave it blank.");
				membershipId=String(id);
				if(membershipId) {
					const duplicate = await query("SELECT 1 FROM registrations WHERE event_id=? AND ieee_member_id=? AND registration_status <> 'cancelled' LIMIT 1",[input.eventId,membershipId]);
					if(duplicate.rows.length) return fail(409,'MEMBER_CLAIM_CONFLICT','This ID cannot be used for another pass. Check your ID or contact the organisers.');
				}
			} else membershipId = await verifiedMembership(input.userId);
			const pricing = await calculate(
				{
					id: currentEvent.id,
					base_fee_paise: currentEvent.base_fee_paise,
					price: currentEvent.price,
					ieee_member_discount_percent: edition ? 100*(passFeeINR-memberFeeINR)/passFeeINR : currentEvent.ieee_member_discount_percent,
				},
				{
					isIeeeMember: Boolean(membershipId),
					ieeeMembershipId: membershipId,
					couponCode,
				},
				couponLookup,
			);
			if (!pricing.ok) return fail(pricing.status, pricing.code, pricing.error);

			if (edition && pricing.finalFeePaise !== responses.quotePaise) return fail(409,'PRICE_CHANGED','Review the current price before continuing.');
			const needsPayment = pricing.finalFeePaise > 0;
			const registrationId = crypto.randomUUID();
			// NULL, not "": the unique index on ticket_id is partial
			// (`WHERE ticket_id IS NOT NULL`), and an empty string is NOT NULL, so
			// two unpaid registrations would collide on ''.
			const ticketId = needsPayment ? null : generateTicketId();
			const paymentTicketId = needsPayment ? generatePaymentTicketId() : null;

			await insertRegistrationRow({
				id: registrationId,
				userId: input.userId,
				eventId: input.eventId,
				userName: String(responses.name ?? ""),
				userEmail: String(responses.email ?? ""),
				userPhone: String(responses.phone ?? ""),
				formResponses: edition?{...responses,isIeeeMember:!!membershipId,ieeeMembershipId:membershipId||undefined}:responses,
				programmeCode: eligibility.programmeCode || null,
				semester: eligibility.semester || null,
				ieeeMember: Boolean(membershipId),
				ieeeMembershipId: membershipId || null,
				discountSource: pricing.discountSource,
				couponCode: pricing.appliedCouponCode || null,
				baseFeePaise: pricing.baseFeePaise,
				discountPaise: pricing.appliedDiscountPaise,
				finalFeePaise: pricing.finalFeePaise,
				paymentStatus: needsPayment ? "pending" : "not_required",
				registrationStatus: needsPayment ? "pending" : "confirmed",
				registrationDate: nowIsoValue,
				ticketId,
				paymentTicketId,
				paymentData: needsPayment
					? JSON.stringify({ provider: "paygate", providerStatus: "not_initialized", ...(edition ? {acceptedTerms} : {}), ...(edition && infiniaPilot(input.eventId) ? {pilotConsent:true} : {}), refundPolicyText: currentEvent.refund_policy ?? "", refundDeadline: cancellationDeadline(currentEvent, true) })
					: edition ? JSON.stringify({acceptedTerms}) : null,
				registrationSource: "self_service",
				nowIso: nowIsoValue,
			});

			if (edition) await recordBooking(edition,registrationId,responses,nowIsoValue);

			if (offer) {
				await finalizeAcceptedOffer(offer.id, registrationId, nowIsoValue);
			}

			await updateSeatCounters(currentEvent, nowMs);

			if (pricing.discountSource === "coupon" && pricing.appliedCouponCode) {
				await recomputeCouponUsedCount(pricing.appliedCouponCode, input.eventId);
			}

			// A free registration is confirmed by the insert above and never
			// passes through the payment transition that queues the ticket, so
			// queue it here in the same transaction.
			if (!needsPayment) {
				await enqueueForRegistration(registrationId);
			}

			return {
				ok: true,
				status: 201,
				registrationId,
				ticketId: (needsPayment ? paymentTicketId : ticketId) ?? "",
				paymentRequired: needsPayment,
				amount: pricing.finalFeePaise / 100,
				registrationStatus: needsPayment ? "pending" : "confirmed",
				paymentStatus: needsPayment ? "pending" : "not_required",
				reused: false,
			};
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		// The partial unique index is the last line of defence against a double
		// seat; surface it as a conflict rather than a 500.
		if (/UNIQUE|registrations_active_uq/i.test(message)) {
			return fail(409, "ALREADY_REGISTERED", "You are already registered for this event");
		}
		return fail(500, "REGISTRATION_FAILED", "Could not complete this registration");
	}
}

export type { EventLifecycleInput };

// ---------------------------------------------------------------------------
// request body validation
// ---------------------------------------------------------------------------

/** How many questions a form answer set may carry. */
export const MAX_FORM_RESPONSES = 100;
/** Bytes of UTF-8 allowed for one answer value. */
export const MAX_FORM_RESPONSE_BYTES = 4 * 1024;

export type RegistrationBody =
	| { ok: true; formResponses: Record<string, unknown>; couponCode?: string }
	| { ok: false; code: string; error: string };

/**
 * Validate the answer shape `createRegistration` expects.
 *
 * Answers are scalars (a string, number, boolean) or an array of booleans for a
 * checkbox question. An object or a nested array is refused rather than stored:
 * nothing reads one, and it is how a 4 MB document became a registration row.
 */
export function parseRegistrationBody(body: Record<string, unknown>): RegistrationBody {
	const raw = body.formResponses;
	if (raw !== undefined && raw !== null && (typeof raw !== "object" || Array.isArray(raw))) {
		return { ok: false, code: "INVALID_BODY", error: "formResponses must be an object" };
	}

	const entries = Object.entries((raw ?? {}) as Record<string, unknown>);
	if (entries.length > MAX_FORM_RESPONSES) {
		return { ok: false, code: "BODY_TOO_LARGE", error: "Too many form answers" };
	}

	const formResponses: Record<string, unknown> = {};
	for (const [key, value] of entries) {
		if (value === null || value === undefined) continue;
		if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
			if (typeof value === "string" && Buffer.byteLength(value, "utf8") > MAX_FORM_RESPONSE_BYTES) {
				return { ok: false, code: "BODY_TOO_LARGE", error: `The answer to ${key} is too long` };
			}
			formResponses[key] = value;
			continue;
		}
		if (Array.isArray(value) && value.every((item) => typeof item === "boolean")) {
			if (value.length > MAX_FORM_RESPONSES) {
				return { ok: false, code: "BODY_TOO_LARGE", error: `The answer to ${key} has too many entries` };
			}
			formResponses[key] = value;
			continue;
		}
		return { ok: false, code: "INVALID_BODY", error: `The answer to ${key} must be a plain value` };
	}

	const coupon = body.couponCode;
	if (coupon !== undefined && coupon !== null && typeof coupon !== "string") {
		return { ok: false, code: "INVALID_BODY", error: "couponCode must be a string" };
	}
	const couponCode = typeof coupon === "string" ? coupon.slice(0, 64) : undefined;

	return { ok: true, formResponses, couponCode };
}

