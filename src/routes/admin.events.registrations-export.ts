/**
 * `GET /admin/events/registrations.csv` — the registration ledger as a file.
 *
 * Reads exactly the rows and the finance projection the queue shows, so the
 * export cannot contain a column its reader was not allowed to see.
 */
import type { LoaderFunctionArgs } from "react-router";
import { requireWorkspace, withAppErrors } from "@/server/admin/guard";
import { listRegistrations } from "@/server/admin/service";

import { csvDocument } from "@/lib/csv";

export const loader = ({ request }: LoaderFunctionArgs) =>
  withAppErrors(async () => {
    const { actor } = await requireWorkspace(request, "registrations.view");
    const url = new URL(request.url);
    const filters = {
      memberId:actor.role==="admin"?url.searchParams.get("member")||undefined:undefined,
      paymentStatus: url.searchParams.get("payment") || undefined,
      attention: url.searchParams.get("attention") === "1",
      deliveryFailed: url.searchParams.get("delivery") === "failed",
      source: url.searchParams.get("source") || undefined,
      perPage: 100,
      eventId: url.searchParams.get("event") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      q: url.searchParams.get("q")?.trim() || undefined,
    };
    let page = await listRegistrations(actor, filters);
    let finance = page.finance;
    const registrations = [...page.registrations];
    while (page.hasMore) {
      page = await listRegistrations(actor, { ...filters, page: page.page + 1 });
      finance = finance && page.finance;
      registrations.push(...page.registrations);
    }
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
    for (const row of registrations) {
      rows.push([
        row.eventTitle,
        row.userName,
        row.userEmail,
        row.userPhone,
        row.registrationStatus,
        row.checkedIn ? "yes" : "no",
        row.ticketId,
        row.createdAt || row.registrationDate,
        row.registrationSource,
        ...(finance
          ? [row.paymentStatus ?? "", row.amount ?? 0, row.provider ?? "", row.refundedAmount ?? 0]
          : []),
      ]);
    }

    return new Response(csvDocument(header, rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="ieee-registrations-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
