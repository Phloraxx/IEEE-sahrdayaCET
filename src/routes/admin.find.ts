import { requireWorkspace } from "@/server/admin/guard";
import { listEventRows } from "@/server/admin/events";
import { listSocieties } from "@/server/admin/directory";
import { listRegistrations, listAdminUsers, listPayments } from "@/server/admin/service";
import { searchUsers } from "@/server/workspace/service";
import { hasScopedWorkspaceCapability } from "@/lib/workspace-permissions";
import type { LoaderFunctionArgs } from "react-router";

export async function loader({ request }: LoaderFunctionArgs) {
  const { actor, workspace: w } = await requireWorkspace(request);
  const q = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100) || "";
  const results: { label: string; detail: string; to: string }[] = [];
  if (q.length >= 2) {
    // Every source is scoped by the caller's live assignments on this request:
    // nothing is cached client-side, so a role downgrade takes effect on the
    // next search rather than leaving stale cross-scope results behind.
    const branchPeople =
      actor.role !== "admin" && w.branchCapabilities.includes("assignments.manage");
    const [events, registrations, users, payments, societies, branchUsers] = await Promise.all([
      w.capabilities.includes("events.view") ? listEventRows(actor, { search: q, perPage: 6 }) : null,
      w.capabilities.includes("registrations.view") ? listRegistrations(actor, { q, perPage: 6 }) : null,
      actor.role === "admin" ? listAdminUsers(actor, { q, perPage: 5 }) : null,
      w.branchCapabilities.includes("finance.view") && !w.branchCapabilities.includes("registrations.view")
        ? listPayments(actor, { search: q, perPage: 5 })
        : null,
      w.capabilities.includes("societies.view") ? listSocieties() : null,
      // Branch assignment managers may search people for assignment work via
      // searchUsers, which re-checks mayManageAssignments for the branch
      // scope. The legacy-admin directory (listAdminUsers) stays admin-only.
      branchPeople
        ? searchUsers(actor, q, "branch", "").catch(() => null)
        : null,
    ]);
    for (const row of societies ?? []) {
      if (!hasScopedWorkspaceCapability(w, "societies.view", { societyId: row.id })) continue;
      if (!`${row.name} ${row.slug}`.toLowerCase().includes(q.toLowerCase())) continue;
      results.push({
        label: row.name,
        detail: row.isHidden ? "Society · hidden" : "Society",
        to: `/admin/societies?society=${row.id}`,
      });
      if (results.length >= 12) break;
    }
    for (const row of events?.events ?? [])
      results.push({ label: row.title, detail: row.societyName || "Event", to: `/admin/events/${row.id}` });
    for (const row of registrations?.registrations ?? [])
      results.push({
        label: row.userName || row.id,
        detail: `Registration · ${row.eventTitle}`,
        to: `/admin/events/registrations?detail=${row.id}`,
      });
    for (const row of payments?.payments ?? [])
      if (row.registrationId)
        results.push({
          label: row.attendeeName || row.registrationId,
          detail: `Payment · ${row.eventTitle}`,
          to: `/admin/finance?detail=${row.registrationId}`,
        });
    for (const row of users?.users ?? [])
      results.push({
        label: row.name || row.email,
        detail: "Account",
        to: `/admin/people?q=${encodeURIComponent(row.email)}`,
      });
    for (const row of branchUsers?.users ?? [])
      results.push({
        label: row.name || row.email,
        detail: "Person · for assignments",
        to: `/admin/people?tab=access&q=${encodeURIComponent(row.email)}`,
      });
  }
  return { q, results };
}
