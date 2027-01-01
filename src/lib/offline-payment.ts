/** A missing order ID does not turn an online checkout into a cash sale. */
export function offlinePayment(row: {
  registrationSource?: unknown;
  provider?: unknown;
  providerStatus?: unknown;
  manualReview?: unknown;
}) {
  return (
    row.registrationSource === "admin" &&
    row.provider === "manual" &&
    row.providerStatus === "manual_pending" &&
    !row.manualReview
  );
}

export type ManualQuote = { amountPaise: number; orderId: string };

/** The same eligibility and exact amount for the desk and the locked commit. */
export function manualQuote(
  row: Record<string, unknown>,
  data: Record<string, unknown>,
): ManualQuote | null {
  if (
    row.registration_status !== "pending" ||
    row.payment_status !== "pending" ||
    Number(row.collected_paise) > 0 ||
    Number(row.refunded_paise) > 0 ||
    row.active_refund ||
    data.manualReview ||
    data.manualConfirmation ||
    data.createAttempt ||
    data.attemptReview ||
    data.sessionUnverified
  )
    return null;
  const base = Number(row.final_fee_paise) || Number(row.amount) * 100;
  if (!Number.isSafeInteger(base) || base <= 0) return null;
  if (
    !data.paymentId &&
    (offlinePayment({ ...data, registrationSource: row.registration_source }) ||
      (data.provider === "paygate" &&
        data.providerStatus === "not_initialized" &&
        !data.previousPaymentId))
  ) {
    return { amountPaise: base, orderId: "" };
  }
  const amountPaise = Number(data.payableAmountPaise);
  if (
    data.provider !== "paygate" ||
    (data.providerStatus !== "pending" && data.providerStatus !== "expired") ||
    typeof data.paymentId !== "string" ||
    !data.paymentId ||
    !Number.isSafeInteger(amountPaise) ||
    amountPaise < base ||
    Number(data.requestedAmountPaise) !== base
  )
    return null;
  return { amountPaise, orderId: data.paymentId };
}
