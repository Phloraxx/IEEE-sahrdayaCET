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
  const page = await listEventRows(actor, { perPage: 100 });

  const header = ["Title", "Society", "Date", "End date", "Venue", "Status", "Price (INR)", "Registrations", "Capacity"];
  const rows = page.events.map((event) => [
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
