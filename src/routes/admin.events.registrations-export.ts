/**
 * `GET /admin/events/registrations.csv` — the registration ledger as a file.
 *
 * Reads exactly the rows and the finance projection the queue shows, so the
 * export cannot contain a column its reader was not allowed to see.
 */
import type { LoaderFunctionArgs } from "react-router";
import { requireWorkspace } from "@/server/admin/guard";
import { listRegistrations } from "@/server/admin/service";

import { csvDocument } from "@/lib/csv";

export async function loader({ request }: LoaderFunctionArgs) {
  const { actor } = await requireWorkspace(request, "registrations.view");
  const url = new URL(request.url);
  const page = await listRegistrations(actor, {
    page: 1,
    perPage: 100,
    eventId: url.searchParams.get("event") ?? undefined,
    status: url.searchParams.get("status") ?? undefined,
    q: url.searchParams.get("q")?.trim() || undefined,
  });

  const finance = page.finance;
  const header = [
    "Event",
    "Attendee",
    "Email",
    "Phone",
    "Registration state",
    "Checked in",
    "Ticket",
    "Registered at",
    "Source",
    ...(finance ? ["Payment state", "Amount (INR)", "Provider", "Refunded (INR)"] : []),
  ];

  const rows: Array<Array<string | number | boolean | null | undefined>> = [];
  for (const row of page.registrations) {
    rows.push(
      [
        row.eventTitle,
        row.userName,
        row.userEmail,
        row.userPhone,
        row.registrationStatus,
        row.checkedIn ? "yes" : "no",
        row.ticketId,
        row.createdAt || row.registrationDate,
        row.registrationSource,
        ...(finance ? [row.paymentStatus ?? "", row.amount ?? 0, row.provider ?? "", row.refundedAmount ?? 0] : []),
      ],
    );
  }

  return new Response(csvDocument(header, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="ieee-registrations-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
