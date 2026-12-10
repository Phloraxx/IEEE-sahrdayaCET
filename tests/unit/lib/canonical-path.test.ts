import { describe, expect, it } from "vitest";
import { canonicalRedirectPath } from "@/lib/canonical-path.mjs";

/**
 * Pins the behaviour that used to be duplicated in server.mjs and
 * src/root.tsx (and drifted three times: #309/#312/#313). One module now
 * serves both, so these cases are the contract for every edge both copies
 * handled: known first segments, .data, file-looking paths, the /_/ probe
 * exemption, case, and trailing-slash stripping.
 */
describe("canonicalRedirectPath", () => {
  it("lowercases a known first segment and strips the trailing slash", () => {
    expect(canonicalRedirectPath("/Events/")).toBe("/events");
    expect(canonicalRedirectPath("/About")).toBe("/about");
    expect(canonicalRedirectPath("/EVENTS")).toBe("/events");
  });

  it("preserves dynamic segments verbatim", () => {
    expect(canonicalRedirectPath("/Events/My-Slug/")).toBe("/events/My-Slug");
    expect(canonicalRedirectPath("/Societies/WIE")).toBe("/societies/wie");
    expect(canonicalRedirectPath("/Flagships/INFINIA2025")).toBe("/flagships/infinia2025");
  });

  it("returns null when already canonical", () => {
    expect(canonicalRedirectPath("/events")).toBeNull();
    expect(canonicalRedirectPath("/events/my-slug")).toBeNull();
    expect(canonicalRedirectPath("/")).toBeNull();
    expect(canonicalRedirectPath("/societies/wie")).toBeNull();
  });

  it("strips a trailing slash even for an unknown first segment", () => {
    expect(canonicalRedirectPath("/Unknown/")).toBe("/Unknown");
  });

  it("exempts the exact /_/ probe canary, trailing slash included", () => {
    expect(canonicalRedirectPath("/_/")).toBeNull();
  });

  it("exempts /api/, /files/ and /auth/ prefixes", () => {
    expect(canonicalRedirectPath("/api/Foo/")).toBeNull();
    expect(canonicalRedirectPath("/files/Events/photo.jpg")).toBeNull();
    expect(canonicalRedirectPath("/auth/Google")).toBeNull();
  });

  it("exempts file-looking paths (a dot in the last segment)", () => {
    expect(canonicalRedirectPath("/Events/photo.jpg")).toBeNull();
    expect(canonicalRedirectPath("/Events/archive.tar.gz")).toBeNull();
  });

  it("still canonicalises when only an earlier segment contains a dot", () => {
    expect(canonicalRedirectPath("/Events/v1.2/page")).toBe("/events/v1.2/page");
  });

  it("preserves the .data suffix on data requests", () => {
    expect(canonicalRedirectPath("/Events.data")).toBe("/events.data");
    expect(canonicalRedirectPath("/events.data")).toBeNull();
    expect(canonicalRedirectPath("/Events/My-Slug.data")).toBe("/events/My-Slug.data");
  });
});
