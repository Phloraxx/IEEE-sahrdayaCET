import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The certificate registry is server-read.
 *
 * It used to be a browser client calling `/api/certificates/registry`; the page
 * now asks the registry module directly through its loader. This pins the
 * architecture: no client module, no fetch, and the scoping lives in the module
 * that owns the query rather than in the page.
 */
describe("certificate registry architecture", () => {
  const page = readFileSync(resolve(process.cwd(), "src/routes/admin.events.certificates.tsx"), "utf8");
  const registry = readFileSync(resolve(process.cwd(), "src/server/certificates/registry.ts"), "utf8");

  it("reads through the server module, not a browser client", () => {
    expect(page).toContain('from "@/server/certificates/registry"');
    expect(page).not.toMatch(/@\/lib\/data\//);
    expect(page).not.toContain("fetch(");
  });

  it("scopes the registry query inside SQL", () => {
    expect(registry).toContain("accessibleEventIds");
    expect(registry).toMatch(/event_id IN \(/);
  });
});
