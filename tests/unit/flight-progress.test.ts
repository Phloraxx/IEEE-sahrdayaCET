import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearFlightProgress,
  flightProgressKey,
} from "@/lib/registration-memory";
import { loadFlightProgress, saveFlightProgress } from "@/lib/flight-progress";

const input = {
  name: "Nila",
  phone: "9000000000",
  college: "Sahrdaya",
  programmeCode: "OTHER" as const,
  branch: "Music",
  semester: "S1",
  workshop: "moon",
  ieeeMembershipId: "12345678",
  referral: "STAR",
  customFields: { meal: "veg" },
  step: 4,
  revision: "one",
};
const booking = {
  revision: "one",
  deferred: false,
  choices: [{ session_id: "moon", availability: "Filling fast" }],
};
const read = () => loadFlightProgress("a", "fest", booking);

describe("INFINIA browser progress", () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      get length() {
        return data.size;
      },
      key: (i: number) => [...data.keys()][i],
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  it("remembers editable values, not consent, prices or payment state", () => {
    const fields = { ...input, acceptedTerms: true, price: 0, token: "ignore" };
    saveFlightProgress("a", "fest", fields);
    expect(read()).toEqual({ ...input, updatedAt: expect.any(Number) });
    expect(localStorage.getItem(flightProgressKey("a", "fest"))).not.toMatch(
      /acceptedTerms|price|token/,
    );
  });
  it("isolates accounts and events, including when clearing on logout", () => {
    saveFlightProgress("a", "fest", input);
    expect(loadFlightProgress("a", "other", booking)).toBeNull();
    expect(loadFlightProgress("a:b", "fest", booking)).toBeNull();
    saveFlightProgress("a:b", "fest", input);
    saveFlightProgress("a", "other", input);
    clearFlightProgress("a", "other");
    expect(read()?.step).toBe(4);
    clearFlightProgress("a");
    expect(read()).toBeNull();
    expect(loadFlightProgress("a:b", "fest", booking)?.name).toBe(input.name);
  });
  it("rechecks availability and invalidates stale review steps", () => {
    saveFlightProgress("a", "fest", input);
    const full = {
      ...booking,
      choices: [{ ...booking.choices[0]!, availability: "Full" }],
    };
    expect(loadFlightProgress("a", "fest", full)).toMatchObject({
      workshop: "",
      step: 2,
    });
    expect(
      loadFlightProgress("a", "fest", { ...booking, revision: "two" }),
    ).toMatchObject({
      workshop: "",
      step: 0,
      customFields: {},
      phone: input.phone,
    });
  });
  it("expires after a week and tolerates blocked or malformed storage", () => {
    vi.useFakeTimers();
    saveFlightProgress("a", "fest", input);
    vi.advanceTimersByTime(7 * 86400000);
    expect(read()).toBeNull();
    expect(localStorage.length).toBe(0);
    localStorage.setItem(flightProgressKey("a", "fest"), "{");
    expect(read()).toBeNull();
    vi.stubGlobal("localStorage", undefined);
    expect(() => saveFlightProgress("a", "fest", input)).not.toThrow();
    expect(read()).toBeNull();
  });
});
