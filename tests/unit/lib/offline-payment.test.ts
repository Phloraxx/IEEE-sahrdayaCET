import { describe, expect, it } from "vitest";
import { offlinePayment } from "@/lib/offline-payment";
import { paymentLabel, paymentCopy } from "@/lib/payment-copy";

describe("Payment controls", () => {
  const desk = {
    registrationSource: "admin",
    provider: "manual",
    providerStatus: "manual_pending",
  };
  it("only offers confirmation for a pending offline desk sale", () => {
    expect(offlinePayment(desk)).toBe(true);
    for (const change of [
      { registrationSource: "self_service" },
      { provider: "paygate" },
      { providerStatus: "pending" },
      { manualReview: true },
      { provider: undefined },
    ]) {
      expect(offlinePayment({ ...desk, ...change })).toBe(false);
    }
    expect(
      offlinePayment({
        registrationSource: "self_service",
        provider: "paygate",
        providerStatus: "not_initialized",
      }),
    ).toBe(false);
  });
  it("shows the method, never a raw gateway key", () => {
    for (const key of [
      "PayGate",
      "paygate",
      "legacy_paygate",
      "PAYGATE_V4",
      "paygate_polling",
    ]) {
      expect(paymentLabel(key)).not.toMatch(/paygate/i);
      expect(paymentCopy(`Review ${key} payment`)).not.toMatch(/paygate/i);
    }
  });
});
