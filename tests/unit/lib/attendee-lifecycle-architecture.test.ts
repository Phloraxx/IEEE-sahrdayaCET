import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("attendee cancellation and waitlist architecture", () => {
  it("runs lifecycle commands as route intents, not browser collection CRUD", () => {
    const myEventsPage = read("src/routes/my-events.tsx");
    const registerRoute = read("src/routes/register.$eventId.tsx");
    const slugRoute = read("src/routes/events.$slug.tsx");
    expect(myEventsPage).toContain('intent: "cancel"');
    expect(registerRoute).toContain('intent === "waitlist-join"');
    expect(registerRoute).toContain('intent === "waitlist-leave"');
    expect(slugRoute).toContain('body.set("intent", "waitlist-join")');
    expect(slugRoute).toContain('body.set("intent", "waitlist-leave")');
    for (const source of [myEventsPage, registerRoute, slugRoute]) {
      expect(source).not.toContain('records("registration_cancellation_requests")');
      expect(source).not.toContain('records("event_waitlist")');
      expect(source).not.toContain('records("registrations")');
      expect(source).not.toContain("/api/tickets/lookup");
    }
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
