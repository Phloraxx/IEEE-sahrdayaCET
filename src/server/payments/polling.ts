import { readCharges, type PaymentCharges } from "@/lib/payment-charges";
/** PayGate polling v1 (paygate/docs/api.md). No PII in provider requests. */
export const pollingMode = () => process.env.PAYGATE_MODE === "polling";
export const referenceFor = (namespace: string, registration: string) =>
  `${namespace}:${registration}`;
export const beneficiary = () => (process.env.PAYGATE_BENEFICIARY || "").trim();
export function pollingReady(url: string) {
  return (
    !!beneficiary() &&
    /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$)/.test(url)
  );
}
export async function checkCollector(
  fetchImpl: typeof fetch,
  url: string,
  production: boolean,
  pilot = false,
  productionMerchant?: { key: string; requireReady: boolean },
) {
  if (productionMerchant && (
    !production || pilot || url !== "https://paygate.ieeesahrdaya.com" ||
    productionMerchant.key.length < 32
  )) throw Error("Invalid INFINIA merchant configuration");
  const r = await fetchImpl(`${url}/health`, {
    ...(productionMerchant ? {
      headers: { Authorization: `Bearer ${productionMerchant.key}` },
      cache: "no-store" as const,
    } : {}),
    signal: AbortSignal.timeout(4000),
    redirect: "error",
  });
  const info = await r.json();
  if (
    !r.ok ||
    info?.ok !== true ||
    info.polling !== true ||
    info.lab !== !(production || pilot) ||
    (productionMerchant
      ? info.pilot !== true || info.scope !== "infinia-3-production" ||
        typeof info.ready !== "boolean" || (productionMerchant.requireReady && !info.ready)
      : pilot
      ? production || info.pilot !== true || info.scope !== "infinia-3-staging"
      : info.pilot !== false)
  )
    throw Error("Unexpected payment gateway mode");
}
// Adapt the strict polling DTO; never trust a legacy field or URI from this endpoint.
export function pollingWire(
  raw: unknown,
  namespace: string,
  registration: string,
  id?: string,
) {
  const d = raw as Record<string, unknown>;
  if (
    !registration ||
    !d ||
    typeof d.id !== "string" ||
    !/^pay_[a-zA-Z0-9_-]+$/.test(d.id) ||
    (id && id !== d.id) ||
    d.reference !== referenceFor(namespace, registration)
  )
    return null;
  if (
    typeof d.amount !== "string" ||
    typeof d.payable_amount !== "string" ||
    ![d.amount, d.payable_amount].every((x) => /^[1-9]\d*\.\d{2}$/.test(x))
  )
    return null;
  // Older lab responses omit all three. A partial quote is never trustworthy.
  let charges: PaymentCharges | undefined;
  if (["fee", "gst", "matching_adjustment"].some((k) => k in d)) {
    const paise = (x: unknown) =>
      typeof x === "string" && /^(0|[1-9]\d*)\.\d{2}$/.test(x)
        ? Number(x.replace(".", "")) : NaN;
    charges = readCharges(
      { fee: paise(d.fee), gst: paise(d.gst), adjustment: paise(d.matching_adjustment) },
      paise(d.amount), paise(d.payable_amount),
    );
    if (!charges) return null;
  }
  const start = Date.parse(String(d.created_at)),
    end = Date.parse(String(d.expires_at)),
    paid = Date.parse(String(d.paid_at));
  if (
    !Number.isFinite(start) ||
    end - start !== 600000 ||
    !["pending", "paid", "expired"].includes(String(d.status)) ||
    (d.status === "paid" ? !(paid >= start && paid < end) : d.paid_at !== null)
  )
    return null;
  if (
    typeof d.upi_id !== "string" ||
    !/^[-\w.+]+@[\w.-]+$/.test(d.upi_id) ||
    !beneficiary()
  )
    return null;
  // The internal provider note is validated separately from the scan-facing memo.
  const note = `PayGate ${d.id}`;
  const params = {
    pa: d.upi_id,
    // Existing collector routes use their own UPI ID as their payee label.
    pn: beneficiary() === "route-upi-id" ? d.upi_id : beneficiary(),
    am: d.payable_amount,
    cu: "INR",
    tn: "IEEE Sahrdaya",
  };
  return {
    id: d.id,
    status: d.status,
    charges,
    requested_amount: d.amount,
    payable_amount: d.payable_amount,
    external_id: d.reference,
    metadata: { registration_id: registration, environment: namespace },
    transaction_note: note,
    upi_uri: `upi://pay?${new URLSearchParams(params).toString().replaceAll("+", "%20")}`,
    created_at: d.created_at,
    expires_at: d.expires_at,
    paid_at: d.paid_at,
  };
}

/** Display time is not the ledger expiry. A refresh never extends the UPI window. */
export function checkoutDisplay(
  data: Record<string, unknown>,
  now = Date.now(),
) {
  const uri = String(data.upiUri ?? "");
  if (!data.polling)
    return { upiUri: uri, expiresAt: String(data.expiresAt ?? "") };
  // Previously saved, locally composed UPI links can outlive a release.
  // Do not modify externally issued links or their signatures.
  const cleanUri = uri
    .replace(/&tr=[^&]*/gi, "")
    .replace(/&tn=PayGate(?:%20|\+)[^&]*/i, "&tn=IEEE%20Sahrdaya");
  const start = Date.parse(String(data.createdAt ?? ""));
  if (!Number.isFinite(start)) return { upiUri: "", expiresAt: "" };
  const until = start + 5 * 60_000;
  return {
    upiUri: data.providerStatus === "pending" && now < until ? cleanUri : "",
    expiresAt: new Date(until).toISOString(),
  };
}
