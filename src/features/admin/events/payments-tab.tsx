import { useFetcher } from "react-router";
import { useState } from "react";
import { BadgeCheck, Banknote, CheckCircle2, History } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PanelHeader } from "@/components/admin/panel-header";
import {
  CancellationDecisionDialog,
  type CancellationDecisionState,
  OperationRow,
  OpsMetric,
  ProviderPill,
  RefundActions,
  ResolutionDialog,
  type ResolutionState,
  money,
} from "@/features/admin/events/event-operations-components";
import { formatDateTime } from "@/lib/dates";
import type {
  AdminCancellationRequest,
  AdminRegistrationOperationRow,
  EventFinanceSummary,
} from "@/server/admin/operations-types";

export function PaymentsTab({
  eventId,
  summary,
  attention,
  requests,
  canManage,
  permissions,
  sessionAttendanceActive,
  eventCheckInActive,
  eventRegistrationActive,
}: {
  eventId: string;
  summary: EventFinanceSummary;
  attention: AdminRegistrationOperationRow[];
  requests: AdminCancellationRequest[];
  canManage: boolean;
  sessionAttendanceActive: boolean;
  eventCheckInActive: boolean;
  eventRegistrationActive: boolean;
  permissions: Record<string, boolean>;
}) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const [resolution, setResolution] = useState<ResolutionState | null>(null);
  const [decision, setDecision] = useState<CancellationDecisionState | null>(null);
  const providers = summary.providers ?? {};

  return (
    <div className="payment-ops space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <OpsMetric
          label="Collected"
          value={money(Number(summary.paidAmount ?? 0))}
          detail={`${summary.paidCount ?? 0} paid records`}
          icon={Banknote}
        />
        <OpsMetric
          label="Provider confirmed"
          value={money(Number(summary.providerPaidAmount ?? 0))}
          detail={`${summary.providerPaidCount ?? 0} online/provider`}
          icon={CheckCircle2}
        />
        <OpsMetric
          label="Manual confirmed"
          value={money(Number(summary.manualPaidAmount ?? 0))}
          detail={`${summary.manualPaidCount ?? 0} admin overrides`}
          icon={BadgeCheck}
        />
        <OpsMetric
          label="Pending"
          value={money(Number(summary.pendingPaymentAmount ?? 0))}
          detail={`${summary.pendingPaymentCount ?? 0} awaiting payment`}
          icon={History}
        />
      </div>

      <Card>
        <CardContent className="p-6">
          <PanelHeader
            eyebrow="Attendee refund requests"
            title="Decide requests before moving money"
            description="Accepting records finance intent only. The registration stays valid until the payment rail confirms or records the refund."
          />
          <div className="mt-5 space-y-3">
            {requests.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
                No active attendee refund requests.
              </div>
            ) : (
              requests.map((item) => {
                const row = item.registration;
                const request = item.request;
                const accepted = request.status === "accepted";
                return (
                  <div
                    key={request.id}
                    className={`rounded-xl border p-4 ${accepted ? "border-success/25 bg-success/5" : "border-warning/25 bg-warning/5"}`}
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-1 text-xs font-semibold uppercase tracking-wider ${accepted ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}
                          >
                            {accepted ? "Approved · awaiting repayment" : "Needs decision"}
                          </span>
                          {row && <ProviderPill provider={row.provider ?? "unknown"} />}
                          <span className="text-xs text-muted-foreground">
                            Requested {formatDateTime(request.requestedAt)}
                          </span>
                        </div>
                        <p className="mt-3 text-sm font-semibold">{row?.userName || "Attendee"}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {row?.userEmail || "Registration record unavailable"}
                          {row?.amount !== undefined ? ` · ${money(row.amount)}` : ""}
                        </p>
                        {request.reason && (
                          <p className="mt-3 max-w-2xl text-sm leading-6 text-foreground/75">
                            <strong>Reason:</strong> {request.reason}
                          </p>
                        )}
                      </div>
                      {canManage && row && (
                        <div className="flex shrink-0 flex-wrap gap-2">
                          {!accepted ? (
                            <>
                              <Button
                                size="sm"
                                onClick={() =>
                                  setDecision({ item, action: "accept" } as CancellationDecisionState)
                                }
                              >
                                Accept
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  setDecision({ item, action: "decline" } as CancellationDecisionState)
                                }
                              >
                                Decline
                              </Button>
                            </>
                          ) : (
                            <RefundActions
                              row={row}
                              disabled={fetcher.state !== "idle"}
                              onAction={(action, title) => setResolution({ row, action, title })}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-6">
          <PanelHeader
            eyebrow="Payment exceptions"
            title="Review flagged payments"
            description="Paid-but-cancelled, manual review and pending-payment records stay visible until resolved."
          />
          <div className="mt-5 space-y-2">
            {attention.filter((row) => (row.amount ?? 0) > 0).length === 0 ? (
              <div className="rounded-xl border border-dashed border-border px-4 py-12 text-center text-sm text-muted-foreground">
                No payment exceptions.
              </div>
            ) : (
              attention
                .filter((row) => (row.amount ?? 0) > 0)
                .map((row) => (
                  <OperationRow
                    key={row.id}
                    row={row}
                    permissions={permissions}
                    canViewFinance
                    pending={fetcher.state !== "idle"}
                    sessionAttendanceActive={sessionAttendanceActive}
                    eventCheckInActive={eventCheckInActive}
                    eventRegistrationActive={eventRegistrationActive}
                    onAction={(action, title) => setResolution({ row, action, title })}
                    onImmediate={(action) => {
                      const body = new FormData();
                      body.set("intent", "command");
                      body.set("registrationId", row.id);
                      body.set("action", action);
                      fetcher.submit(body, { method: "post" });
                    }}
                  />
                ))
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-6">
          <PanelHeader
            eyebrow="Breakdown"
            title="By payment rail"
            description="Recorded registration amounts, not a live bank balance."
          />
          <div className="mt-5 grid gap-3 md:grid-cols-3">
            {Object.keys(providers).length === 0 ? (
              <p className="text-sm text-muted-foreground">No payment records yet.</p>
            ) : (
              Object.entries(providers).map(([provider, values]) => (
                <div key={provider} className="rounded-xl border border-border bg-muted/20 p-4">
                  <ProviderPill provider={provider} />
                  <p className="mt-3 font-mono text-xl font-semibold tabular-nums">{money(values.amount)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {values.paidCount} paid · {values.count} total records
                  </p>
                </div>
              ))
            )}
          </div>
          <p className="mt-5 rounded-xl border border-border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
            Recorded collections are an application ledger, not a live bank balance. Refunds are recognised only
            when the payment rail confirms them.
          </p>
        </CardContent>
      </Card>

      <input type="hidden" name="eventId" value={eventId} />
      <ResolutionDialog
        key={resolution ? `${resolution.row.id}:${resolution.action}` : ""}
        state={resolution}
        onClose={() => setResolution(null)}
        pending={fetcher.state !== "idle"}
        onSubmit={(input) => {
          if (!resolution) return;
          const body = new FormData();
          body.set("intent", "command");
          body.set("registrationId", resolution.row.id);
          body.set("action", resolution.action);
          if (input.note) body.set("commandNote", input.note);
          if (input.reference) body.set("reference", input.reference);
          if (input.amountPaise) body.set("amountPaise", String(input.amountPaise));
          if (resolution.action === "approve-review-refund")
            body.set("expectedRefundedPaise", String(Math.round((resolution.row.refundedAmount ?? 0) * 100)));
          fetcher.submit(body, { method: "post" });
          setResolution(null);
        }}
      />
      <CancellationDecisionDialog
        key={decision?.item.request.id ?? ""}
        state={decision}
        onClose={() => setDecision(null)}
        pending={fetcher.state !== "idle"}
        onSubmit={(note, amountPaise) => {
          if (!decision) return;
          const body = new FormData();
          body.set("intent", "cancellation-decision");
          body.set("requestId", decision.item.request.id);
          body.set("decision", decision.action);
          body.set("note", note);
          if (amountPaise) body.set("amountPaise", String(amountPaise));
          fetcher.submit(body, { method: "post" });
          setDecision(null);
        }}
      />
    </div>
  );
}
