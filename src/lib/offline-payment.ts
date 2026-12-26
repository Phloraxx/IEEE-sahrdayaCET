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
