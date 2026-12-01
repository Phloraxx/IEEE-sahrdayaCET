import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("attendee cancellation and waitlist architecture", () => {

  it("surfaces the lifecycle through command clients instead of browser collection CRUD", () => {
    const myEventsClient = read("src/lib/data/my-events.client.ts");
    const publicClient = read("src/lib/data/public-client.ts");
    const myEventsPage = read("src/routes/my-events.tsx");
    expect(myEventsClient).toContain("/api/registrations/");
    expect(publicClient).toContain("/waitlist/join");
    expect(publicClient).toContain("/waitlist/leave");
    expect(myEventsPage).toContain("Request cancellation");
    expect(myEventsPage).toContain("Claim seat");
    expect(myEventsClient).not.toContain('collection("registration_cancellation_requests")');
    expect(publicClient).not.toContain('collection("event_waitlist")');
    expect(publicClient).not.toContain('collection("registrations")');
    expect(publicClient).toContain('/api/tickets/lookup');
  });

  it("keeps organizer policy changes in event setup without an approval gate", () => {
    const form = read("src/features/admin/events/event-form.tsx");
    for (const field of [
      "allowSelfCancellation", "selfCancellationUntil", "refundRequestUntil",
      "refundPolicy", "waitlistEnabled", "waitlistOfferMinutes",
    ]) {
      expect(form).toContain(field);
    }
    expect(form).toContain("Set a finite capacity before enabling the waitlist");
    expect(form).not.toContain("approval");
  });
});
