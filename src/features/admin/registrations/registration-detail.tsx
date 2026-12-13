import { Fragment } from "react";
import { Link } from "react-router";
import type { AdminRegistrationRow } from "@/server/admin/service";
import type { RegistrationAdminAction } from "@/server/admin/operations-types";
import {
  BadgeCheck,
  CreditCard,
  Mail,
  Phone,
  ReceiptText,
  Send,
  Ticket,
  TriangleAlert,
  UserCheck,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { formatDateTimeCell } from "@/lib/dates";

interface PayGateRecordData {
  provider: string;
  providerStatus: string;
  paymentId: string;
  requestedAmountPaise: number;
  payableAmountPaise: number;
  payableAmount: string;
  expiresAt: string;
  paidAt: string;
  manualReview: boolean;
  reviewReason: string;
}

function paymentDataValue(data: Record<string, unknown> | null | undefined, key: string): unknown {
  return data && typeof data === "object" ? data[key] : undefined;
}

function getPayGateRecordData(data: Record<string, unknown> | null | undefined): PayGateRecordData | null {
  const provider = String(paymentDataValue(data, "provider") || "");
  if (provider !== "paygate" && provider !== "legacy_paygate") return null;
  return {
    provider,
    providerStatus: String(paymentDataValue(data, "providerStatus") || "not_initialized"),
    paymentId: String(paymentDataValue(data, "paymentId") || ""),
    requestedAmountPaise: Number(paymentDataValue(data, "requestedAmountPaise")) || 0,
    payableAmountPaise: Number(paymentDataValue(data, "payableAmountPaise")) || 0,
    payableAmount: String(paymentDataValue(data, "payableAmount") || ""),
    expiresAt: String(paymentDataValue(data, "expiresAt") || ""),
    paidAt: String(paymentDataValue(data, "paidAt") || ""),
    manualReview: paymentDataValue(data, "manualReview") === true,
    reviewReason: String(paymentDataValue(data, "reviewReason") || ""),
  };
}

function formatPaise(value: number): string {
  return Number.isFinite(value) && value > 0 ? `₹${(value / 100).toFixed(2)}` : "—";
}

export interface RegistrationNotificationState {
  ticketAvailable: boolean;
  receiptAvailable: boolean;
  notifications: {
    ticket: { status: string; attempts: number; sentAt: string; lastError: string } | null;
    receipt: { status: string; attempts: number; sentAt: string; lastError: string } | null;
  };
}

interface RegistrationDetailProps {
  registration: AdminRegistrationRow;
  notifications: RegistrationNotificationState | null;
  permissions: { viewProfile: boolean; viewFinance: boolean; finance: boolean; checkIn: boolean; manage: boolean };
  pending: boolean;
  onCommand: (action: RegistrationAdminAction) => void;
  onResend: (kind: "ticket" | "receipt") => void;
}

export type RegistrationDetailData = {
  registration: AdminRegistrationRow;
  notifications: RegistrationNotificationState | null;
  permissions: RegistrationDetailProps["permissions"];
};

/**
 * The registration detail as an inline dialog over the list that opened it.
 * Closing returns to the exact list URL (filters/page/scroll are untouched —
 * the dialog is driven by a `?detail=`/`?registration=` search param, never a
 * navigation away). Used from Registrations, Finance, event Attendees and
 * (via deep link) shell search.
 */
export function RegistrationDetailDialog({
  detail,
  onClose,
  onCommand,
  onResend,
  pending,
  message,
  error,
}: {
  detail: RegistrationDetailData | null;
  onClose: () => void;
  onCommand: RegistrationDetailProps["onCommand"];
  onResend: RegistrationDetailProps["onResend"];
  pending: boolean;
  message?: string;
  error?: string;
}) {
  return (
    <Dialog open={Boolean(detail)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl" aria-describedby={undefined}>
        {detail && (
          <>
            <DialogHeader>
              <DialogTitle className="sr-only">
                Registration for {detail.registration.userName || detail.registration.userEmail}
              </DialogTitle>
              <DialogDescription className="sr-only">
                Ticket, payment, notification history and permitted actions for this registration.
              </DialogDescription>
            </DialogHeader>
            {message && (
              <p role="status" className="rounded-md border border-success/30 bg-success/5 px-3 py-2 text-sm text-success">
                {message}
              </p>
            )}
            {error && (
              <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}
            <RegistrationDetail
              registration={detail.registration}
              notifications={detail.notifications}
              permissions={detail.permissions}
              pending={pending}
              onCommand={onCommand}
              onResend={onResend}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * One attendee, in full.
 *
 * The route that renders this supplies the registration, the delivery state and
 * the caller's capabilities; the component only decides what to show and which
 * named command to send back. It used to fetch all three itself and re-derive
 * the capabilities from a second workspace request.
 */
export function RegistrationDetail({
  registration: reg,
  notifications,
  permissions,
  pending,
  onCommand,
  onResend,
}: RegistrationDetailProps) {
  const canViewFinance = permissions.viewFinance;
  const canFinance = permissions.finance;
  const canCheckIn = permissions.checkIn;
  const canManage = permissions.manage;

  const payGateRecord = canViewFinance ? getPayGateRecordData(reg.paymentData) : null;
  const needsResolution =
    canViewFinance &&
    Boolean(reg.manualReview || (reg.registrationStatus === "cancelled" && reg.paymentStatus === "paid"));

  return (
    <div className="registration-story grid gap-4">
      {needsResolution && (
        <Card className="border-warning/30 bg-warning/5">
          <CardContent className="flex gap-3 p-5">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">This registration needs an organizer decision</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {reg.reviewReason ||
                  payGateRecord?.reviewReason ||
                  "The registration is cancelled but the payment is recorded as paid."}
              </p>
              <Button variant="outline" size="sm" className="mt-3" asChild>
                <Link to={`/admin/events/${reg.eventId}?tab=payments`}>Review event payments</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Identity + actions */}
      <Card>
        <CardContent className="grid gap-5 p-0 md:flex md:items-start md:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-primary">Attendee</p>
            <h1 className="mt-1">{reg.userName || reg.userEmail}</h1>
            <small>Registration {reg.id}</small>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5" /> {reg.userEmail || "—"}
              </span>
              {reg.userPhone && (
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5" /> {reg.userPhone}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 font-mono">
                <Ticket className="h-3.5 w-3.5" /> {reg.ticketId || "—"}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canFinance &&
              reg.registrationStatus === "pending" &&
              reg.paymentStatus === "pending" &&
              (reg.amount ?? 0) > 0 && (
                <ConfirmButton
                  label="Confirm payment"
                  confirmMessage={`Confirm ₹${reg.amount ?? 0} received? This will issue the ticket and queue the confirmation and receipt emails.`}
                  icon={<BadgeCheck className="h-3.5 w-3.5" />}
                  className="border-success/30 text-success hover:bg-success/8"
                  onConfirm={() => {
                    onCommand("confirm-payment");
                    return true;
                  }}
                  disabled={pending}
                />
              )}
            {canCheckIn && !reg.checkedIn && reg.registrationStatus === "confirmed" && (
              <ConfirmButton
                label="Check in"
                confirmMessage={`Record attendance for ${reg.userName} at ${reg.eventTitle}?`}
                icon={<UserCheck className="h-3.5 w-3.5" />}
                onConfirm={() => {
                  onCommand("check-in");
                  return true;
                }}
                disabled={pending}
              />
            )}
            <Button variant="outline" asChild>
              <Link to={`/admin/events/${reg.eventId}`}>Event workspace</Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      <dl className="grid grid-cols-2 gap-5 border-y border-border py-3 sm:flex sm:gap-14">
        <div>
          <dt>Status</dt>
          <dd className="mt-2">
            <StatusBadge status={reg.registrationStatus} kind="registration" />
          </dd>
        </div>
        {canViewFinance && (
          <div>
            <dt>Payment</dt>
            <dd className="mt-2">
              <StatusBadge status={reg.paymentStatus ?? ""} kind="payment" />
            </dd>
          </div>
        )}
        <div>
          <dt>Checked in</dt>
          <dd className="mt-2 font-semibold">{reg.checkedIn ? "Yes" : "No"}</dd>
        </div>
        <div>
          <dt>Source</dt>
          <dd className="mt-2 font-semibold">{reg.registrationSource === "admin" ? "Manual" : "Self-service"}</dd>
        </div>
      </dl>
      {notifications && (
        <Card>
          <CardContent className="p-0">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-primary" />
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                Email delivery
              </p>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {(
                [
                  [
                    "ticket",
                    "Ticket email",
                    notifications.notifications.ticket,
                    notifications.ticketAvailable,
                    Send,
                  ],
                  [
                    "receipt",
                    "Receipt email",
                    notifications.notifications.receipt,
                    notifications.receiptAvailable,
                    ReceiptText,
                  ],
                ] as const
              ).map(([kind, label, state, available, Icon]) => (
                <div key={kind} className="rounded-xl border border-border p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Icon className="h-4 w-4 text-primary" />
                        <p className="text-sm font-semibold">{label}</p>
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">
                        {state?.status === "sent"
                          ? `Sent${state.sentAt ? ` · ${formatDateTimeCell(state.sentAt)}` : ""}`
                          : state?.status === "failed"
                            ? `Failed after ${state.attempts} attempt${state.attempts === 1 ? "" : "s"}`
                            : state?.status
                              ? state.status.charAt(0).toUpperCase() + state.status.slice(1)
                              : available
                                ? "Not queued yet"
                                : "Not available"}
                      </p>
                    </div>
                    {available && (
                      <button
                        type="button"
                        onClick={() => onResend(kind as "ticket" | "receipt")}
                        disabled={pending}
                        className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted disabled:opacity-50"
                      >
                        Resend
                      </button>
                    )}
                  </div>
                  {state?.lastError && (
                    <p className="mt-3 break-words rounded-lg bg-destructive/5 px-3 py-2 text-xs text-destructive">
                      {state.lastError}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {permissions.viewProfile && (
        <Card>
          <CardContent className="p-0">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
              Academic & membership
            </p>
            <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
              <dt className="text-muted-foreground">Programme</dt>
              <dd className="font-medium">
                {reg.programme || "—"}
                {reg.programmeCode && (
                  <span className="ml-2 font-mono text-xs text-muted-foreground">{reg.programmeCode}</span>
                )}
              </dd>
              <dt className="text-muted-foreground">Semester</dt>
              <dd className="font-medium">
                {reg.semester || "—"}
                {reg.studyYear ? (
                  <span className="ml-2 text-xs text-muted-foreground">Year {reg.studyYear}</span>
                ) : null}
              </dd>
              <dt className="text-muted-foreground">IEEE member</dt>
              <dd>{reg.ieeeMember ? "Yes" : "No"}</dd>
              <dt className="text-muted-foreground">Membership ID</dt>
              <dd className="font-mono text-xs">{reg.ieeeMemberId || "—"}</dd>
            </dl>
          </CardContent>
        </Card>
      )}

      {canViewFinance && (
        <Card>
          <CardContent className="p-0">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-primary" />
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                Payment provenance
              </p>
            </div>
            <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
              <dt className="text-muted-foreground">Rail</dt>
              <dd className="font-medium">{reg.provider || "legacy"}</dd>
              <dt className="text-muted-foreground">Provider status</dt>
              <dd className="font-medium">{reg.providerStatus || "—"}</dd>
              <dt className="text-muted-foreground">Confirmation</dt>
              <dd>{reg.manualConfirmation ? "Admin confirmed" : "Provider / automatic"}</dd>
              <dt className="text-muted-foreground">Internal note</dt>
              <dd className="break-words">{reg.internalNotes || "—"}</dd>
            </dl>
          </CardContent>
        </Card>
      )}

      {payGateRecord && (
        <Card>
          <CardContent className="p-0">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-primary" />
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                {payGateRecord.provider === "legacy_paygate" ? "Legacy PayGate record" : "PayGate payment record"}
              </p>
            </div>
            <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
              <dt className="text-muted-foreground">Provider status</dt>
              <dd className="font-medium text-foreground">{payGateRecord.providerStatus}</dd>
              <dt className="text-muted-foreground">Payment ID</dt>
              <dd className="break-all font-mono text-xs text-foreground">{payGateRecord.paymentId || "—"}</dd>
              <dt className="text-muted-foreground">Registration amount</dt>
              <dd className="font-mono tabular-nums text-foreground">
                {formatPaise(payGateRecord.requestedAmountPaise)}
              </dd>
              <dt className="text-muted-foreground">Exact payable</dt>
              <dd className="font-mono tabular-nums text-foreground">
                {payGateRecord.payableAmount
                  ? `₹${payGateRecord.payableAmount}`
                  : formatPaise(payGateRecord.payableAmountPaise)}
              </dd>
              <dt className="text-muted-foreground">Expires</dt>
              <dd className="font-mono text-xs text-foreground">
                {formatDateTimeCell(payGateRecord.expiresAt || null)}
              </dd>
              <dt className="text-muted-foreground">Paid at</dt>
              <dd className="font-mono text-xs text-foreground">
                {formatDateTimeCell(payGateRecord.paidAt || null)}
              </dd>
            </dl>
          </CardContent>
        </Card>
      )}

      {/* Money block */}
      {canViewFinance &&
        ((reg.amount ?? 0) > 0 || (reg.discountAmount ?? 0) > 0 || (reg.discountSource ?? "none") !== "none") && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Registration fee
                </p>
                <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-foreground">
                  {(reg.amount ?? 0) > 0 ? `₹${reg.amount ?? 0}` : "—"}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Discount</p>
                <p className="mt-1.5 text-sm font-medium text-foreground">
                  {reg.discountSource === "ieee_member"
                    ? "IEEE member"
                    : reg.discountSource === "coupon"
                      ? `Coupon${reg.couponCode ? ` ${reg.couponCode}` : ""}`
                      : "None"}
                </p>
                {(reg.discountAmount ?? 0) > 0 && (
                  <p className="mt-1 text-xs text-muted-foreground">₹{reg.discountAmount ?? 0} off</p>
                )}
              </CardContent>
            </Card>
          </div>
        )}

      {/* Event + timeline */}
      <Card>
        <CardContent className="p-0">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">Event</p>
          <h3 className="mt-1 text-lg font-semibold tracking-tight">
            <Link to={`/admin/events/${reg.eventId}`} className="hover:underline">
              {reg.eventTitle || "—"}
            </Link>
          </h3>
          <dl className="mt-4 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2 text-sm border-t border-border pt-4">
            <dt className="text-muted-foreground">Registered</dt>
            <dd className="font-mono tabular-nums text-foreground">{formatDateTimeCell(reg.createdAt)}</dd>
            <dt className="text-muted-foreground">Checked in</dt>
            <dd className="font-mono tabular-nums text-foreground">{formatDateTimeCell(reg.checkedInAt)}</dd>
          </dl>
        </CardContent>
      </Card>

      {/* Form responses */}
      {reg.formResponses && typeof reg.formResponses === "object" && Object.keys(reg.formResponses).length > 0 && (
        <Card>
          <CardContent className="p-0">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">Form responses</p>
            <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2 text-sm">
              {Object.entries(reg.formResponses as Record<string, unknown>).map(([k, v]) => (
                <Fragment key={k}>
                  <dt className="text-muted-foreground capitalize">{k}</dt>
                  <dd className="text-foreground break-words">
                    {typeof v === "string" || typeof v === "number" ? String(v) : JSON.stringify(v)}
                  </dd>
                </Fragment>
              ))}
            </dl>
          </CardContent>
        </Card>
      )}
      {canManage &&
        reg.registrationStatus !== "cancelled" &&
        reg.paymentStatus !== "paid" &&
        reg.paymentStatus !== "refunded" &&
        !reg.checkedIn && (
          <ConfirmButton
            label="Cancel registration"
            confirmMessage={`Cancel ${reg.userName}’s seat at ${reg.eventTitle}? Their ticket will no longer admit them.`}
            variant="destructive"
            onConfirm={() => {
              onCommand("cancel");
              return true;
            }}
            disabled={pending}
          />
        )}
    </div>
  );
}
