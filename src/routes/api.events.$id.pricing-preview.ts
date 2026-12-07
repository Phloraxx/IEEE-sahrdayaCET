/**
 * `POST /api/events/:id/pricing-preview` — read-only price computation.
 *
 * No charge and no provider call. Phase 3 reuses the same `calculate()` with the
 * provider validation switched on.
 */

import type { ActionFunctionArgs } from "react-router";
import { query } from "@/lib/db.server";
import { requireApiUser } from "@/server/auth/session.server";
import { json, methodNotAllowed, readJsonBody, toErrorResponse } from "@/server/http/api";
import { RATE_LIMITS, allow } from "@/server/http/rate-limit";
import { couponLookup } from "@/server/registration/coupons";
import { verifiedMembership } from "@/server/registration/membership";
import { calculate, normalizedCouponCode } from "@/server/registration/pricing";
import { registrationMode, registrationWindowOpen, type EventRow } from "@/server/registration/waitlist";

export async function action({ request, params }: ActionFunctionArgs) {
	if (request.method !== "POST") return methodNotAllowed();
	try {
		const { user } = await requireApiUser(request);
		const eventId = String(params.id ?? "");
		const parsed = await readJsonBody(request, { allowEmpty: true });
		if (!parsed.ok) return json({ code: parsed.code, error: parsed.error }, parsed.status);
		const body = parsed.body as {
			isIeeeMember?: boolean;
			ieeeMembershipId?: string;
			couponCode?: string;
		};

		const found = await query<EventRow>("SELECT * FROM events WHERE id = ?", [eventId]);
		const event = found.rows[0];
		if (!event) return json({ code: "EVENT_NOT_FOUND", error: "Event not found" }, 404);
		if (event.is_deleted === 1 || event.status !== "published") {
			return json({ code: "EVENT_UNAVAILABLE", error: "Event is not available for registration" }, 400);
		}
		if (registrationMode(event) !== "internal" || !registrationWindowOpen(event, Date.now())) {
			return json({ code: "REGISTRATION_CLOSED", error: "Registration is closed for this event" }, 400);
		}

	const requestedCoupon = normalizedCouponCode(body.couponCode);
	if (requestedCoupon) {
		if (!allow(`coupon:${user.id}:${event.id}`, RATE_LIMITS.coupon)) {
			console.warn(`[pricing-preview] coupon rate limit exceeded user=${user.id} event=${event.id}`);
			return json(
				{ code: "TOO_MANY_REQUESTS", error: "Too many coupon attempts. Please wait a few minutes." },
				429,
			);
		}
	}

	const membershipId = await verifiedMembership(user.id);
	const result = await calculate(
		{
			id: event.id,
			base_fee_paise: event.base_fee_paise,
			price: event.price,
			ieee_member_discount_percent: event.ieee_member_discount_percent,
		},
		{
			isIeeeMember: Boolean(membershipId),
			ieeeMembershipId: membershipId,
			couponCode: body.couponCode,
		},
		couponLookup,
	);

	if (!result.ok) {
		// Do not act as an oracle distinguishing invalid vs exhausted coupons on preview.
		if (result.code === "INVALID_COUPON" || result.code === "COUPON_EXHAUSTED") {
			console.warn(`[pricing-preview] coupon rejected user=${user.id} event=${event.id} reason=${result.code}`);
			return json({ code: "COUPON_NOT_APPLICABLE", error: "This coupon code could not be applied" }, 400);
		}
		return json({ code: result.code, error: result.error }, result.status);
	}

	return json(
		{
			baseFeePaise: result.baseFeePaise,
			ieeeDiscountPercent: result.ieeeDiscountPercent,
			ieeeDiscountPaise: result.ieeeDiscountPaise,
			couponDiscountPercent: result.couponDiscountPercent,
			couponDiscountPaise: result.couponDiscountPaise,
			appliedDiscountPaise: result.appliedDiscountPaise,
			finalFeePaise: result.finalFeePaise,
			baseAmount: result.baseFeePaise / 100,
			discountAmount: result.appliedDiscountPaise / 100,
			amount: result.finalFeePaise / 100,
			discountSource: result.discountSource,
			requestedCouponCode: result.requestedCouponCode,
			appliedCouponCode: result.appliedCouponCode,
			label: result.label,
		},
		200,
	);
	} catch (error) {
		return toErrorResponse(error);
	}
}

export async function loader() {
	return methodNotAllowed();
}
