import { infiniaPilot } from "@/server/payments/paygate";
import { infiniaLab } from "@/server/payments/infinia-lab.server";
import { getEdition, tracks } from "@/server/festival/edition.server";
import { query } from "@/lib/db.server";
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
import {
  transactionalHeaders,
  transactionalMeta,
} from "@/lib/transactional-meta";
import { getSessionUser } from "@/server/auth/session.server";
import { getPaymentStatus } from "@/server/payments/initiate";
import { getJoinDetails } from "@/server/registration/attendee-surfaces";
import type { RegistrationPaymentSession } from "@/lib/data/payment.client";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const registrationId = params.registrationId ?? params.id ?? "";
  const context = await getSessionUser(request);
  if (!context) return { session: null, whatsappUrl: "", journey: null };

  const result = await getPaymentStatus(registrationId, context.user.id);
  if (!result.ok) return { session: null, whatsappUrl: "", journey: null };

  const session = result as unknown as RegistrationPaymentSession;
  let whatsappUrl = "";
  if (session.registrationStatus === "confirmed" && session.event?.id) {
    try {
      const details = await getJoinDetails(
        { id: context.user.id, role: context.user.role },
        session.event.id,
      );
      whatsappUrl = details.whatsappGroupUrl || "";
    } catch {
      whatsappUrl = "";
    }
  }

  const edition = session.event?.id ? await getEdition(session.event.id) : null;
  let journey = null;
  if (edition) {
    const assigned = (
      await query<{ session_id: string }>(
        "SELECT session_id FROM festival_assignments WHERE registration_id=?",
        [registrationId],
      )
    ).rows[0];
    const lineup = await tracks(edition.id);
    const index = lineup.findIndex(
      (t) => t.session_id === assigned?.session_id,
    );
    journey = {
      pilot: infiniaPilot(edition.event_id),
      simulate: infiniaLab(edition.event_id),
      planet: Math.max(0, index),
      title: lineup[index]?.title || "INFINIA 3.0",
    };
  }
  return { session, whatsappUrl, journey };
}

export const meta = () => transactionalMeta("Payment | IEEE Sahrdaya");
export const headers = transactionalHeaders;

export default function RoutePayment() {
  const { registrationId = "" } = useParams();
  const { session, whatsappUrl, journey } = useLoaderData<typeof loader>();
  return (
    <PaymentPage
      journey={journey}
      registrationId={registrationId}
      initialSession={session}
      whatsappUrl={whatsappUrl}
    />
  );
}
