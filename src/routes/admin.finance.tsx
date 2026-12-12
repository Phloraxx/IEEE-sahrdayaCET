/**
 * `/admin/finance` — the branch money desk.
 *
 * The ledger, the summary and the exceptions were three browser queries plus a
 * 20-second poll. They are one loader, and the page is honest about the fact
 * that money is only known from recorded evidence: nothing here moves it.
 */
import { Link, useLoaderData, useSearchParams } from "react-router";
import type { LoaderFunctionArgs } from "react-router";
import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";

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
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 }).format(
    Math.max(0, rupees || 0),
  );

function providerLabel(provider: string) {
  if (provider === "razorpay") return "Historical provider";
  if (provider === "paygate") return "PayGate";
  if (provider === "manual") return "Manual";
  if (provider === "legacy_paygate") return "Legacy PayGate";
  return provider || "Unknown";
}

export const loader = ({ request }: LoaderFunctionArgs) =>
  withAppErrors(async () => {
    const { actor } = await requireWorkspace(request, "finance.view", { scope: "branch" });
    const url = new URL(request.url);
    const search = url.searchParams.get("q")?.trim() || undefined;
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);

    const [desk, ledger, attention] = await Promise.all([
      paymentsSummary(actor),
      listPayments(actor, { page, perPage: 40, search }),
      listPayments(actor, { page: Number(url.searchParams.get("review")) || 1, perPage: 25, attention: true }),
    ]);

    return {
      summary: desk.summary,
      disclaimer: desk.financeDisclaimer,
      ledger,
      attention,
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

  return (
    <div className="space-y-7">
      <div className="title-line">
        <div>
          <h1>Finance</h1>
          <small>Reconcile collections and refunds against payment records.</small>
        </div>
        <div>
          <small>Net after refunds</small>
          <strong className="text-2xl">{money(summary.netCollectedAmount)}</strong>
        </div>
      </div>
      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Needs review</h2>
            <p className="text-xs text-muted-foreground">
              Partial refunds, exhausted refund retries, disputes and explicit review flags.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums">{attention.total}</span>
        </div>
        {attention.total === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">No payment exceptions right now.</p>
        ) : (
          attention.payments.map((row) => <PaymentRow key={row.id} row={row} attention />)
        )}
        {attention.total > attention.perPage && (
          <div className="flex justify-between p-4">
            {attention.page > 1 && <Link to={`?review=${attention.page - 1}`}>Previous exceptions</Link>}
            {attention.hasMore && <Link to={`?review=${attention.page + 1}`}>More exceptions</Link>}
          </div>
        )}
      </section>
      <details className="py-3 border-y border-border">
        <summary className="cursor-pointer">
          Gross {money(summary.grossCollectedAmount)} · Refunded {money(summary.refundedAmount)} · Awaiting refund{" "}
          {money(summary.outstandingRefundAmount)}
        </summary>
        <div className="mt-4 flex flex-wrap gap-6 text-muted-foreground">
          <span>
            PayGate {money(summary.paygateCollectedAmount)} ({summary.paygateCount})
          </span>
          <span>
            Manual {money(summary.manualCollectedAmount)} ({summary.manualCount})
          </span>
          <span>
            Historical {money(summary.historicalCollectedAmount)} ({summary.historicalCount})
          </span>
        </div>
      </details>
      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Ledger</h2>
          <p className="text-xs text-muted-foreground">
            Open an attendee to inspect their registration and payment.
          </p>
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
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">
            No payment records match this search.
          </p>
        ) : (
          ledger.payments.map((row) => <PaymentRow key={row.id} row={row} />)
        )}
        {ledger.total > ledger.perPage && (
          <div className="flex items-center justify-between border-t border-border px-4 py-3">
            <span className="text-xs text-muted-foreground">
              Page {ledger.page} · {ledger.total} records
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={ledger.page <= 1}
                onClick={() => setFilters({ page: ledger.page - 1 })}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!ledger.hasMore}
                onClick={() => setFilters({ page: ledger.page + 1 })}
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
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
    <div className="record grid gap-3 border-b border-border px-4 py-3.5 last:border-b-0 lg:grid-cols-[1.2fr_1fr_260px_140px_120px] lg:items-center">
      <div className="min-w-0">
        <Link
          to={`/admin/registrations/${row.registrationId}`}
          className="truncate text-sm font-medium hover:underline"
        >
          {row.attendeeName || "Unnamed attendee"}
        </Link>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{row.attendeeEmail || row.registrationId}</p>
      </div>
      <div className="min-w-0">
        <Link
          to={`/admin/events/${row.eventId}`}
          className="truncate text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          {row.eventTitle || "Unknown event"}
        </Link>
        <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
          {providerLabel(row.provider)}
          {row.paymentMethod ? ` · ${row.paymentMethod}` : ""}
        </p>
        {(row.capturedPaymentId || row.providerOrderId) && (
          <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
            {row.capturedPaymentId || row.providerOrderId}
          </p>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Fee</p>
          <p>{money(row.feeAmount)}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Collected</p>
          <p className="font-semibold">{money(row.collectedAmount)}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Refunded</p>
          <p>{money(row.refundedAmount)}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Badge variant={row.manualReview ? "destructive" : "outline"}>{row.status.replaceAll("_", " ")}</Badge>
        {row.registrationStatus && <StatusBadge status={row.registrationStatus} kind="registration" />}
      </div>
      <div className="text-right">
        <p className="text-xs text-muted-foreground">{formatDateTime(row.capturedAt || row.createdAt)}</p>
        {attention && (
          <Link
            to={`/admin/events/${row.eventId}?tab=payments`}
            className="mt-1 inline-block text-xs font-medium text-primary hover:underline"
          >
            Resolve
          </Link>
        )}
      </div>
      {(row.reviewReason || attention) && (
        <p className="text-xs text-warning lg:col-span-5">
          {row.reviewReason || "This financial state requires administrator review."}
        </p>
      )}
    </div>
  );
}

export const meta = () => adminMeta("Finance");
