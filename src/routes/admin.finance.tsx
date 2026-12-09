/**
 * `/admin/finance` — the branch money desk.
 *
 * The ledger, the summary and the exceptions were three browser queries plus a
 * 20-second poll. They are one loader, and the page is honest about the fact
 * that money is only known from recorded evidence: nothing here moves it.
 */
import { Link, useLoaderData, useSearchParams } from "react-router";
import type { LoaderFunctionArgs } from "react-router";
import { AlertTriangle, Banknote, ChevronLeft, ChevronRight } from "lucide-react";

import { SearchField } from "@/components/admin/search-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/dates";
import { adminMeta } from "@/lib/admin-meta";
import { requireWorkspace, withAppErrors } from "@/server/admin/guard";
import { listPayments, paymentsSummary } from "@/server/admin/service";

/** Amounts cross the service boundary in rupees; the database keeps integer paise. */
const money = (rupees: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 }).format(Math.max(0, rupees || 0));

function providerLabel(provider: string) {
  if (provider === "razorpay") return "Historical provider";
  if (provider === "paygate") return "PayGate";
  if (provider === "manual") return "Manual";
  if (provider === "legacy_paygate") return "Legacy PayGate";
  return provider || "Unknown";
}

export const loader = ({ request }: LoaderFunctionArgs) => withAppErrors(async () => {
  const { actor } = await requireWorkspace(request, "finance.view", { scope: "branch" });
  const url = new URL(request.url);
  const search = url.searchParams.get("q")?.trim() || undefined;
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);

  const [desk, ledger, attention] = await Promise.all([
    paymentsSummary(actor),
    listPayments(actor, { page, perPage: 40, search }),
    listPayments(actor, { page: 1, perPage: 25, attention: true }),
  ]);

  return {
    summary: desk.summary,
    disclaimer: desk.financeDisclaimer,
    ledger,
    attention: attention.payments,
    filters: { search: search ?? "", page },
  };
});

type LedgerRow = Awaited<ReturnType<typeof listPayments>>["payments"][number];

export default function AdminFinance() {
  const { summary, disclaimer, ledger, attention, filters } = useLoaderData<typeof loader>();
  const [, setSearchParams] = useSearchParams();

  const setFilters = (next: { q?: string; page?: number }) => {
    const params = new URLSearchParams();
    const q = next.q ?? filters.search;
    const page = next.page ?? filters.page;
    if (q) params.set("q", q);
    if (page > 1) params.set("page", String(page));
    setSearchParams(params, { replace: true });
  };

  const metrics = [
    { label: "Gross collected", value: money(summary.grossCollectedAmount), detail: `${summary.paymentCount} ledger records` },
    { label: "Net after refunds", value: money(summary.netCollectedAmount), detail: "Recorded collection minus completed refunds" },
    { label: "Refunded", value: money(summary.refundedAmount), detail: `${money(summary.outstandingRefundAmount)} approved, awaiting completion` },
    { label: "Needs attention", value: String(summary.attentionCount), detail: `${money(summary.historicalCollectedAmount)} preserved history` },
  ];

  return (
    <div className="space-y-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Operate</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Finance</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            The canonical financial ledger: PayGate, manual confirmations and preserved historical provider records.
          </p>
        </div>
        <Banknote className="hidden h-5 w-5 text-muted-foreground sm:block" />
      </div>

      <div className="grid overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric, index) => (
          <div key={metric.label} className={`p-4 ${index < metrics.length - 1 ? "border-b border-border sm:border-r xl:border-b-0" : ""}`}>
            <div className="text-xs text-muted-foreground">{metric.label}</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums">{metric.value}</div>
            <div className="mt-1 text-[11px] text-muted-foreground">{metric.detail}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-border bg-card p-3 text-xs"><span className="text-muted-foreground">PayGate</span><p className="mt-1 font-mono font-semibold">{money(summary.paygateCollectedAmount)} · {summary.paygateCount}</p></div>
        <div className="rounded-lg border border-border bg-card p-3 text-xs"><span className="text-muted-foreground">Manual</span><p className="mt-1 font-mono font-semibold">{money(summary.manualCollectedAmount)} · {summary.manualCount}</p></div>
        <div className="rounded-lg border border-border bg-card p-3 text-xs"><span className="text-muted-foreground">Historical providers</span><p className="mt-1 font-mono font-semibold">{money(summary.historicalCollectedAmount)} · {summary.historicalCount}</p></div>
      </div>

      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Needs review</h2>
            <p className="text-xs text-muted-foreground">Partial refunds, exhausted refund retries, disputes and explicit review flags.</p>
          </div>
          <span className="font-mono text-xs tabular-nums">{summary.attentionCount}</span>
        </div>
        {attention.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">No payment exceptions right now.</p>
        ) : attention.map((row) => <PaymentRow key={row.id} row={row} attention />)}
      </section>

      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Ledger</h2>
          <p className="text-xs text-muted-foreground">Fee, collected and refunded amounts are stored separately in integer paise.</p>
        </div>
        <div className="border-b border-border p-4">
          <SearchField
            label="Search payment ledger"
            value={filters.search}
            onChange={(value) => setFilters({ q: value, page: 1 })}
            placeholder="Search attendee, event, ticket, order ID or payment ID"
            className="max-w-lg"
          />
        </div>
        {ledger.payments.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">No payment records match this search.</p>
        ) : ledger.payments.map((row) => <PaymentRow key={row.id} row={row} />)}
        {ledger.total > ledger.perPage && (
          <div className="flex items-center justify-between border-t border-border px-4 py-3">
            <span className="text-xs text-muted-foreground">Page {ledger.page} · {ledger.total} records</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={ledger.page <= 1} onClick={() => setFilters({ page: ledger.page - 1 })}><ChevronLeft className="h-3.5 w-3.5" />Previous</Button>
              <Button size="sm" variant="outline" disabled={!ledger.hasMore} onClick={() => setFilters({ page: ledger.page + 1 })}>Next<ChevronRight className="h-3.5 w-3.5" /></Button>
            </div>
          </div>
        )}
      </section>

      <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/20 px-4 py-3 text-xs leading-5 text-muted-foreground">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>{disclaimer}</p>
      </div>
    </div>
  );
}

