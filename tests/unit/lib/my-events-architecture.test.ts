import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("My Events architecture", () => {
  it("keeps browser data access behind the projection endpoint", () => {
    const client = read("src/lib/data/my-events.client.ts");
    const page = read("src/routes/my-events.tsx");
    expect(client).toContain('client.send("/api/my-events"');
    expect(client).not.toContain('collection("registrations")');
    expect(client).not.toContain('collection("attendance_records")');
    expect(client).not.toContain('collection("certificates")');
    expect(page).not.toContain('collection("registrations")');
    expect(page).not.toContain('collection("attendance_records")');
    expect(page).not.toContain('collection("certificates")');
  });

  it("makes attendee continuity reachable from navigation and ticket surfaces", () => {
    const routes = read("src/routes.ts");
    const nav = read("src/components/Navbar.tsx");
    const ticket = read("src/features/ticket/TicketPage.tsx");
    expect(routes).toContain('route("my-events", "routes/my-events.tsx")');
    expect(routes).toContain('route("events/:slug/calendar.ics"');
    expect(nav).toContain("My Events");
    expect(ticket).toContain('to="/my-events"');
    expect(ticket).toContain("calendar.ics");
    expect(ticket).toContain("!event.isArchived");
  });
});
