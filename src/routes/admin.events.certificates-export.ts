/**
 * `GET /admin/events/certificates.csv` — the credential registry as a file.
 *
 * Same scoped read as the page, same filters, one row per credential.
 */
import type { LoaderFunctionArgs } from "react-router";
import { requireWorkspace } from "@/server/admin/guard";
import { registry } from "@/server/certificates/registry";

import { csvDocument } from "@/lib/csv";

export async function loader({ request }: LoaderFunctionArgs) {
  const { actor } = await requireWorkspace(request, "certificates.view");
  const url = new URL(request.url);

  const rows: Array<Array<string | number>> = [];
  const header = [
    "Credential ID",
    "Recipient",
    "Email",
    "Event",
    "Type",
    "Status",
    "Delivery",
    "Issued",
    "Verify URL",
  ];

  // The registry caps a page at 100; walk it rather than inventing a second query.
  for (let page = 1; ; page += 1) {
    const result = await registry(actor, {
      eventId: url.searchParams.get("event") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      certificateType: url.searchParams.get("type") ?? undefined,
      delivery: url.searchParams.get("delivery") ?? undefined,
      search: url.searchParams.get("q") ?? undefined,
      page,
      perPage: 100,
    });
    if ("forbidden" in result) throw new Response("Forbidden", { status: 403 });

    for (const row of result.certificates) {
      rows.push([
        row.credentialId,
        row.recipientName,
        row.recipientEmail,
        row.eventTitle,
        row.certificateType,
        row.status,
        row.deliveryStatus,
        row.issuedAt,
        row.verificationUrl,
      ]);
    }
    if (!result.hasMore || result.certificates.length === 0) break;
  }

  return new Response(csvDocument(header, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="ieee-certificate-registry-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
