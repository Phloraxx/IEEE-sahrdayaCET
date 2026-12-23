import { getEdition } from "@/server/festival/edition.server";
/** Manual (staff-created) event registrations. */

import { logError } from "@/lib/logger";
import { query, withTransaction } from "@/lib/db.server";
import { audit } from "@/server/audit";
import { hasEventCapability, type Actor } from "@/server/authz/capabilities";
import { loadAssignments } from "@/server/workspace/service";
import { fail } from "@/server/http/errors";
import {
	cancellationDeadline,
	recomputeCouponUsedCount,
	recomputeEventCounters,
	reconcileEventWaitlist,
} from "@/server/registration/waitlist";
import {
	finalizeAcceptedOffer,
	insertRegistrationRow,
	reserveEventCapacity,
	validateRequiredFormFields,
} from "@/server/registration/invariants";
import { registrationSettlementColumns, registrationSnapshot } from "@/server/registration/projection";
import {
	generatePaymentTicketId,
	generateTicketId,
} from "@/server/registration/helpers";
import { verifiedMembership } from "@/server/registration/membership";
import { calculate } from "@/server/registration/pricing";
import { couponLookup } from "@/server/registration/coupons";
import { enqueueForRegistration } from "@/server/notifications/outbox";
import { loadEvent, num, str, type EventRow, type RegistrationRow } from "./operations-shared";

// ---------------------------------------------------------------------------
// manual registration
// ---------------------------------------------------------------------------

export interface ManualRegistrationInput {
	name?: unknown;
	email?: unknown;
	phone?: unknown;
	userId?: unknown;
	couponCode?: unknown;
	paymentMode?: unknown;
	paymentMethod?: unknown;
	paymentReference?: unknown;
	amountOverride?: unknown;
	capacityOverride?: unknown;
	note?: unknown;
	formResponses?: unknown;
}

