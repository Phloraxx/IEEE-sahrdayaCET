import { getEdition } from "@/server/festival/edition.server";
/**
 * `/ticket/:ticketId` — read on the server.
 *
 * The ticket id is a public capability for the public half of the ticket; the
 * owner half (registration details, join links) is only in the document when the
 * caller is signed in as the holder. Redirects that used to happen in an effect
 * after hydration happen here, before anything renders.
 */
import { redirect, useLoaderData } from "react-router";
import type { LoaderFunctionArgs } from "react-router";

import TicketPage from "@/features/ticket/TicketPage";
import { transactionalHeaders, transactionalMeta } from "@/lib/transactional-meta";
import { getSessionUser } from "@/server/auth/session.server";
import { getJoinDetails, lookupTicketForClient, toTicketPageData } from "@/server/registration/attendee-surfaces";
import { AppError } from "@/server/http/errors";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const ticketId = params.ticketId ?? "";
  const context = await getSessionUser(request);
  const actor = context ? { id: context.user.id, role: context.user.role } : null;

  const lookup = await lookupTicketForClient(ticketId, actor).catch((error: unknown) => {
    if (error instanceof AppError && error.status === 400) return null;
    throw error;
  });
  const data = lookup ? toTicketPageData(lookup) : { found: false, isOwner: false, ticket: null, event: null, registration: null };

  if (data.registration?.id && data.ticket?.registrationStatus === "pending" && data.ticket?.paymentStatus === "pending") {
    throw redirect(`/payment/${data.registration.id}`, 302);
  }
  if (
    data.registration?.id &&
    data.ticket?.registrationStatus === "confirmed" &&
    data.ticket.id &&
    data.ticket.id !== ticketId
  ) {
    throw redirect(`/ticket/${data.ticket.id}`, 302);
  }

  let joinDetails: Awaited<ReturnType<typeof getJoinDetails>> | null = null;
  let joinError = false;
  if (actor && data.isOwner && data.event?.id && data.ticket?.registrationStatus === "confirmed") {
    try {
      joinDetails = await getJoinDetails(actor, data.event.id);
    } catch {
      joinError = true;
    }
  }

  return { data, joinDetails, joinError, festival: !!data.event?.id && data.event.id === (await getEdition())?.event_id };
}

export const meta = () => transactionalMeta("Ticket | IEEE Sahrdaya");
export const headers = transactionalHeaders;

export default function RouteTicket() {
  const { data, joinDetails, joinError, festival } = useLoaderData<typeof loader>();
  return <TicketPage key={data.ticket?.id} festival={festival} ticketData={data} joinDetails={joinDetails} joinError={joinError} />;
}
