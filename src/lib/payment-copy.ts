/** For display only. Provider references and UPI payloads must stay intact. */
export function paymentCopy(message: string) {
  return message.replace(/paygate/gi, "payment gateway");
}

export const gatewayFees = "gateway fees (inclusive of GST)";

/** Do not fall back to rendering an unknown internal integration key. */
export function paymentLabel(provider?: string | null) {
  switch (provider?.toLowerCase()) {
    case "paygate":
      return "UPI";
    case "legacy_paygate":
      return "UPI (legacy)";
    case "manual":
      return "Offline";
    case "not_required":
      return "No payment";
    case "razorpay":
      return "Online (legacy)";
    default:
      return "Other";
  }
}
