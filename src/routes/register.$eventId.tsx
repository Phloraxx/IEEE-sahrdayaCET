import { registrationAction } from "@/lib/registration-state";
import {getEdition} from '@/server/festival/edition.server';
import {offer,publicOffer} from '@/server/festival/booking.server';
/**
 * `/register/:eventId` — the attendee registration form, server-first.
 *
 * The loader resolves the event and, for a signed-in attendee, everything the
 * form used to fetch after hydration: their existing registration, their
 * waitlist place and their remembered profile. Writes are intents on this
 * route: `pricing-preview` (a read with a coupon-attempt budget, so it stays a
 * POST), `register`, `waitlist-join` and `waitlist-leave`.
 */
import { logWarn } from "@/lib/logger";
import { redirect, useLoaderData, useParams } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, ClientActionFunctionArgs, ShouldRevalidateFunctionArgs } from "react-router";

import RegisterPage from "@/features/register/RegisterPage";
import { Toaster } from "@/components/ui/sonner";
import { isMissingRecord, publicDataUnavailable } from "@/server/public/errors.server";
import { fetchEventForRegistration } from "@/server/public/registration.server";
import { getSessionUser } from "@/server/auth/session.server";
import { query } from "@/lib/db.server";
import { allowCouponAttempt, couponLookup, couponNotApplicable, couponRateLimited } from "@/server/registration/coupons";
import { createRegistration, parseRegistrationBody } from "@/server/registration/create";
import { verifiedMembership } from "@/server/registration/membership";
import { calculate } from "@/server/registration/pricing";
import { getMyRegistration, getRegistrationMemory, toMyEventRegistration } from "@/server/registration/status";
import { getWaitlistState, joinWaitlist, leaveWaitlist } from "@/server/registration/attendee-surfaces";
import { registrationMode, registrationWindowOpen, type EventRow } from "@/server/registration/waitlist";
import { AppError } from "@/server/http/errors";
import type { PricingPreview, EventWaitlistResponse, PublicRegistrationEvent } from "@/server/registration/attendee-types";

export const meta = () => [
  { title: "Register | IEEE Sahrdaya Student Branch" },
  { name: "description", content: "Register for a technical programme of IEEE Sahrdaya Student Branch or its authorized IEEE societies." },
  { name: "robots", content: "noindex, nofollow" },
];

export async function loader({ request, params }: LoaderFunctionArgs) {
  if (!params.eventId) throw new Response("Event not found", { status: 404 });
  let event: PublicRegistrationEvent;
  try {
    event = (await fetchEventForRegistration(params.eventId)).event as unknown as PublicRegistrationEvent;
  } catch (error) {
    if (isMissingRecord(error)) throw new Response("Event not found", { status: 404 });
    publicDataUnavailable("register-loader", error);
  }

  const edition=await getEdition(event.id);
  const festival=edition?await publicOffer(edition,Date.now()):null;
  const useWaitlist = event.waitlistEnabled && (event.maxCapacity ?? 0) > 0;
  if (festival) {
    // Never serialize festival inventory into React Router data, even for signed-in accounts.
    delete event.maxCapacity;
    delete event.registeredCount;
    delete event.waitlistReservedCount;
  }
  if (festival && !festival.open) throw redirect("/infinia#workshop");
  const context = await getSessionUser(request);
  if (!context) {
    return { event,festival, user: null, myRegistration: null, waitlist: null, memory: null };
  }

  const user = { id: context.user.id, email: context.user.email, name: context.user.display_name ?? context.user.name ?? "" };
  const [rawRegistration, memory] = await Promise.all([
    getMyRegistration(event.id, user.id),
    getRegistrationMemory(user.id).catch(() => null),
  ]);

  const myRegistration = toMyEventRegistration(rawRegistration);
  if (festival && myRegistration.registrationId && registrationAction(myRegistration, event.registrationOpen) === "payment") {
    throw redirect(`/payment/${encodeURIComponent(myRegistration.registrationId)}`);
  }

  let waitlist: EventWaitlistResponse | null = null;
  if (useWaitlist) {
    waitlist = await getWaitlistState({ id: user.id, role: context.user.role }, event.id).catch(() => null);
  }

  if (festival && waitlist) {
    delete waitlist.capacity;
    delete waitlist.occupied;
  }
  return { event,festival, user, myRegistration, waitlist, memory };
}

