import { readCharges, type PaymentCharges } from "@/lib/payment-charges";
import { apiFetch } from "@/lib/api-fetch";

export interface RegistrationPaymentSession {
  registrationId: string;
  registrationStatus: string;
  paymentStatus: string;
  refundStatus: string;
  amount: number;
  ticketId: string;
  paymentTicketId: string;
  provider: string;
  providerStatus: string;
  paymentId: string;
  charges?: PaymentCharges;
  requestedAmountPaise: number;
  payableAmountPaise: number;
  payableAmount: string;
  createdAt: string;
  expiresAt: string;
  paidAt: string;
  upiUri: string;
  transactionNote: string;
  providerDisplayName: string;
  manualReview: boolean;
  reviewReason: string;
  providerReachable: boolean;
  lastSyncedAt: string;
  attendeeEmail: string;
  attendeePhone: string;
  event: {
    id: string;
    title: string;
    date: string;
    endDate: string;
    timeTbc: boolean;
    venue: string;
    bannerUrl: string;
  } | null;
}

function normalizePaymentSession(value: unknown): RegistrationPaymentSession {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Payment service returned an invalid response");
  }
  const raw = value as Record<string, unknown>;
  return {
    registrationId: String(raw.registrationId || ""),
    registrationStatus: String(raw.registrationStatus || ""),
    paymentStatus: String(raw.paymentStatus || ""),
    refundStatus: String(raw.refundStatus || ""),
    amount: Number(raw.amount) || 0,
    ticketId: String(raw.ticketId || ""),
    paymentTicketId: String(raw.paymentTicketId || ""),
    provider: String(raw.provider || ""),
    providerStatus: String(raw.providerStatus || "not_initialized"),
    paymentId: String(raw.paymentId || ""),
    charges: readCharges(raw.charges, Number(raw.requestedAmountPaise), Number(raw.payableAmountPaise)),
    requestedAmountPaise: Number(raw.requestedAmountPaise) || 0,
    payableAmountPaise: Number(raw.payableAmountPaise) || 0,
    payableAmount: String(raw.payableAmount || ""),
    createdAt: String(raw.createdAt || ""),
    expiresAt: String(raw.expiresAt || ""),
    paidAt: String(raw.paidAt || ""),
    upiUri: String(raw.upiUri || ""),
    transactionNote: String(raw.transactionNote || ""),
    providerDisplayName: String(raw.providerDisplayName || ""),
    manualReview: raw.manualReview === true,
    reviewReason: String(raw.reviewReason || ""),
    providerReachable: raw.providerReachable !== false,
    lastSyncedAt: String(raw.lastSyncedAt || ""),
    attendeeEmail: String(raw.attendeeEmail || ""),
    attendeePhone: String(raw.attendeePhone || ""),
    event:
      raw.event && typeof raw.event === "object" && !Array.isArray(raw.event)
        ? {
            id: String((raw.event as Record<string, unknown>).id || ""),
            title: String((raw.event as Record<string, unknown>).title || ""),
            date: String((raw.event as Record<string, unknown>).date || ""),
            endDate: String(
              (raw.event as Record<string, unknown>).endDate || "",
            ),
            timeTbc: (raw.event as Record<string, unknown>).timeTbc === true,
            venue: String((raw.event as Record<string, unknown>).venue || ""),
            bannerUrl: String(
              (raw.event as Record<string, unknown>).bannerUrl || "",
            ),
          }
        : null,
  };
}

export async function createOrResumePayment(
  registrationId: string,
  signal?: AbortSignal,
): Promise<RegistrationPaymentSession> {
  const response = await apiFetch(
    `/api/registrations/${encodeURIComponent(registrationId)}/payment`,
    { method: "POST", signal },
  );
  return normalizePaymentSession(response);
}

export async function getPaymentSession(
  registrationId: string,
  signal?: AbortSignal,
): Promise<RegistrationPaymentSession> {
  const response = await apiFetch(
    `/api/registrations/${encodeURIComponent(registrationId)}/payment`,
    { method: "GET", signal },
  );
  return normalizePaymentSession(response);
}

export async function reconcilePaymentSession(
  registrationId: string,
  simulate = false,
  signal?: AbortSignal,
): Promise<RegistrationPaymentSession> {
  const response = await apiFetch(
    `/api/registrations/${encodeURIComponent(registrationId)}/payment/reconcile`,
    { method: "POST", signal, headers: simulate ? { "X-Infinia-Lab": "simulate" } : {} },
  );
  return normalizePaymentSession(response);
}
