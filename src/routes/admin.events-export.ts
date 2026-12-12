/**
 * `GET /admin/events/export.csv` — the catalogue as a spreadsheet.
 *
 * A download is one of the few things that genuinely belongs on its own URL: it
 * is a file, not a page, and the browser has to receive it as an attachment. It
 * reads the same scope-resolved rows the catalogue does, so an export can never
 * contain an event the caller could not open.
 */
import type { LoaderFunctionArgs } from "react-router";
import { requireWorkspace } from "@/server/admin/guard";
import { listEventRows } from "@/server/admin/events";

import { csvDocument } from "@/lib/csv";

export async function loader({ request }: LoaderFunctionArgs) {
  const { actor } = await requireWorkspace(request, "events.view");
  const params = new URL(request.url).searchParams;
  const filters = {
    search: params.get("q") || undefined,
    status: params.get("status") || undefined,
    perPage: 100,
  };
  let page = await listEventRows(actor, filters);
  const events = [...page.events];
  while (page.hasMore) {
    page = await listEventRows(actor, { ...filters, page: page.page + 1 });
    events.push(...page.events);
  }

  const header = [
    "Title",
    "Society",
    "Date",
    "End date",
    "Venue",
    "Status",
    "Price (INR)",
    "Registrations",
    "Capacity",
  ];
  const rows = events.map((event) => [
    event.title,
    event.societyName,
    event.date,
    event.endDate,
    event.venue,
    event.status,
    event.price,
    event.registeredCount,
    event.maxCapacity,
  ]);

  return new Response(csvDocument(header, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="ieee-events-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
