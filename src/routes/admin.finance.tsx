/**
 * `/admin/finance` — the branch money desk.
 *
 * The ledger, the summary and the exceptions were three browser queries plus a
 * 20-second poll. They are one loader, and the page is honest about the fact
 * that money is only known from recorded evidence: nothing here moves it.
 */
import { Link, useFetcher, useLoaderData, useSearchParams } from "react-router";
import { useEffect, useRef } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";

import { SearchField } from "@/components/admin/search-field";
import { RegistrationDetailDialog } from "@/features/admin/registrations/registration-detail";
import { loadRegistrationDetail } from "@/server/admin/registration-detail.server";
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
    const { actor, workspace } = await requireWorkspace(request, "finance.view", { scope: "branch" });
    const url = new URL(request.url);
    const search = url.searchParams.get("q")?.trim() || undefined;
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);

    const [desk, ledger, attention] = await Promise.all([
      paymentsSummary(actor),
      listPayments(actor, { page, perPage: 6, search }),
      listPayments(actor, { page: Number(url.searchParams.get("review")) || 1, perPage: 3, attention: true }),
    ]);

    const detailId = url.searchParams.get("detail") ?? "";
    const detail = detailId ? await loadRegistrationDetail(actor, workspace, detailId) : null;

    return {
      summary: desk.summary,
      disclaimer: desk.financeDisclaimer,
      ledger,
      attention,
      detail,
      filters: { search: search ?? "", page },
    };
  });

type LedgerRow = Awaited<ReturnType<typeof listPayments>>["payments"][number];

