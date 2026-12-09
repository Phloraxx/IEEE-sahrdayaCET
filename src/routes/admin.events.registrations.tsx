/**
 * `/admin/events/registrations` — the cross-event registration queue.
 *
 * A loader answers the filtered page; every row command (confirm, check in,
 * cancel) is one intent on this route's action. The row decides which buttons to
 * show from the workspace the loader already resolved, and the server re-checks
 * the same capability inside the command's transaction.
 */
import { Link, useFetcher, useLoaderData, useSearchParams } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { useState } from "react";
import { AlertTriangle, ClipboardList, Eye, WalletCards } from "lucide-react";

import { PanelHeader } from "@/components/admin/panel-header";
import { SearchField } from "@/components/admin/search-field";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDateTime } from "@/lib/dates";
import { adminMeta } from "@/lib/admin-meta";
import { hasScopedWorkspaceCapability, type WorkspaceMe } from "@/lib/workspace-permissions";
import { AppError } from "@/server/http/errors";
import { requireWorkspace, withAppErrors } from "@/server/admin/guard";
import { listRegistrations } from "@/server/admin/service";
import { runRegistrationCommand } from "@/server/admin/operations";
import { listEventRows } from "@/server/admin/events";

const money = (value: number) => `₹${Math.max(0, value || 0).toLocaleString("en-IN")}`;

export const loader = ({ request }: LoaderFunctionArgs) => withAppErrors(async () => {
  const { actor, workspace } = await requireWorkspace(request, "registrations.view");
  const url = new URL(request.url);
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
  const financeAuthorized = workspace.branchCapabilities.includes("finance.view") || workspace.branchCapabilities.includes("finance.manage");

  const [registrations, events] = await Promise.all([
    listRegistrations(actor, {
      page,
      perPage: 40,
      eventId: url.searchParams.get("event") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      paymentStatus: financeAuthorized ? (url.searchParams.get("payment") ?? undefined) : undefined,
      source: url.searchParams.get("source") ?? undefined,
      q: url.searchParams.get("q")?.trim() || undefined,
      attention: url.searchParams.get("attention") === "1" ? true : undefined,
    }),
    listEventRows(actor, { perPage: 100 }),
  ]);

  return {
    registrations,
    events: events.events,
    workspace,
    financeAuthorized,
    filters: {
      q: url.searchParams.get("q") ?? "",
      event: url.searchParams.get("event") ?? "",
      status: url.searchParams.get("status") ?? "",
      payment: url.searchParams.get("payment") ?? "",
      source: url.searchParams.get("source") ?? "",
      attention: url.searchParams.get("attention") === "1",
      page,
    },
  };
});

export async function action({ request }: ActionFunctionArgs) {
  const { actor } = await requireWorkspace(request, "registrations.view");
  const form = await request.formData();
  const action = String(form.get("command") ?? "");
  const registrationId = String(form.get("registrationId") ?? "");
  try {
    await runRegistrationCommand(actor, registrationId, { action });
    return { ok: true, message: "Registration updated" };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message };
    throw error;
  }
}