// A dropped POST response is ambiguous. Keep the form mounted and ask for
// a fresh, session-scoped loader read before allowing any further submission.
export async function clientAction({ serverAction, request }: ClientActionFunctionArgs) {
  try {
    return await serverAction();
  } catch (error) {
    if (request.signal.aborted || (error instanceof Response && error.status < 500)) throw error;
    return { ok: false, code: "CHECK_BOOKING", error: "Connection lost. Check your registration before trying again." };
  }
}
export function shouldRevalidate({ actionResult, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  // Successful registrations already navigate. Do not refetch the saved-state
  // card while the destination loader is still resolving.
  if (actionResult?.ok && (actionResult.ticketId || (actionResult.registrationId && actionResult.paymentRequired))) return false;
  return actionResult?.code === "CHECK_BOOKING" ? false : defaultShouldRevalidate;
}

export async function action({ request, params }: ActionFunctionArgs) {
  const context = await getSessionUser(request);
  if (!context) return { ok: false, error: "Sign in required", code: "UNAUTHORIZED", status: 401 };
  const actor = { id: context.user.id, role: context.user.role };
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const eventId = String(form.get("eventId") ?? "");
  if(params.eventId&&eventId!==params.eventId)return {ok:false,error:'Event changed. Reload to continue.'};

  try {
    if (intent === "pricing-preview") {
      return await pricingPreview(actor, eventId, String(form.get("couponCode") ?? ""));
    }
    if (intent === "register") {
      let formResponses: Record<string, unknown> = {};
      try {
        formResponses = JSON.parse(String(form.get("formResponses") ?? "{}")) as Record<string, unknown>;
      } catch {
        return { ok: false, error: "formResponses must be an object", code: "INVALID_BODY", status: 400 };
      }
      const parsed = parseRegistrationBody({ formResponses, couponCode: String(form.get("couponCode") ?? "") });
      if (!parsed.ok) return { ok: false, error: parsed.error, code: parsed.code, status: 400 };
      if (!allowCouponAttempt(actor.id, eventId, parsed.couponCode)) {
        return { ok: false, error: couponRateLimited.error, code: couponRateLimited.code, status: 429 };
      }
      const result = await createRegistration({ eventId, userId: actor.id, formResponses: parsed.formResponses, couponCode: parsed.couponCode });
      if (!result.ok) {
        if (result.code === "INVALID_COUPON" || result.code === "COUPON_EXHAUSTED") {
          return { ok: false, error: couponNotApplicable.error, code: couponNotApplicable.code, status: 400 };
        }
        return { ok: false, error: result.error, code: result.code, status: result.status };
      }
      return {
        ok: true,
        registrationId: result.registrationId,
        ticketId: result.ticketId,
        paymentRequired: result.paymentRequired,
        amount: result.amount,
        registrationStatus: result.registrationStatus,
        paymentStatus: result.paymentStatus,
        reused: result.reused,
      };
    }
    if (intent === "waitlist-join") {
      const state = await joinWaitlist(actor, eventId, {
        programmeCode: String(form.get("programmeCode") ?? ""),
        branch: String(form.get("branch") ?? ""),
        semester: String(form.get("semester") ?? ""),
      });
      return { ok: true, state };
    }
    if (intent === "waitlist-leave") {
      await leaveWaitlist(actor, eventId);
      return { ok: true };
    }
    return { ok: false, error: `Unknown command: ${intent}`, code: "UNKNOWN_INTENT", status: 400 };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message, code: error.code, status: error.status };
    throw error;
  }
}

/**
 * Read-only price computation with the coupon-attempt budget applied.
 *
 * The membership discount is decided from the verified membership on the
 * account, never from what the form claims; the preview is not an oracle for
 * invalid versus exhausted coupons.
 */
async function pricingPreview(actor: { id: string }, eventId: string, couponCode: string) {
  const found = await query<EventRow>("SELECT * FROM events WHERE id = ?", [eventId]);
  const event = found.rows[0];
  if (!event) return { ok: false, error: "Event not found", code: "EVENT_NOT_FOUND", status: 404 };
  if (event.is_deleted === 1 || event.status !== "published") {
    return { ok: false, error: "Event is not available for registration", code: "EVENT_UNAVAILABLE", status: 400 };
  }
  const edition = await getEdition(event.id);
  if (registrationMode(event) !== "internal" || !registrationWindowOpen(event, Date.now()) || (edition && !(await offer(edition,Date.now())).open)) {
    return { ok: false, error: "Registration is closed for this event", code: "REGISTRATION_CLOSED", status: 400 };
  }
  const coupon = couponCode.trim().toUpperCase();
  if (!allowCouponAttempt(actor.id, event.id, coupon || undefined)) {
    return { ok: false, error: couponRateLimited.error, code: couponRateLimited.code, status: 429 };
  }

  const membershipId = await verifiedMembership(actor.id);
  const result = await calculate(
    { id: event.id, base_fee_paise: event.base_fee_paise, price: event.price, ieee_member_discount_percent: event.ieee_member_discount_percent },
    { isIeeeMember: Boolean(membershipId), ieeeMembershipId: membershipId, couponCode: coupon || undefined },
    couponLookup,
  );
  if (!result.ok) {
    if (result.code === "INVALID_COUPON" || result.code === "COUPON_EXHAUSTED") {
      logWarn("pricing-preview", `coupon rejected user=${actor.id} event=${event.id} reason=${result.code}`);
      return { ok: false, error: couponNotApplicable.error, code: couponNotApplicable.code, status: 400 };
    }
    return { ok: false, error: result.error, code: result.code, status: result.status };
  }

  const preview: PricingPreview = {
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
  };
  return { ok: true, preview };
}

export default function RouteRegister() {
  const data = useLoaderData<typeof loader>();
  const { eventId = "" } = useParams();
  return (
    <>
      <RegisterPage
        eventId={eventId}
        key={`${eventId}:${data.user?.id}:${data.festival?.revision}`}
        festival={data.festival} owner={data.user?.id}
        initialEvent={data.event}
        initialRegistrationState={data.myRegistration}
        initialWaitlist={data.waitlist}
        registrationMemory={data.memory}
      />
      <Toaster />
    </>
  );
}
