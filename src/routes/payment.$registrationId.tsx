/**
 * `/payment/:registrationId` — the payment page, server-read first.
 *
 * The loader resolves the current session so a confirmed payment renders
 * without a spinner, and fetches the WhatsApp join link a confirmed attendee
 * needs. Session creation/resume, status polling and provider reconciliation
 * stay dedicated endpoints: they are provider operations with their own retry
 * semantics, not page data.
 */
import { useLoaderData, useParams } from "react-router";
import type { LoaderFunctionArgs } from "react-router";

import PaymentPage from "@/features/payment/PaymentPage";
import { getSessionUser } from "@/server/auth/session.server";
import { getPaymentStatus } from "@/server/payments/initiate";
import { getJoinDetails } from "@/server/registration/attendee-surfaces";
import type { RegistrationPaymentSession } from "@/lib/data/payment.client";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const registrationId = params.id ?? "";
  const context = await getSessionUser(request);
  if (!context) return { session: null, whatsappUrl: "" };

  const result = await getPaymentStatus(registrationId, context.user.id);
  if (!result.ok) return { session: null, whatsappUrl: "" };

  const session = result as unknown as RegistrationPaymentSession;
  let whatsappUrl = "";
  if (session.registrationStatus === "confirmed" && session.event?.id) {
    try {
      const details = await getJoinDetails({ id: context.user.id, role: context.user.role }, session.event.id);
      whatsappUrl = details.whatsappGroupUrl || "";
    } catch {
      whatsappUrl = "";
    }
  }

  return { session, whatsappUrl };
}

export const meta = () => [
  { title: "Payment | IEEE Sahrdaya" },
  { name: "robots", content: "noindex, nofollow" },
];

export function headers({ parentHeaders }: { parentHeaders: Headers }) {
  const responseHeaders = new Headers(parentHeaders);
  responseHeaders.set("X-Robots-Tag", "noindex, nofollow");
  return responseHeaders;
}

export default function RoutePayment() {
  const { registrationId = "" } = useParams();
  const { session, whatsappUrl } = useLoaderData<typeof loader>();
  return <PaymentPage registrationId={registrationId} initialSession={session} whatsappUrl={whatsappUrl} />;
}
