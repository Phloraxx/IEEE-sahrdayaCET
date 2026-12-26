import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkoutDisplay,
  checkCollector,
  pollingWire,
} from "@/server/payments/polling";
import {
  infiniaPilot,
  paymentConfigured,
  getConfig,
  validateProviderPayment,
} from "@/server/payments/paygate";
import { claimError } from "@/lib/festival-claim";

const order = {
  id: "pay_lab",
  reference: "lab:pass1",
  status: "pending",
  created_at: "2026-12-30T10:00:00Z",
  expires_at: "2026-12-30T10:10:00Z",
  paid_at: null,
  upi_id: "demo@invalid",
  amount: "1400.00",
  payable_amount: "1400.01",
};
const decode = (patch: Record<string, unknown> = {}) =>
  pollingWire({ ...order, ...patch }, "lab", "pass1", "pay_lab");

describe("INFINIA polling v1", () => {
  beforeEach(() => {
    vi.stubEnv("PAYGATE_MODE", "polling");
    vi.stubEnv("PAYGATE_BENEFICIARY", "Test College");
  });
  afterEach(() => vi.unstubAllEnvs());
  it("requires the explicit staging adapter, jobs, polling, and a separate key", async () => {
    for (const [key, value] of Object.entries({
      DEPLOY_ENV: "staging",
      PAYGATE_CLIENT_NAMESPACE: "staging",
      SITE_URL: "https://staging.ieeesahrdaya.com",
      INFINIA_STAGING_UPI: "pilot",
      INFINIA_STAGING_KEY: "x".repeat(40),
      JOBS_ENABLED: "1",
      PAYGATE_STATUS_READ: "1",
      PAYGATE_SANDBOX: "0",
      PAYGATE_URL: "http://127.0.0.1:18494",
    }))
      vi.stubEnv(key, value);
    expect(paymentConfigured(getConfig())).toBe(true);
    expect(infiniaPilot("other")).toBe(false);
    const scoped = async () =>
      Response.json({
        ok: true,
        lab: false,
        polling: true,
        pilot: true,
        scope: "infinia-3-staging",
      });
    await checkCollector(scoped, getConfig().url, false, true);
    await expect(
      checkCollector(scoped, getConfig().url, true, true),
    ).rejects.toThrow();
    await expect(
      checkCollector(scoped, getConfig().url, false),
    ).rejects.toThrow();
    for (const k of [
      "JOBS_ENABLED",
      "INFINIA_STAGING_KEY",
      "PAYGATE_STATUS_READ",
      "INFINIA_STAGING_UPI",
      "PAYGATE_URL",
      "SITE_URL",
    ]) {
      const value = process.env[k];
      vi.stubEnv(k, "");
      expect(paymentConfigured(getConfig())).toBe(false);
      vi.stubEnv(k, value);
    }
  });
  it("isolates lab credentials from live and legacy merchants", () => {
    vi.stubEnv("DEPLOY_ENV", "staging");
    vi.stubEnv("PAYGATE_SANDBOX", "1");
    vi.stubEnv("PAYGATE_API_KEY", "legacy");
    vi.stubEnv("PAYGATE_LAB_API_KEY", "lab");
    expect(getConfig().apiKey).toBe("lab");
    vi.stubEnv("DEPLOY_ENV", "production");
    expect(getConfig().apiKey).toBe("legacy");
    vi.stubEnv("DEPLOY_ENV", "staging");
    vi.stubEnv("PAYGATE_MODE", "");
    expect(getConfig().apiKey).toBe("legacy");
  });
  it("uses the exact UPI amount and server beneficiary, never a response-supplied link", () => {
    const payment = decode({ upi_uri: "unexpected" });
    expect(payment).toBeTruthy();
    const params = new URL(payment!.upi_uri).searchParams;
    expect(Object.fromEntries(params)).toMatchObject({
      am: "1400.01",
      pa: "demo@invalid",
      pn: "Test College",
      cu: "INR",
      tn: "IEEE Sahrdaya",
    });
    expect(params.has("tr")).toBe(false);
    expect(payment?.id).toBe("pay_lab");
    expect(validateProviderPayment(payment, 1400).ok).toBe(true);
    expect(validateProviderPayment(payment, 1600).ok).toBe(false);
  });
  it("checks namespace and order identity, status and matching window", () => {
    for (const invalid of [
      { reference: "lab:pass2" },
      { reference: "prod:pass1" },
      { id: "pay_other" },
      { amount: 1400 },
      { paid_at: order.created_at },
      { status: "paid", paid_at: order.expires_at },
      { expires_at: order.created_at },
      { status: "unknown" },
    ])
      expect(decode(invalid)).toBeNull();
    expect(
      decode({ status: "paid", paid_at: "2026-12-30T10:09:59Z" }),
    ).toMatchObject({ status: "paid" });
  });
  it("cleans resumed local links without rewriting provider-supplied links", () => {
    const old =
      "upi://pay?pa=demo%40invalid&tn=PayGate%20pay_lab&tr=pay_lab&am=1400.01";
    const saved = {
      polling: true,
      providerStatus: "pending",
      upiUri: old,
      createdAt: order.created_at,
    };
    const now = Date.parse(order.created_at) + 1000;
    expect(checkoutDisplay(saved, now).upiUri).toBe(
      "upi://pay?pa=demo%40invalid&tn=IEEE%20Sahrdaya&am=1400.01",
    );
    expect(checkoutDisplay({ ...saved, polling: false }, now).upiUri).toBe(old);
  });
  it("hides the QR after five minutes, without changing the ten-minute matching window", () => {
    const saved = {
      providerStatus: "pending",
      polling: true,
      createdAt: order.created_at,
      expiresAt: order.expires_at,
      upiUri: "upi://pay?test",
    };
    const cutoff = Date.parse(order.created_at) + 300000;
    expect(checkoutDisplay(saved, cutoff - 1).upiUri).toBe(saved.upiUri);
    expect(checkoutDisplay({ ...saved }, cutoff)).toEqual({
      upiUri: "",
      expiresAt: new Date(cutoff).toISOString(),
    });
    expect(
      checkoutDisplay({ ...saved, providerStatus: "paid" }, cutoff - 1).upiUri,
    ).toBe("");
    expect(
      checkoutDisplay({ ...saved, createdAt: "" }, cutoff - 1).upiUri,
    ).toBe("");
    expect(
      checkoutDisplay({ ...saved, polling: false }, cutoff).expiresAt,
    ).toBe(order.expires_at);
    expect(saved.expiresAt).toBe(order.expires_at);
  });
  it("cannot create a live payment from a lab or vice versa", async () => {
    const lab = async () =>
      Response.json({ ok: true, polling: true, lab: true, pilot: false });
    await expect(
      checkCollector(lab, "http://localhost", true),
    ).rejects.toThrow();
    await expect(
      checkCollector(lab, "http://localhost", false),
    ).resolves.toBeUndefined();
    const live = async () =>
      Response.json({ ok: true, polling: true, lab: false });
    await expect(
      checkCollector(live, "https://example.test", false),
    ).rejects.toThrow();
  });
  it("rejects a live pilot collector for both rehearsal and production", async () => {
    const pilot = async () =>
      Response.json({ ok: true, polling: true, lab: false, pilot: true });
    for (const production of [false, true]) {
      await expect(
        checkCollector(pilot, "https://example.test", production),
      ).rejects.toThrow("Unexpected PayGate mode");
    }
  });
  it("accepts optional claims without treating a referral as membership", () => {
    for (const id of ["", "12345678", "012345678"])
      expect(claimError(id, "PIP_26-1")).toBe("");
    for (const bad of ["12", "ieee12345", true, {}, "1234567890"])
      expect(claimError(bad, "")).not.toBe("");
    for (const bad of ["ABC 123", "a".repeat(33), true])
      expect(claimError("", bad)).not.toBe("");
  });
});
