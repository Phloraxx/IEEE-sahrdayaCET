import { ManualPayment } from "@/features/admin/registrations/manual-payment";
import { paymentCopy, paymentLabel } from "@/lib/payment-copy";
import { programmeLabel } from "@/lib/academic-options";
import { AttendeeEditor } from "./attendee-editor";
import { Disclosure } from "@/components/admin/disclosure";
import { Fragment, useState } from "react";
import { Link } from "react-router";
import type { AdminRegistrationRow } from "@/server/admin/service";
import type { RegistrationAdminAction } from "@/server/admin/operations-types";
import {
  ArrowUpRight,
  Check,
  Copy,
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
import { RecordSheet } from "@/components/admin/record-sheet";
import { Avatar } from "radix-ui";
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

function paymentDataValue(
  data: Record<string, unknown> | null | undefined,
  key: string,
): unknown {
  return data && typeof data === "object" ? data[key] : undefined;
}

function getPayGateRecordData(
  data: Record<string, unknown> | null | undefined,
): PayGateRecordData | null {
  const provider = String(paymentDataValue(data, "provider") || "");
  if (provider !== "paygate" && provider !== "legacy_paygate") return null;
  return {
    provider,
    providerStatus: String(
      paymentDataValue(data, "providerStatus") || "not_initialized",
    ),
    paymentId: String(paymentDataValue(data, "paymentId") || ""),
    requestedAmountPaise:
      Number(paymentDataValue(data, "requestedAmountPaise")) || 0,
    payableAmountPaise:
      Number(paymentDataValue(data, "payableAmountPaise")) || 0,
    payableAmount: String(paymentDataValue(data, "payableAmount") || ""),
    expiresAt: String(paymentDataValue(data, "expiresAt") || ""),
    paidAt: String(paymentDataValue(data, "paidAt") || ""),
    manualReview: paymentDataValue(data, "manualReview") === true,
    reviewReason: String(paymentDataValue(data, "reviewReason") || ""),
  };
}

function formatPaise(value: number): string {
  return Number.isFinite(value) && value > 0
    ? `₹${(value / 100).toFixed(2)}`
    : "—";
}

export interface RegistrationNotificationState {
  ticketAvailable: boolean;
  receiptAvailable: boolean;
  notifications: {
    ticket: {
      status: string;
      attempts: number;
      sentAt: string;
      lastError: string;
    } | null;
    receipt: {
      status: string;
      attempts: number;
      sentAt: string;
      lastError: string;
    } | null;
  };
}

interface RegistrationDetailProps {
  registration: AdminRegistrationRow;
  notifications: RegistrationNotificationState | null;
  permissions: {
    viewProfile: boolean;
    viewFinance: boolean;
    finance: boolean;
    checkIn: boolean;
    sessionCheckIn: boolean;
    manage: boolean;
  };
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
    <RecordSheet
      title="Registration details"
      icon={<Ticket size={19} />}
      onClose={onClose}
      registrationId={detail?.registration.id}
    >
      {detail && (
        <div key={detail.registration.id}>
          {message && (
            <p
              role="status"
              className="rounded-md border border-success/30 bg-success/5 px-3 py-2 text-sm text-success"
            >
              {message}
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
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
        </div>
      )}
    </RecordSheet>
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
  const answers = Object.entries(reg.formResponses ?? {}).filter(
    ([key, value]) =>
      value !== "" &&
      value != null &&
      ![
        "email",
        "name",
        "phone",
        "programmeCode",
        "semester",
        "ieeeMembershipId",
        "isIeeeMember",
        "quotePaise",
        "termsRevision",
      ].includes(key) &&
      !(key === "workshop" && reg.editor?.assigned) &&
      !(key === "branch" && reg.programmeCode && reg.programmeCode !== "OTHER"),
  );
  const canViewFinance =
    permissions.viewFinance &&
    Boolean(
      reg.manualReview ||
      reg.internalNotes ||
      reg.manualConfirmation ||
      getPayGateRecordData(reg.paymentData) ||
      reg.amount ||
      reg.discountAmount ||
      (reg.paymentStatus &&
        !["not_required", "free"].includes(reg.paymentStatus)),
    );
  const canFinance = permissions.finance;
  const canCheckIn = permissions.checkIn;
  const canManage = permissions.manage;

  const payGateRecord = canViewFinance
    ? getPayGateRecordData(reg.paymentData)
    : null;
  const needsResolution =
    canViewFinance &&
    Boolean(
      reg.manualReview ||
      (reg.registrationStatus === "cancelled" && reg.paymentStatus === "paid"),
    );

  return (
    <div className="registration-story grid gap-4">
      {needsResolution && (
        <Card className="border-warning/30 bg-warning/5">
          <CardContent className="flex gap-3 p-5">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                This registration needs an organizer decision
              </p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {paymentCopy(reg.reviewReason || "") ||
                  paymentCopy(payGateRecord?.reviewReason || "") ||
                  "The registration is cancelled but the payment is recorded as paid."}
              </p>
              <Button variant="outline" size="sm" className="mt-3" asChild>
                <Link to={`/admin/events/${reg.eventId}?tab=payments`}>
                  Review event payments
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <section className="pass-card">
        <div className="pass-person">
          <Avatar.Root className="pass-avatar" aria-hidden="true">
            <Avatar.Fallback>
              {(reg.userName || reg.userEmail || "?")
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .map((part) => part[0])
                .join("")
                .toUpperCase()}
            </Avatar.Fallback>
          </Avatar.Root>
          <div>
            <h1>{reg.userName || reg.userEmail}</h1>
            <p>{reg.eventTitle}</p>
          </div>
        </div>
        <div className="pass-contact">
          <span>
            <Mail size={15} />
            {reg.userEmail || "—"}
          </span>
          {reg.userPhone && (
            <span>
              <Phone size={15} />
              {reg.userPhone}
            </span>
          )}
        </div>
        {reg.ticketId && <TicketCode value={reg.ticketId} />}
        <div className="pass-actions">
          {canFinance && reg.manualQuote && (
            <ManualPayment key={reg.manualQuote.orderId} id={reg.id} name={reg.userName} quote={reg.manualQuote} disabled={pending}/>
          )}
          {canCheckIn &&
            !reg.checkedIn &&
            reg.registrationStatus === "confirmed" && (
              <ConfirmButton
                label="Check in"
                className="pass-admit"
                confirmMessage={`Record attendance for ${reg.userName} at ${reg.eventTitle}?`}
                icon={<UserCheck className="h-3.5 w-3.5" />}
                onConfirm={() => {
                  onCommand("check-in");
                  return true;
                }}
                disabled={pending}
              />
            )}
          {permissions.sessionCheckIn &&
            reg.registrationStatus === "confirmed" && (
              <Button asChild>
                <Link
                  to={`/admin/check-in?event=${encodeURIComponent(reg.eventId)}`}
                >
                  <UserCheck size={15} />
                  Open check-in
                </Link>
              </Button>
            )}
          {canManage &&
            !reg.checkedIn &&
            reg.registrationStatus !== "cancelled" &&
            reg.paymentStatus !== "refunded" &&
            (reg.paymentStatus !== "paid" ||
              (reg.editor && reg.registrationStatus === "confirmed")) && (
              <ConfirmButton
                label="Cancel registration"
                variant="destructive"
                disabled={pending}
                confirmMessage={`Release ${reg.userName}’s seat and disable their ticket?${reg.paymentStatus === "paid" ? " The payment stays recorded. This does not issue a refund." : ""}`}
                onConfirm={() => {
                  onCommand(
                    reg.paymentStatus === "paid" ? "cancel-paid" : "cancel",
                  );
                  return true;
                }}
              />
            )}
          {canManage &&
            reg.editor &&
            reg.registrationStatus === "cancelled" &&
            ["paid", "not_required"].includes(reg.paymentStatus ?? "") && (
              <ConfirmButton
                label="Restore registration"
                disabled={pending}
                confirmMessage={`Confirm ${reg.userName} again if a seat is available? No new payment will be taken.`}
                onConfirm={() => {
                  onCommand("restore");
                  return true;
                }}
              />
            )}
          <Button variant="outline" asChild>
            <Link to={`/admin/events/${reg.eventId}`}>
              Event workspace <ArrowUpRight size={15} />
            </Link>
          </Button>
        </div>
      </section>
      {reg.editor && (
        <AttendeeEditor key={`${reg.id}:${reg.updatedAt}`} reg={reg} />
      )}
      <dl className="pass-facts">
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
          <dd className="mt-2 font-semibold">
            {reg.checkedIn ? <span className="text-success">Yes</span> : "No"}
          </dd>
        </div>
        <div>
          <dt>Source</dt>
          <dd className="mt-2 font-semibold">
            {reg.registrationSource === "admin" ? "Manual" : "Self-service"}
          </dd>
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
            <div className="mt-3 grid gap-3">
              {(
                [
                  [
                    "ticket",
                    reg.editor?.festival && notifications.receiptAvailable
                      ? "Pass & PDF receipt"
                      : "Ticket email",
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
              )
                .filter(
                  ([kind, , state, available]) =>
                    kind === "ticket" ||
                    state ||
                    (available && !reg.editor?.festival),
                )
                .map(([kind, label, state, available, Icon]) => (
                  <div key={kind} className="rounded-xl bg-muted p-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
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
                                ? state.status.charAt(0).toUpperCase() +
                                  state.status.slice(1)
                                : available
                                  ? "Not queued yet"
                                  : "Not available"}
                        </p>
                      </div>
                      {available && (
                        <Button
                          variant="outline"
                          type="button"
                          onClick={() => onResend(kind as "ticket" | "receipt")}
                          disabled={
                            pending ||
                            state?.status === "pending" ||
                            state?.status === "sending"
                          }
                          className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted disabled:opacity-50"
                        >
                          Resend
                        </Button>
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
        <Disclosure
          label="Academic & membership"
          defaultOpen={Boolean(reg.programme || reg.semester || reg.ieeeMember)}
        >
          <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
            <dt className="text-muted-foreground">Programme</dt>
            <dd className="font-medium">
              {programmeLabel(reg.programmeCode) || reg.programme || "—"}
            </dd>
            <dt className="text-muted-foreground">Semester</dt>
            <dd className="font-medium">
              {reg.semester || "—"}
              {reg.studyYear ? (
                <span className="ml-2 text-xs text-muted-foreground">
                  Year {reg.studyYear}
                </span>
              ) : null}
            </dd>
            <dt className="text-muted-foreground">IEEE member</dt>
            <dd>{reg.ieeeMember ? "Yes" : "No"}</dd>
            <dt className="text-muted-foreground">Membership ID</dt>
            <dd className="font-mono text-xs">
              {reg.ieeeMemberId || "—"}
              {reg.ieeeMemberId && (
                <a className="ml-2 font-sans underline" href="https://ieee.org/mv/" target="_blank" rel="noreferrer">
                  Check in IEEE Membership Validator ↗
                </a>
              )}
            </dd>
          </dl>
        </Disclosure>
      )}

      {canViewFinance && (
        <Card>
          <CardContent className="p-0">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-primary" />
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                Payment details
              </p>
            </div>
            <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
              <dt className="text-muted-foreground">Method</dt>
              <dd className="font-medium">{reg.manualConfirmation?.method === "upi" ? "UPI" : paymentLabel(reg.provider)}</dd>
              <dt className="text-muted-foreground">Payment status</dt>
              <dd className="font-medium">{reg.manualConfirmation && reg.paymentStatus === "paid" ? "Paid · Manual" : paymentCopy(reg.providerStatus || "—")}</dd>
              <dt className="text-muted-foreground">Confirmation</dt>
              <dd>
                {reg.manualConfirmation
                  ? "Confirmed by admin"
                  : reg.provider === "manual" ? "Awaiting receipt" : "Automatic"}
              </dd>
              {Boolean(reg.manualConfirmation?.reference) && <>
                <dt className="text-muted-foreground">Payment reference</dt>
                <dd className="break-all font-mono">{String(reg.manualConfirmation?.reference)}</dd>
              </>}
              <dt className="text-muted-foreground">Internal note</dt>
              <dd className="break-words">{paymentCopy(reg.internalNotes || "—")}</dd>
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
                {payGateRecord.provider === "legacy_paygate"
                  ? "Legacy UPI record"
                  : "UPI payment record"}
              </p>
            </div>
            <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
              <dt className="text-muted-foreground">Payment status</dt>
              <dd className="font-medium text-foreground">
                {paymentCopy(payGateRecord.providerStatus)}
              </dd>
              <dt className="text-muted-foreground">Payment ID</dt>
              <dd className="break-all font-mono text-xs text-foreground">
                {payGateRecord.paymentId || "—"}
              </dd>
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
        ((reg.amount ?? 0) > 0 ||
          (reg.discountAmount ?? 0) > 0 ||
          (reg.discountSource ?? "none") !== "none") && (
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
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Discount
                </p>
                <p className="mt-1.5 text-sm font-medium text-foreground">
                  {reg.discountSource === "ieee_member"
                    ? "IEEE member"
                    : reg.discountSource === "coupon"
                      ? `Coupon${reg.couponCode ? ` ${reg.couponCode}` : ""}`
                      : "None"}
                </p>
                {(reg.discountAmount ?? 0) > 0 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    ₹{reg.discountAmount ?? 0} off
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        )}

      {/* Event + timeline */}
      <Card>
        <CardContent className="p-0">
          <p className="text-sm font-semibold">Registration history</p>
          <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Record ID</dt>
            <dd>{reg.id}</dd>
            <dt className="text-muted-foreground">Registered</dt>
            <dd className="font-mono tabular-nums text-foreground">
              {formatDateTimeCell(reg.createdAt)}
            </dd>
            <dt className="text-muted-foreground">Checked in</dt>
            <dd className="font-mono tabular-nums text-foreground">
              {formatDateTimeCell(reg.checkedInAt)}
            </dd>
          </dl>
        </CardContent>
      </Card>

      {/* Form responses */}
      {answers.length > 0 && (
        <Card>
          <CardContent className="p-0">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
              Form responses
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {answers.map(([k, v]) => (
                <Fragment key={k}>
                  <dt className="text-muted-foreground capitalize">
                    {k === "referralCode" ? "Referral code" : k}
                  </dt>
                  <dd className="text-foreground break-words">
                    {typeof v === "string" || typeof v === "number"
                      ? String(v)
                      : JSON.stringify(v)}
                  </dd>
                </Fragment>
              ))}
            </dl>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function TicketCode({ value }: { value: string }) {
  const [result, setResult] = useState("");
  return (
    <div className="pass-ticket">
      <Ticket size={17} />
      <code>{value}</code>
      <Button
        variant="ghost"
        type="button"
        aria-label="Copy ticket code"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setResult("Copied");
          } catch {
            setResult("Select the code to copy");
          }
        }}
      >
        {result === "Copied" ? <Check /> : <Copy />}
        <span aria-live="polite">{result || "Copy"}</span>
      </Button>
    </div>
  );
}
