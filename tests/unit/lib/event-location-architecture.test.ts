import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("event location and private access architecture", () => {

  it("never includes private join data in the public event projection", () => {
    const publicEvents = read("src/server/public/events.server.ts");
    const repo = read("src/server/public/repo.server.ts");
    const detail = read("src/routes/events.$slug.tsx");
    // Phase 1: the projection is an explicit column list in the repo.
    expect(repo).toContain("e.timezone, e.attendance_mode, e.location_address");
    expect(publicEvents).not.toContain("virtualJoinUrl");
    expect(publicEvents).not.toContain("joinInstructions");
    // The private-details table is never joined into the public event query.
    expect(repo).not.toContain("event_private_details");
    expect(detail).toContain("Private meeting URLs are intentionally excluded from public event data");
    expect(detail).toContain("url: canonicalUrl");
  });

  it("keeps the event editor explicit about public and private links", () => {
    const form = read("src/features/admin/events/event-form.tsx");
    expect(form).toContain("Public supporting link");
    expect(form).toContain("Private attendee access");
    expect(form).toContain("Never put a private meeting URL");
    expect(form).toContain("Asia/Kolkata");
    // Public and private data leave the editor separately: the row payload is
    // posted by the form, and the private block only when it was touched.
    expect(form).toContain('body.set("payload"');
    expect(form).toContain('body.set("privateDetails"');
    expect(form).toContain("if (isEdit && privateDirty)");
    // And the server writes it through the one command that owns the split.
    const server = read("src/server/admin/events.ts");
    expect(server).toContain("savePrivateDetails(actor, eventId, input.privateDetails)");
    expect(server).not.toMatch(/public.*virtualJoinUrl/);
  });
});