export default function AdminFinance() {
  const { summary, disclaimer, ledger, attention, detail, filters } = useLoaderData<typeof loader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const detailFetcher = useFetcher<{ ok: boolean; message?: string; error?: string }>();

  const openDetail = (registrationId: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("detail", registrationId);
    setSearchParams(params, { replace: true });
  };
  const closeDetail = () => {
    const id = detail?.registration.id;
    const params = new URLSearchParams(searchParams);
    params.delete("detail");
    setSearchParams(params, { replace: true });
    void id; // focus restored by the effect below
  };
  // Money moves only through registration commands. The dialog on this
  // read-only page posts to the standalone registration action, which
  // re-checks the per-action capability inside its service/transaction.
  const detailActionUrl = detail ? `/admin/registrations/${detail.registration.id}` : undefined;
  const detailCommand = (actionName: string) => {
    if (!detailActionUrl) return;
    const body = new FormData();
    body.set("intent", actionName);
    detailFetcher.submit(body, { method: "post", action: detailActionUrl });
  };
  const detailResend = (kind: "ticket" | "receipt") => {
    if (!detailActionUrl) return;
    const body = new FormData();
    body.set("intent", "resend");
    body.set("kind", kind);
    detailFetcher.submit(body, { method: "post", action: detailActionUrl });
  };


  const wasDetailRef = useRef<string | null>(null);
  useEffect(() => {
    if (detail) wasDetailRef.current = detail.registration.id;
    else if (wasDetailRef.current) {
      const id = wasDetailRef.current;
      wasDetailRef.current = null;
      document.querySelector<HTMLElement>(`[data-registration-row="${CSS.escape(id)}"]`)?.focus();
    }
  }, [detail]);
  const setFilters = (next: { q?: string; page?: number }) => {
    const params = new URLSearchParams(searchParams);
    const q = next.q ?? filters.search;
    const page = next.page ?? filters.page;
    if (q) params.set("q", q);
    else params.delete("q");
    if (page > 1) params.set("page", String(page));
    else params.delete("page");
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="finance-page space-y-7">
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
      <p className="rounded-lg border border-border bg-muted/20 px-4 py-3 text-xs leading-5 text-muted-foreground">
        This page is for <strong className="text-foreground">recording a review</strong> — it does not move money.
        Opening a case shows its evidence in the registration detail; any payment, refund or cancellation money
        movement happens there, through the registration commands, and is audit-logged.
      </p>
      <section className="overflow-hidden rounded-lg border border-border bg-card" aria-labelledby="finance-exceptions-title">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 id="finance-exceptions-title" className="text-sm font-semibold">Needs review — unresolved cases first</h2>
            <p className="text-xs text-muted-foreground">
              Paid-but-cancelled, partial refunds, exhausted refund retries, disputes and explicit review flags.
              Each case shows its amount and evidence; the safe next step is in the registration detail.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums">{attention.total}</span>
        </div>
        {attention.total === 0 ? (
          <p className="px-4 py-4 text-center text-sm text-muted-foreground">No payment exceptions right now.</p>
        ) : (
          attention.payments.map((row) => <PaymentRow key={row.id} row={row} attention onOpen={openDetail} />)
        )}
        {attention.total > attention.perPage && (
          <div className="flex justify-between p-4">
            {attention.page > 1 && <Link to={`?review=${attention.page - 1}`}>Previous exceptions</Link>}
            {attention.hasMore && <Link to={`?review=${attention.page + 1}`}>More exceptions</Link>}
          </div>
        )}
      </section>
      <details className="py-2 border-y border-border">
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
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Ledger</h2>
          <SearchField
            label="Search payment ledger"
            value={filters.search}
            onChange={(value) => setFilters({ q: value, page: 1 })}
            placeholder="Search attendee, ticket, event or payment ID"
            className="w-full sm:w-96"
          />
        </div>
        {ledger.payments.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">
            No payment records match this search.
          </p>
        ) : (
          ledger.payments.map((row) => <PaymentRow key={row.id} row={row} onOpen={openDetail} />)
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
      {searchParams.get("detail") && !detail && (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          That registration detail is not available with your current access — branch finance access alone does not
          open attendee records.{" "}
          <button type="button" className="underline" onClick={closeDetail}>
            Back to Finance
          </button>
        </p>
      )}
      <RegistrationDetailDialog
        detail={detail}
        onClose={closeDetail}
        onCommand={detailCommand}
        onResend={detailResend}
        pending={detailFetcher.state !== "idle"}
        message={detailFetcher.state === "idle" && detailFetcher.data?.ok ? detailFetcher.data.message : undefined}
        error={detailFetcher.data?.error}
      />
    </div>
  );
}

/** Safe next step per exception kind — review here, money only in the registration detail. */
function exceptionNextAction(row: LedgerRow): string {
  if (row.registrationStatus === "cancelled" && row.paymentStatus === "paid")
    return "Paid but cancelled: open the registration detail and follow its refund path before releasing these funds. Nothing moves from Finance.";
  if (row.status === "partially_refunded")
    return "Partially refunded: open the registration detail to check the remaining collected amount against the refund evidence.";
  if (row.manualReview)
    return "Flagged for manual review: open the registration detail, check the provider evidence, then use only the permitted registration commands.";
  return "Open the registration detail to review the evidence and take the permitted next step there.";
}

function PaymentRow({ row, attention = false, onOpen }: { row: LedgerRow; attention?: boolean; onOpen?: (registrationId: string) => void }) {
  const openable = Boolean(onOpen && row.registrationId);
  return (
    <div className="payment-line record grid gap-3 border-b border-border px-4 py-3.5 last:border-b-0 xl:grid-cols-[1.2fr_1fr_230px_130px_105px] xl:items-center">
      <div className="min-w-0">
        {openable ? (
          <button
            type="button"
            data-registration-row={row.registrationId}
            aria-haspopup="dialog"
            onClick={() => onOpen?.(row.registrationId)}
            className="max-w-full truncate text-left text-sm font-medium hover:underline"
          >
            {row.attendeeName || "Unnamed attendee"}
          </button>
        ) : (
          <Link
            to={`/admin/registrations/${row.registrationId}`}
            className="truncate text-sm font-medium hover:underline"
          >
            {row.attendeeName || "Unnamed attendee"}
          </Link>
        )}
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
      <div className="text-left xl:text-right">
        <p className="text-xs text-muted-foreground">{formatDateTime(row.capturedAt || row.createdAt)}</p>
        {attention && openable && (
          <button
            type="button"
            onClick={() => onOpen?.(row.registrationId)}
            aria-haspopup="dialog"
            className="mt-1 inline-block text-xs font-medium text-primary hover:underline"
          >
            Review case
          </button>
        )}
        {attention && !openable && (
          <Link
            to={`/admin/events/${row.eventId}?tab=payments`}
            className="mt-1 inline-block text-xs font-medium text-primary hover:underline"
          >
            Resolve
          </Link>
        )}
      </div>
      {(row.reviewReason || attention) && (
        <p className="text-xs text-warning xl:col-span-5">
          <span className="font-semibold">{row.reviewReason || "This financial state requires administrator review."}</span>{" "}
          {attention && exceptionNextAction(row)}
        </p>
      )}
    </div>
  );
}

export const meta = () => adminMeta("Finance");
