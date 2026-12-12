import { requireWorkspace } from "@/server/admin/guard";
import { listEventRows } from "@/server/admin/events";
import { listRegistrations, listAdminUsers, listPayments } from "@/server/admin/service";
import type { LoaderFunctionArgs } from "react-router";

export async function loader({ request }: LoaderFunctionArgs) {
  const { actor, workspace: w } = await requireWorkspace(request);
  const q = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100) || "";
  const results: { label: string; detail: string; to: string }[] = [];
  if (q.length >= 2) {
    const [events, registrations, users, payments] = await Promise.all([
      w.capabilities.includes("events.view") ? listEventRows(actor, { search: q, perPage: 6 }) : null,
      w.capabilities.includes("registrations.view") ? listRegistrations(actor, { q, perPage: 6 }) : null,
      actor.role === "admin" ? listAdminUsers(actor, { q, perPage: 5 }) : null,
      w.branchCapabilities.includes("finance.view") && !w.branchCapabilities.includes("registrations.view")
        ? listPayments(actor, { search: q, perPage: 5 })
        : null,
    ]);
    for (const row of events?.events ?? [])
      results.push({ label: row.title, detail: row.societyName || "Event", to: `/admin/events/${row.id}` });
    for (const row of registrations?.registrations ?? [])
      results.push({
        label: row.userName || row.id,
        detail: `Registration · ${row.eventTitle}`,
        to: `/admin/registrations/${row.id}`,
      });
    for (const row of payments?.payments ?? [])
      if (row.registrationId)
        results.push({
          label: row.attendeeName || row.registrationId,
          detail: `Payment · ${row.eventTitle}`,
          to: `/admin/registrations/${row.registrationId}`,
        });
    for (const row of users?.users ?? [])
      results.push({
        label: row.name || row.email,
        detail: "Account",
        to: `/admin/people?q=${encodeURIComponent(row.email)}`,
      });
  }
  return { q, results };
}
