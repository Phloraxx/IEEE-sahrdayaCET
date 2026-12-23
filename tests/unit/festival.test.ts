import { describe, it, expect } from "vitest";
import {
  explore,
  festivalAction,
  instant,
  istInput,
  modes,
  timeline,
  type Campaign,
} from "@/lib/festival";
import { validateProviderPayment } from "@/server/payments/paygate";
import { isProviderPollDue } from "@/server/payments/reconcile";

describe("INFINIA release", () => {
  it("treats local time as IST, rejects rollover and expires overrides exactly", () => {
    const at = instant("2030-01-01T00:10")!;
    expect(at).toBe("2029-12-31T18:40:00.000Z");
    expect(istInput(at)).toBe("2030-01-01T00:10");
    expect(instant("2030-02-29T12:00")).toBeNull();
    const schedule = [{ at, mode: "live" as const }];
    expect(timeline(schedule, null, null, Date.parse(at) - 1)).toEqual({
      mode: "teaser",
      next: at,
    });
    expect(
      timeline(schedule, "announcement", at, Date.parse(at) - 1).mode,
    ).toBe("announcement");
    expect(timeline(schedule, "announcement", at, Date.parse(at)).mode).toBe(
      "live",
    );
  });
  for (const mode of modes)
    it(`preserves participant access in ${mode}`, () => {
      for (const open of [false, true])
        for (const full of [true, false])
          for (const waitlist of [true, false]) {
            const c: Campaign = {
              eventId: "example",
              open,
              full,
              mode,
              waitlist,
            };
            const act = (p: Parameters<typeof festivalAction>[1]) =>
              festivalAction(c, p);
            expect(act({ admitted: true }).href).toBe("/my-infinia");
            expect(act({ admitted: true }).label === "Show my ticket").toBe(
              mode === "live",
            );
            expect(
              act({ admitted: true, certificate: true }).label ===
                "View certificates",
            ).toBe(mode === "archived" || mode === "post-event");
            expect(act({ pending: true, uncertain: true }).label).toContain(
              "Do not pay twice",
            );
            expect(act({ pending: true }).label).toBe("Complete payment");
            expect(act({ invalid: true }).label).toContain("support");
            expect(act({ waiting: true }).label).toContain("waitlist status");
            expect(act({ offered: true }).href).toBe(
              open && waitlist ? "/register/example" : "/my-infinia",
            );
            expect(act({ restricted: true })).toEqual(explore);
            if (!open) expect(act({ draft: true })).toEqual(explore);
            else if (!full)
              expect(act({ draft: true }).label).toBe("Continue registration");
            else
              expect(act({}).label).toContain(
                waitlist ? "Join waitlist" : "Sold out",
              );
          }
    });
  it("accepts 594 and only 594 PayGate fingerprints", () => {
    let valid = 0;
    for (let d = -1; d <= 601; d++) {
      const result = validateProviderPayment(
        {
          id: "fixture",
          status: "pending",
          requested_amount: "500.00",
          payable_amount: ((50000 + d) / 100).toFixed(2),
        },
        500,
      );
      expect(result.ok).toBe(d > 0 && d < 600 && d % 100 !== 0);
      if (result.ok) valid++;
    }
    expect(valid).toBe(594);
  });
  it("first read for a 15-minute session with 600s grace is immediately due", () => {
    const nowMs = Date.UTC(2030, 1, 1);
    const due = (seconds: number) =>
      isProviderPollDue({
        nowMs,
        paymentData: {
          expiresAt: new Date(nowMs + seconds * 1000).toISOString(),
        },
        graceSeconds: 600,
      });
    expect(due(900)).toBe(true);
    expect(due(1200)).toBe(true);
    expect(due(1201)).toBe(false);
  });
});