export async function createManualRegistration(
	actor: Actor,
	eventId: string,
	input: ManualRegistrationInput,
) {
	const event = await loadEvent(eventId);
	const assignments = await loadAssignments(actor.id);
	const context = { id: event.id, societyId: event.society_id };

	if (!hasEventCapability(actor, "registrations.manual", context, assignments)) {
		fail(404, "EVENT_NOT_FOUND", "Event not found");
	}
	if (num(event.is_deleted) === 1 || str(event.status) === "cancelled") {
		fail(409, "EVENT_FINAL", "Cancelled or archived events cannot receive new registrations");
	}

	const name = str(input.name).trim();
	const email = str(input.email).trim().toLowerCase();
	const phone = str(input.phone).trim();
	const phoneKey = phone.replace(/\D/g, "");
	const userId = str(input.userId).trim();
	const couponCode = str(input.couponCode).trim().toUpperCase();
	const paymentMode = str(input.paymentMode) || "pending";
	const paymentMethod = str(input.paymentMethod || (paymentMode === "paid" ? "other" : ""))
		.trim()
		.toLowerCase();
	const note = str(input.note).trim();
	const capacityOverride = input.capacityOverride === true;

	const financeSensitive =
		paymentMode === "paid" || paymentMode === "waived" || input.amountOverride !== undefined;
	if (financeSensitive && !hasEventCapability(actor, "finance.manage", context, assignments)) {
		fail(
			403,
			"FINANCE_FORBIDDEN",
			"Finance permission is required for paid, waived, or overridden manual registrations",
		);
	}
	if (capacityOverride && !hasEventCapability(actor, "events.edit", context, assignments)) {
		fail(403, "CAPACITY_FORBIDDEN", "Event management permission is required to override capacity");
	}

	let formResponses = input.formResponses ?? {};
	if (typeof formResponses === "string") {
		try {
			formResponses = JSON.parse(formResponses);
		} catch {
			formResponses = {};
		}
	}
	if (!formResponses || typeof formResponses !== "object") formResponses = {};
	const responses = formResponses as Record<string, unknown>;
	if (responses.name === undefined) responses.name = name;
	if (responses.email === undefined) responses.email = email;
	if (responses.phone === undefined) responses.phone = phone;

	if (!name || (!email && !phoneKey)) {
		fail(400, "INVALID_ATTENDEE", "Name and at least an email or phone number are required");
	}
	if (email && email.indexOf("@") <= 0) fail(400, "INVALID_ATTENDEE", "Email address is invalid");
	if (phone && phoneKey.length < 7) fail(400, "INVALID_ATTENDEE", "Phone number is too short");
	if (!["paid", "pending", "waived"].includes(paymentMode)) {
		fail(400, "INVALID_PAYMENT_MODE", "Payment mode must be paid, pending, or waived");
	}
	if (paymentMode === "paid" && !["cash", "upi", "bank", "other"].includes(paymentMethod)) {
		fail(400, "INVALID_PAYMENT_METHOD", "Choose cash, UPI, bank, or other for an offline payment");
	}
	if (capacityOverride && !note) {
		fail(400, "NOTE_REQUIRED", "A note is required when overriding capacity");
	}

	const registrationId = await withTransaction(async () => {
		const current = await query<EventRow>(`SELECT * FROM events WHERE id = ?`, [eventId]);
		const currentEvent = current.rows[0];
		if (!currentEvent) fail(404, "EVENT_NOT_FOUND", "Event not found");
		if (num(currentEvent.is_deleted) === 1 || str(currentEvent.status) === "cancelled") {
			fail(409, "EVENT_FINAL", "Cancelled or archived events cannot receive new registrations");
		}

		if(await getEdition(eventId)) fail(409,"FESTIVAL_MANUAL","Use the attendee flow to verify festival terms and workshop inventory.");

		// Required fields from the event's own form template.
		const requiredCheck = validateRequiredFormFields(currentEvent.form_template, responses);
		if (!requiredCheck.ok) {
			fail(400, "REQUIRED_FIELD_MISSING", `Required field '${requiredCheck.label}' is missing`);
		}

		// Capacity, measured against active registrations plus reserved offers.
		const nowMs = Date.now();
		const now = new Date(nowMs).toISOString();
		const capacity = await reserveEventCapacity(
			eventId,
			num(currentEvent.max_capacity),
			userId || null,
			nowMs,
			now,
			capacityOverride,
		);
		if (!capacity.available) {
			fail(409, "EVENT_FULL", "Event is at full capacity");
		}
		const offered = capacity.offer;

		if (userId) {
			const user = await query(`SELECT id FROM users WHERE id = ?`, [userId]);
			if (!user.rows[0]) fail(400, "USER_NOT_FOUND", "Selected user was not found");
		}

		// Duplicate: by user id when linked, else by email, else by phone.
		const duplicate = userId
			? await query(
					`SELECT id FROM registrations WHERE user_id = ? AND event_id = ? AND registration_status != 'cancelled' LIMIT 1`,
					[userId, eventId],
				)
			: email
				? await query(
						`SELECT id FROM registrations WHERE user_id IS NULL AND user_email = ? AND event_id = ? AND registration_status != 'cancelled' LIMIT 1`,
						[email, eventId],
					)
				: await query(
						`SELECT id FROM registrations WHERE user_id IS NULL AND user_phone = ? AND event_id = ? AND registration_status != 'cancelled' LIMIT 1`,
						[phone, eventId],
					);
		if (duplicate.rows[0]) {
			fail(409, "ALREADY_REGISTERED", "An active registration already exists for this attendee");
		}

		const membershipId = await verifiedMembership(userId);
		const pricing = await calculate(
			{
				id: currentEvent.id,
				base_fee_paise: currentEvent.base_fee_paise,
				price: currentEvent.price,
				ieee_member_discount_percent: currentEvent.ieee_member_discount_percent,
			},
			{
				isIeeeMember: Boolean(membershipId),
				ieeeMembershipId: membershipId,
				couponCode,
				validateProvider: false,
			},
			couponLookup,
		);
		if (!pricing.ok) fail(pricing.status ?? 400, pricing.code, pricing.error);

		let finalPaise = pricing.finalFeePaise;
		const basePaise = pricing.baseFeePaise;
		let discountPaiseValue = pricing.appliedDiscountPaise;
		const discountSource = pricing.discountSource;
		const appliedCoupon = pricing.appliedCouponCode ?? "";

		if (input.amountOverride !== undefined && input.amountOverride !== null && input.amountOverride !== "") {
			const overrideAmount = Number(input.amountOverride);
			const overridePaise = Math.round(overrideAmount * 100);
			if (
				!Number.isSafeInteger(overridePaise) || !Number.isFinite(overrideAmount) ||
				overrideAmount < 0 ||
				Math.abs(overrideAmount * 100 - overridePaise) > 0.000001
			) {
				fail(400, "INVALID_AMOUNT", "Amount override must be non-negative with at most two decimal places");
			}
			if (!note) fail(400, "NOTE_REQUIRED", "A note is required when overriding the registration amount");
			finalPaise = overridePaise;
			discountPaiseValue = Math.max(0, basePaise - finalPaise);
		}

		let paymentStatus = "pending";
		let registrationStatus = "pending";
		const paymentData: Record<string, unknown> = {
			provider: "manual",
			providerStatus: "manual_pending",
			paymentMethod: paymentMode === "paid" ? paymentMethod : "",
			createdAt: now,
			refundPolicyText: currentEvent.refund_policy ?? "",
			refundDeadline: cancellationDeadline(currentEvent, true),
			manualReview: false,
		};

		if (finalPaise <= 0 || paymentMode === "waived") {
			if (paymentMode === "waived" && finalPaise > 0) {
				paymentData.waiver = {
					originalAmount: finalPaise / 100,
					waivedAt: now,
					waivedBy: actor.id,
					note,
				};
				finalPaise = 0;
				discountPaiseValue = basePaise;
			}
			paymentStatus = "not_required";
			registrationStatus = "confirmed";
			paymentData.providerStatus = paymentMode === "waived" ? "waived" : "not_required";
		} else if (paymentMode === "paid") {
			paymentStatus = "paid";
			registrationStatus = "confirmed";
			paymentData.providerStatus = "manual_paid";
			paymentData.paidAt = now;
			paymentData.manualConfirmation = {
				confirmedAt: now,
				confirmedBy: actor.id,
				source: "admin_manual_registration",
				reference: str(input.paymentReference).trim(),
				note,
			};
		}

		const id = crypto.randomUUID();
		await insertRegistrationRow({
			id,
			userId: userId || null,
			eventId,
			userName: name,
			userEmail: email,
			userPhone: phone,
			formResponses: responses,
			programmeCode: str(responses.programmeCode) || null,
			semester: str(responses.semester) || null,
			ieeeMember: Boolean(membershipId),
			ieeeMembershipId: membershipId || null,
			discountSource,
			couponCode: appliedCoupon || null,
			baseFeePaise: basePaise,
			discountPaise: discountPaiseValue,
			finalFeePaise: finalPaise,
			paymentStatus,
			registrationStatus,
			registrationDate: now,
			ticketId: registrationStatus === "confirmed" ? generateTicketId() : null,
			paymentTicketId: registrationStatus === "pending" ? generatePaymentTicketId() : null,
			paymentData: JSON.stringify(paymentData),
			registrationSource: "admin",
			internalNotes: note,
			createdBy: actor.id,
			nowIso: now,
		});

		if (offered) {
			await finalizeAcceptedOffer(offered.id, id, now);
		}
		if (appliedCoupon) {
			await recomputeCouponUsedCount(appliedCoupon, eventId);
		}
		await reconcileEventWaitlist(eventId, now);
		await recomputeEventCounters(eventId);

		if (paymentStatus === "paid") {
			await query(
				`INSERT INTO payments
				   (id, registration_id, event_id, provider, receipt, status, base_fee_paise,
				    discount_paise, final_fee_paise, collected_paise, refunded_paise, currency,
				    payment_method, confirmation_source, captured_at, last_synced_at, manual_review,
				    created_at, updated_at)
				 VALUES (?,?,?,'manual',?,'captured',?,?,?,?,0,'INR',?,'admin',?,?,0,?,?)`,
				[
					crypto.randomUUID(), id, eventId,
					`manual_${id}_${Date.now()}`.slice(0, 120),
					basePaise, discountPaiseValue, finalPaise, finalPaise,
					paymentMethod || "other", now, now, now, now,
				],
			);
		}

		const saved = await query<RegistrationRow>(`SELECT r.*, ${registrationSettlementColumns} FROM registrations r WHERE id = ?`, [id]);
		const snapshot = registrationSnapshot(saved.rows[0]);

		await audit({
			eventId,
			registrationId: id,
			actorId: actor.id,
			action: "registration.manual-create",
			note,
			before: null,
			after: snapshot,
			entityType: "registration",
			entityId: id,
			outcome: "success",
		});

		return id;
	});

	const saved = await query<RegistrationRow>(`SELECT r.*, ${registrationSettlementColumns} FROM registrations r WHERE id = ?`, [registrationId]);
	const row = saved.rows[0];
	if (row && str(row.registration_status) === "confirmed") {
		try {
			await enqueueForRegistration(registrationId);
		} catch (error) {
			logError("admin-ops-manual-registration-notify", error);
		}
	}

	return { registration: registrationSnapshot(row) };
}

