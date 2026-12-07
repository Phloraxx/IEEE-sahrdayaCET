import { getRecordsClient } from "@/lib/records-client";

export interface AdminRegistrationOperationRow {
  id: string;
  event: string;
  eventTitle?: string;
  user: string;
  userName: string;
  userEmail: string;
  userPhone: string;
  registrationStatus: string;
  paymentStatus?: string;
  amount?: number;
  collectedAmount?: number;
  refundedAmount?: number;
  activeRefund?: { id: string; amountPaise: number; status: "queued" | "submitted" | "failed"; reference?: string | null; failureReason?: string | null } | null;
  paymentMethod?: string;
  couponCode?: string;
  discountAmount?: number;
  ticketId: string;
  checkedIn: boolean;
  checkedInAt: string | null;
  registrationDate: string;
  registrationSource: "self_service" | "admin" | string;
  internalNotes?: string;
  provider?: string;
  providerStatus?: string;
  manualReview?: boolean;
  reviewReason?: string;
  manualConfirmation?: Record<string, unknown> | null;
}

export interface EventFinanceSummary {
  totalRecords: number;
  active: number;
  confirmed: number;
  pending: number;
  cancelled: number;
  checkedIn: number;
  paidCount?: number;
  paidAmount?: number;
  confirmedPaidAmount?: number;
  pendingPaymentCount?: number;
  pendingPaymentAmount?: number;
  failedCount?: number;
  notRequiredCount?: number;
  refundedCount?: number;
  refundedAmount?: number;
  manualPaidCount?: number;
  manualPaidAmount?: number;
  providerPaidCount?: number;
  providerPaidAmount?: number;
  cancelledPaidCount?: number;
  cancelledPaidAmount?: number;
  reviewCount?: number;
  discountAmount?: number;
  adminCreatedCount: number;
  selfServiceCount: number;
  providers?: Record<string, { count: number; paidCount: number; amount: number }>;
}

export interface AdminCancellationRequest {
  request: {
    id: string;
    kind: string;
    status: string;
    reason: string;
    requestedAt: string;
    decisionAt: string;
    resolutionNote: string;
    resolvedAt: string;
  };
  registration: AdminRegistrationOperationRow | null;
}

export interface EventCloseoutIssue {
  code: string;
  label: string;
  count: number;
  area: "overview" | "attendees" | "attendance" | "payments" | string;
  restricted?: boolean;
}

export interface EventCloseoutSummary {
  applicable: boolean;
  readyToArchive: boolean;
  blockers: EventCloseoutIssue[];
  warnings: EventCloseoutIssue[];
  attendanceQualification: {
    locked: boolean;
    version: number;
    lockedAt: string;
    requiredSessionCount: number;
    sessionCount: number;
  };
  certificateProgress: {
    templateCount: number;
    publishedTemplateCount: number;
    issuedBatchCount: number;
    issuedCertificateCount: number;
    activeCertificateCount: number;
    emailEligibleCount: number;
    sentCount: number;
    failedCount: number;
    missingEmailCount: number;
  };
  metrics: {
    pendingRegistrations: number;
    unresolvedRefundRequests?: number;
    paymentExceptions?: number;
    activeWaitlist: number;
    attendanceSessions: number;
    attendanceCorrections: number;
    attendanceScheduleAnomalies: number;
  };
}