function PaymentRow({ row, attention = false }: { row: LedgerRow; attention?: boolean }) {
  return (
    <div className="grid gap-3 border-b border-border px-4 py-3.5 last:border-b-0 lg:grid-cols-[1.2fr_1fr_190px_150px_120px] lg:items-center">
      <div className="min-w-0">
        <Link to={`/admin/events/${row.eventId}?tab=attendees&registration=${row.registrationId}`} className="truncate text-sm font-medium hover:underline">
          {row.attendeeName || "Unnamed attendee"}
        </Link>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{row.attendeeEmail || row.registrationId}</p>
      </div>
      <div className="min-w-0">
        <Link to={`/admin/events/${row.eventId}`} className="truncate text-xs font-medium text-muted-foreground hover:text-foreground">{row.eventTitle || "Unknown event"}</Link>
        <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">{providerLabel(row.provider)}{row.paymentMethod ? ` · ${row.paymentMethod}` : ""}</p>
        {(row.capturedPaymentId || row.providerOrderId) && <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">{row.capturedPaymentId || row.providerOrderId}</p>}
      </div>
      <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
        <div><p className="text-[9px] uppercase tracking-wide text-muted-foreground">Fee</p><p>{money(row.feeAmount)}</p></div>
        <div><p className="text-[9px] uppercase tracking-wide text-muted-foreground">Collected</p><p className="font-semibold">{money(row.collectedAmount)}</p></div>
        <div><p className="text-[9px] uppercase tracking-wide text-muted-foreground">Refunded</p><p>{money(row.refundedAmount)}</p></div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Badge variant={row.manualReview ? "destructive" : "outline"}>{row.status.replaceAll("_", " ")}</Badge>
        {row.registrationStatus && <StatusBadge status={row.registrationStatus} kind="registration" />}
      </div>
      <div className="text-right">
        <p className="text-[10px] text-muted-foreground">{formatDateTime(row.capturedAt || row.createdAt)}</p>
        {attention && (
          <Link to={`/admin/events/${row.eventId}?tab=payments`} className="mt-1 inline-block text-xs font-medium text-primary hover:underline">
            Resolve
          </Link>
        )}
      </div>
      {(row.reviewReason || attention) && (
        <p className="text-xs text-warning lg:col-span-5">{row.reviewReason || "This financial state requires administrator review."}</p>
      )}
    </div>
  );
}

export const meta = () => adminMeta("Finance");