export default function AdminRegistrations() {
  const { registrations, events, workspace, financeAuthorized, filters } = useLoaderData<typeof loader>();
  const [, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(filters.q);

  const update = (next: Partial<{ q: string; event: string; status: string; payment: string; source: string; attention: boolean; page: number }>) => {
    const merged = { ...filters, ...next };
    const params = new URLSearchParams();
    if (merged.q) params.set("q", merged.q);
    if (merged.event && merged.event !== "all") params.set("event", merged.event);
    if (merged.status && merged.status !== "all") params.set("status", merged.status);
    if (merged.payment && merged.payment !== "all") params.set("payment", merged.payment);
    if (merged.source && merged.source !== "all") params.set("source", merged.source);
    if (merged.attention) params.set("attention", "1");
    if (merged.page > 1) params.set("page", String(merged.page));
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="space-y-6">
      <PanelHeader
        eyebrow="Registration operations"
        title="Registrations"
        description={`${registrations.total} record${registrations.total === 1 ? "" : "s"} match the current filters.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild><Link to="/admin/events">Catalogue</Link></Button>
            {financeAuthorized && <Button variant="outline" size="sm" className="gap-2" asChild><Link to="/admin/finance"><WalletCards className="h-4 w-4" />Finance</Link></Button>}
            <Button variant="outline" size="sm" asChild><a href="/admin/events/registrations.csv" download>Export CSV</a></Button>
          </div>
        }
      />

      <div className={`grid gap-3 rounded-2xl border border-border bg-card p-4 ${financeAuthorized ? "lg:grid-cols-[minmax(260px,1fr)_220px_170px_170px_160px_auto]" : "lg:grid-cols-[minmax(260px,1fr)_220px_170px_160px]"}`}>
        <SearchField label="Search registrations" value={query} onChange={(value) => { setQuery(value); update({ q: value, page: 1 }); }} placeholder="Name, email, phone or ticket" />
        <Select value={filters.event || "all"} onValueChange={(value) => update({ event: value, page: 1 })}>
          <SelectTrigger aria-label="Filter by event"><SelectValue placeholder="All events" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All events</SelectItem>
            {events.map((event) => <SelectItem key={event.id} value={event.id}>{event.title}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filters.status || "all"} onValueChange={(value) => update({ status: value, page: 1 })}>
          <SelectTrigger aria-label="Filter by registration state"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All registration states</SelectItem>
            <SelectItem value="confirmed">Confirmed</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="cancelled">Cancelled</SelectItem>
          </SelectContent>
        </Select>
        {financeAuthorized && (
          <Select value={filters.payment || "all"} onValueChange={(value) => update({ payment: value, page: 1 })}>
            <SelectTrigger aria-label="Filter by payment state"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All payment states</SelectItem>
              <SelectItem value="paid">Paid</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
              <SelectItem value="not_required">Not required</SelectItem>
            </SelectContent>
          </Select>
        )}
        <Select value={filters.source || "all"} onValueChange={(value) => update({ source: value, page: 1 })}>
          <SelectTrigger aria-label="Filter by source"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All sources</SelectItem>
            <SelectItem value="self_service">Self-service</SelectItem>
            <SelectItem value="admin">Manual/admin</SelectItem>
          </SelectContent>
        </Select>
        {financeAuthorized && (
          <Button type="button" variant={filters.attention ? "default" : "outline"} className="gap-2" onClick={() => update({ attention: !filters.attention, page: 1 })}>
            <AlertTriangle className="h-4 w-4" /> Attention
          </Button>
        )}
      </div>

      {registrations.registrations.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card/50 px-6 py-16 text-center">
          <ClipboardList className="h-8 w-8 text-muted-foreground/40" />
          <p className="text-sm font-medium">No registrations match these filters</p>
          <p className="text-xs text-muted-foreground">Try clearing one or more filters.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {registrations.registrations.map((row) => <QueueRow key={row.id} row={row} workspace={workspace} />)}
        </div>
      )}

      {registrations.total > registrations.perPage && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">Page {registrations.page} of {Math.ceil(registrations.total / registrations.perPage)}</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={registrations.page <= 1} onClick={() => update({ page: registrations.page - 1 })}>Previous</Button>
            <Button variant="outline" size="sm" disabled={!registrations.hasMore} onClick={() => update({ page: registrations.page + 1 })}>Next</Button>
          </div>
        </div>
      )}
    </div>
  );
}

type Row = Awaited<ReturnType<typeof listRegistrations>>["registrations"][number];

function QueueRow({ row, workspace }: { row: Row; workspace: WorkspaceMe }) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const busy = fetcher.state !== "idle";
  const [confirming, setConfirming] = useState<string | null>(null);

  const context = { eventId: String(row.eventId || row.event || ""), societyId: String(row.eventSocietyId || "") };
  const canViewFinance = hasScopedWorkspaceCapability(workspace, "finance.view", context) || hasScopedWorkspaceCapability(workspace, "finance.manage", context);
  const canFinance = hasScopedWorkspaceCapability(workspace, "finance.manage", context);
  const hasFinanceFields = canViewFinance && (row.paymentStatus !== undefined || row.amount !== undefined || row.provider !== undefined || row.discountAmount !== undefined || row.manualReview !== undefined);
  const paidCancelled = hasFinanceFields && row.registrationStatus === "cancelled" && row.paymentStatus === "paid";
  const needsAttention = hasFinanceFields && (row.manualReview === true || paidCancelled || (row.registrationStatus === "pending" && row.paymentStatus === "pending"));
  const canCheckIn = hasScopedWorkspaceCapability(workspace, "checkin.manage", context);
  const canManage = hasScopedWorkspaceCapability(workspace, "registrations.manage", context);

  const command = (name: string, label: string, message: string) => {
    if (confirming !== name) {
      return <Button type="button" variant="outline" size="sm" className="h-8 text-xs" disabled={busy} onClick={() => setConfirming(name)}>{label}</Button>;
    }
    return (
      <fetcher.Form method="post" className="flex items-center gap-1">
        <input type="hidden" name="command" value={name} />
        <input type="hidden" name="registrationId" value={row.id} />
        <span className="text-[11px] text-muted-foreground">{message}</span>
        <Button type="submit" size="sm" className="h-8 text-xs" disabled={busy}>{busy ? "Working…" : "Confirm"}</Button>
        <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" onClick={() => setConfirming(null)}>Cancel</Button>
      </fetcher.Form>
    );
  };

  return (
    <div className={`rounded-xl border p-4 transition-colors ${needsAttention ? "border-amber-500/30 bg-amber-500/5" : "border-border bg-card hover:bg-muted/20"}`}>
      <div className={`grid gap-4 lg:items-center ${hasFinanceFields ? "lg:grid-cols-[1.3fr_1.15fr_150px_130px_190px]" : "lg:grid-cols-[1.3fr_1.15fr_150px_190px]"}`}>
        <div className="min-w-0">
          <Link to={`/admin/events/${row.eventId}?tab=attendees&registration=${row.id}`} className="truncate text-sm font-semibold hover:underline">{row.userName || "Unnamed attendee"}</Link>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{row.userEmail || "No email"}</p>
          {(row.programmeCode || row.programme || row.semester) && <p className="mt-1 truncate text-[11px] text-muted-foreground">{[row.programmeCode || row.programme, row.semester].filter(Boolean).join(" · ")}</p>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {row.registrationSource === "admin" && <span className="rounded-full bg-primary/10 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-primary">Manual entry</span>}
            {hasFinanceFields && row.provider !== undefined && <span className="rounded-full border border-border bg-muted/40 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{row.provider || "legacy"}</span>}
          </div>
        </div>
        <div className="min-w-0">
          <Link to={`/admin/events/${row.eventId}`} className="line-clamp-1 text-sm font-medium hover:underline">{row.eventTitle || "Unknown event"}</Link>
          <p className="mt-1 text-xs text-muted-foreground">{formatDateTime(row.createdAt || row.registrationDate)}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge status={row.registrationStatus} kind="registration" />
          {hasFinanceFields && row.paymentStatus !== undefined && <StatusBadge status={row.paymentStatus} kind="payment" />}
        </div>
        {hasFinanceFields && (
          <div>
            <p className="font-mono text-sm font-semibold tabular-nums">{(row.amount ?? 0) > 0 ? money(row.amount ?? 0) : "Free"}</p>
            {row.discountSource && row.discountSource !== "none" && <p className="mt-0.5 text-[10px] text-muted-foreground">{row.discountSource === "ieee_member" ? "IEEE member discount" : `Coupon ${row.couponCode || "discount"}`}</p>}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-start gap-1 lg:justify-end">
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs" asChild>
            <Link to={`/admin/events/${row.eventId}?tab=attendees&registration=${row.id}`}><Eye className="h-3.5 w-3.5" />View</Link>
          </Button>
          {canFinance && hasFinanceFields && row.registrationStatus === "pending" && row.paymentStatus === "pending" && (row.amount ?? 0) > 0 && (
            <span className="text-success">{command("confirm-payment", "Confirm payment", `Confirm ${money(row.amount ?? 0)}?`)}</span>
          )}
          {canCheckIn && !row.checkedIn && row.registrationStatus === "confirmed" && command("check-in", "Check in", "Check in this attendee?")}
          {canManage && row.registrationStatus !== "cancelled" && row.paymentStatus !== "paid" && row.paymentStatus !== "refunded" && !row.checkedIn && command("cancel", "Cancel", "Cancel this registration?")}
          {needsAttention && <Button variant="outline" size="sm" className="h-8 text-xs" asChild><Link to={`/admin/events/${row.eventId}?tab=payments`}>Resolve</Link></Button>}
        </div>
      </div>
      {fetcher.data?.error && <p role="alert" className="mt-3 border-t border-border/70 pt-3 text-xs text-destructive">{fetcher.data.error}</p>}
      {hasFinanceFields && (row.reviewReason || paidCancelled) && !fetcher.data?.error && (
        <p className="mt-3 border-t border-border/70 pt-3 text-xs text-amber-700 dark:text-amber-300">
          {row.reviewReason || "Payment is marked paid while this registration is cancelled."}
        </p>
      )}
    </div>
  );
}

export const meta = () => adminMeta("Registrations");
