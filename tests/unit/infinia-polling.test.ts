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
import { quoteSummary } from "@/lib/payment-copy";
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
  it.each([
    [1200, "24.00", "4.32", "1228.33"],
    [1600, "32.00", "5.76", "1637.77"],
  ] as const)("keeps the ₹%i base amount distinct from the UPI transfer", (base, fee, gst, total) => {
    const wire = decode({ amount: base.toFixed(2), fee, gst, matching_adjustment:"0.01", payable_amount:total });
    expect(validateProviderPayment(wire, base).ok).toBe(true);
    expect(new URL(wire!.upi_uri).searchParams.get("am")).toBe(total);
    expect(validateProviderPayment(wire, 1400).ok).toBe(false);
  });
  it("uses the assigned route as payee rather than a lab or arbitrary display name", () => {
    vi.stubEnv("PAYGATE_BENEFICIARY","route-upi-id");
    for (const upi_id of ["one@bank","two@bank"]) {
      const payment = decode({upi_id,recipient:"Rehearsal",upi_uri:"untrusted"});
      const params = new URL(payment!.upi_uri).searchParams;
      expect(params.get("pa")).toBe(upi_id);
      expect(params.get("pn")).toBe(upi_id);
      expect(validateProviderPayment(payment,1400).ok).toBe(true);
    }
  });
  it("carries the quoted breakdown into checkout without charging twice", () => {
    const quote = { fee: "28.00", gst: "5.04", matching_adjustment: "0.01", payable_amount: "1433.05" };
    const checked = validateProviderPayment(decode(quote), 1400);
    if (!checked.ok) throw Error(checked.error);
    expect(checked.payment.charges).toEqual({ fee: 2800, gst: 504, adjustment: 1 });
    expect(new URL(checked.payment.upiUri).searchParams.get("am")).toBe("1433.05");
    expect(quoteSummary(checked.payment, "pass")).toBe(
      "₹1400.00 pass + ₹28.00 Gateway fee + ₹5.04 GST on fee + ₹0.01 Matching adjustment",
    );
    expect(decode({ fee: "0.00", gst: "0.00", matching_adjustment: "0.01" })?.charges)
      .toEqual({ fee: 0, gst: 0, adjustment: 1 });
    expect(decode({ fee: "0.00" })).toBeNull();
    for (const patch of [{ gst: 5.04 }, { fee: "-28.00" }, { gst: "5.0" },
      { matching_adjustment: "0.00" }, { payable_amount: "1433.06" }])
      expect(decode({ ...quote, ...patch })).toBeNull();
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
  it("admits only an authenticated production scope, not the pilot or staging credentials", async () => {
    const endpoint="https://paygate.ieeesahrdaya.com";
    const key="fixture-production-key-".repeat(2);
    for (const [k,v] of Object.entries({
      SITE_URL:"https://ieeesahrdaya.com",DEPLOY_ENV:"production",JOBS_ENABLED:"1",
      PAYMENTS_ENABLED:"true",PAYGATE_CLIENT_NAMESPACE:"production",
      PAYGATE_URL:endpoint,PAYGATE_SANDBOX:"0",PAYGATE_STATUS_READ:"1",
      INFINIA_MERCHANT:"production",INFINIA_MERCHANT_KEY:key,PAYGATE_WEBHOOK_SECRET:"",
    })) vi.stubEnv(k,v);
    expect(paymentConfigured(getConfig())).toBe(true);
    const opts={key,requireReady:true};
    const health=(scope:string,ready:boolean)=>async (_:unknown, init?:RequestInit)=>{
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${key}`);
      expect(init?.redirect).toBe("error");
      return Response.json({ok:true,polling:true,pilot:true,lab:false,scope,ready});
    };
    const valid=health("infinia-3-production",true);
    await expect(checkCollector(valid,endpoint,true,false,opts)).resolves.toBeUndefined();
    await expect(checkCollector(health("infinia-3-staging",true),endpoint,true,false,opts)).rejects.toThrow();
    await expect(checkCollector(health("",true),endpoint,true,false,opts)).rejects.toThrow();
    await expect(checkCollector(health("infinia-3-production",false),endpoint,true,false,opts)).rejects.toThrow();
    await expect(checkCollector(valid,"https://other.invalid",true,false,opts)).rejects.toThrow();
    await expect(checkCollector(valid,endpoint,false,false,opts)).rejects.toThrow();
    vi.stubEnv("INFINIA_MERCHANT_KEY","");
    vi.stubEnv("PAYGATE_API_KEY","legacy".repeat(10));
    expect(paymentConfigured(getConfig())).toBe(false);
  });
  it("requires explicit non-pilot identity for production", async () => {
    const health = (pilot?:boolean) => async () => Response.json({ok:true, polling:true, lab:false, pilot});
    await expect(checkCollector(health(), "https://example.test", true)).rejects.toThrow();
    await expect(checkCollector(health(false), "https://example.test", true)).resolves.toBeUndefined();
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
