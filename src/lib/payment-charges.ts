/** Immutable PayGate quote, in integer paise. Never reprice historical orders. */
export interface PaymentCharges {
  fee: number;
  gst: number;
  adjustment: number;
}

export function readCharges(
  raw: unknown,
  base: number,
  total: number,
): PaymentCharges | undefined {
  if (!raw || typeof raw !== "object") return;
  const { fee, gst, adjustment } = raw as PaymentCharges;
  if (
    ![base, total, fee, gst, adjustment].every(Number.isSafeInteger) ||
    base <= 0 || total > 100000099 || fee < 0 || gst < 0 || adjustment < 1 ||
    base + fee + gst + adjustment !== total
  ) return;
  return { fee, gst, adjustment };
}

export function chargeRows(c: PaymentCharges): [string, number][] {
  return [
    ["Gateway fee", c.fee],
    ["GST on fee", c.gst],
    ["Matching adjustment", c.adjustment],
  ];
}