export interface AdminEventOperations {
  event: {
    id: string;
    title: string;
    slug: string;
    date: string;
    endDate: string;
    venue: string;
    status: string;
    price?: number;
    registrationOpen: boolean;
    registrationMode: "internal" | "external" | "closed" | string;
    collectIeeeMember?: boolean;
    eligibleSemesters?: string[];
    eligibleProgrammes?: string[];
    formTemplate?: Array<{ id: string; name?: string; label: string; type?: string; required?: boolean; options?: string[] }>;
    checkInEnabled: boolean;
    isArchived: boolean;
    maxCapacity: number;
    registeredCount: number;
    checkedInCount: number;
    society: string;
  };
  summary: EventFinanceSummary;
  recent?: AdminRegistrationOperationRow[];
  attention?: AdminRegistrationOperationRow[];
  cancellationRequests?: AdminCancellationRequest[];
  waitlist?: { waiting: number; offered: number; reserved: number };
  coupons?: Array<{
    id: string;
    code: string;
    discountPercent: number;
    maxUses: number;
    usedCount: number;
    expiresAt: string;
    isActive: boolean;
  }>;
  audit?: Array<{
    id: string;
    action: string;
    note: string;
    actor: string;
    registration: string;
    created: string;
  }>;
  attendance?: {
    mode: "legacy" | "sessions";
    sessionCount: number;
  };
  closeout?: EventCloseoutSummary;
  permissions: Record<string, boolean>;
  financeDisclaimer?: string;
}

export interface PaymentDeskSummary {
  paymentCount: number;
  grossCollectedAmount: number;
  refundedAmount: number;
  netCollectedAmount: number;
  outstandingRefundAmount: number;
  paygateCount: number;
  paygateCollectedAmount: number;
  manualCount: number;
  manualCollectedAmount: number;
  historicalCount: number;
  historicalCollectedAmount: number;
  attentionCount: number;
}

export interface PaymentDeskResponse {
  summary: PaymentDeskSummary;
  financeDisclaimer: string;
}

export async function getAdminEventOperations(eventId: string) {
  return getRecordsClient().send(
    `/api/admin/events/${encodeURIComponent(eventId)}/operations`,
    {},
  ) as Promise<AdminEventOperations>;
}

export async function getAdminPaymentDesk() {
  return getRecordsClient().send(
    "/api/admin/payments/summary",
    {},
  ) as Promise<PaymentDeskResponse>;
}

export interface ManualRegistrationInput {
  name: string;
  email: string;
  phone?: string;
  userId?: string;
  couponCode?: string;
  paymentMode: "paid" | "pending" | "waived";
  paymentReference?: string;
  amountOverride?: number;
  capacityOverride?: boolean;
  note?: string;
  formResponses?: Record<string, unknown>;
}

export async function createManualRegistration(
  eventId: string,
  input: ManualRegistrationInput,
) {
  return getRecordsClient().send(
    `/api/admin/events/${encodeURIComponent(eventId)}/registrations/manual`,
    { method: "POST", body: input },
  ) as Promise<{ registration: AdminRegistrationOperationRow }>;
}

export type RegistrationAdminAction =
  | "check-in"
  | "cancel"
  | "confirm-payment"
  | "restore"
  | "approve-review-refund"
  | "refund-submitted"
  | "refund-failed"
  | "mark-refunded"
  | "amend-refund"
  | "withdraw-refund"
  | "reopen-manual-payment";

export async function runAdminRegistrationCommand(
  registrationId: string,
  input: {
    action: RegistrationAdminAction;
    note?: string;
    reference?: string;
    amountPaise?: number;
    expectedRefundedPaise?: number;
    expectedRefundId?: string;
    capacityOverride?: boolean;
  },
) {
  return getRecordsClient().send(
    `/api/admin/registrations/${encodeURIComponent(registrationId)}/command`,
    { method: "POST", body: input },
  ) as Promise<{ registration: AdminRegistrationOperationRow }>;
}

export async function recomputeEventOperations(eventId: string) {
  return getRecordsClient().send(
    `/api/admin/events/${encodeURIComponent(eventId)}/recompute`,
    { method: "POST" },
  ) as Promise<{ success: boolean; event: AdminEventOperations["event"] }>;
}
export async function decideCancellationRequest(
  requestId: string,
  input: { action: "accept" | "decline"; note: string; amountPaise?: number },
) {
  return getRecordsClient().send(
    `/api/admin/cancellation-requests/${encodeURIComponent(requestId)}/decision`,
    { method: "POST", body: input },
  ) as Promise<{ request: AdminCancellationRequest["request"] }>;
}
