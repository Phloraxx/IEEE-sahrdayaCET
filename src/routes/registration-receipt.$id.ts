/**
 * `GET /registrations/:id/receipt.pdf` — the payment receipt for one registration.
 *
 * The attendee pages used to fetch `/api/registrations/:id/receipt`, a route that
 * never existed in this codebase, so every receipt button answered 404. The
 * receipt is a file, so it is a link; the bytes come from the same `receiptPdf`
 * the receipt email attaches.
 *
 * Owner-only, and a miss answers 404 rather than 403: a registration id is not
 * a capability, and confirming someone else's id exists would leak it.
 */
import type { LoaderFunctionArgs } from "react-router";
import { query } from "@/lib/db.server";
import { getSessionUser } from "@/server/auth/session.server";
import { receiptPdf } from "@/server/mail/templates/receipt";
import type { TicketEvent, TicketRegistration } from "@/server/mail/templates/ticket";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const context = await getSessionUser(request);
  if (!context) throw new Response("Receipt not found", { status: 404 });

  const registrationId = params.id ?? "";
  const found = await query<TicketRegistration & { user_id: string; event_id: string }>(
    "SELECT * FROM registrations WHERE id = ?",
    [registrationId],
  );
  const registration = found.rows[0];
  if (!registration || !["paid", "refunded"].includes(registration.payment_status ?? "")) throw new Response("Receipt not found", { status: 404 });
  if (registration.user_id !== context.user.id && context.user.role !== "admin") {
    throw new Response("Receipt not found", { status: 404 });
  }

  const eventFound = await query<TicketEvent>("SELECT * FROM events WHERE id = ?", [registration.event_id]);
  const pdf = await receiptPdf(registration, eventFound.rows[0] ?? null);

  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="receipt-${registrationId}.pdf"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
