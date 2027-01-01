import { chargeRows, type PaymentCharges } from "./payment-charges";

/** For display only. Provider references and UPI payloads must stay intact. */
export function paymentCopy(message: string) {
  if (message === "manual_paid") return "Paid · Manual";
  if (message === "manual_pending") return "Awaiting payment";
  return message.replace(/paygate/gi, "payment gateway");
}

export const gatewayFees = "gateway fees (inclusive of GST)";

export const infiniaGatewayFees = "Gateway fees: 2% + 18% GST";

export function quoteSummary(session: {
  requestedAmountPaise: number;
  payableAmountPaise: number;
  charges?: PaymentCharges;
}, item: "fee" | "pass") {
  const { requestedAmountPaise: base, payableAmountPaise: total, charges } = session;
  if (item === "pass" && charges && charges.fee > 0 && charges.gst > 0) return infiniaGatewayFees;
  const money = (n: number) => `₹${(n / 100).toFixed(2)}`;
  const extras = charges
    ? chargeRows(charges).map(([label, n]) => `${money(n)} ${label}`).join(" + ")
    : `${money(total - base)} ${gatewayFees}`;
  return `${money(base)} ${item} + ${extras}`;
}

/** Do not fall back to rendering an unknown internal integration key. */
export function paymentLabel(provider?: string | null) {
  switch (provider?.toLowerCase()) {
    case "paygate":
      return "UPI";
    case "legacy_paygate":
      return "UPI (legacy)";
    case "manual":
      return "Manual";
    case "not_required":
      return "No payment";
    case "razorpay":
      return "Online (legacy)";
    default:
      return "Other";
  }
}
