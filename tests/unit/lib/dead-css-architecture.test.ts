import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

/**
 * Dead-CSS guard for `src/features/globals.css`.
 *
 * Each class below was verified unused by searching the whole
 * `src/` + `tests/` + `scripts/` tree: the name occurred only at its own
 * definition. Two of them were also broken — `.animate-marquee` and
 * `.live-dot` referenced `@keyframes marquee` / `live-pulse` that were
 * never defined anywhere. Their exclusive keyframes went with them.
 *
 * The `@theme` ieee palette tokens were deliberately NOT removed: they
 * were unused as utilities too, but docs/design.md publishes them as the
 * state palette (`--color-ieee-success` etc.), so dropping them is a
 * design-doc decision, not a cleanup.
 */
describe("globals.css carries no verified-dead utility classes", () => {
  const css = read("src/features/globals.css");

  it.each([
    ".animate-marquee",
    ".animate-marquee-images",
    ".animate-marquee-text",
    ".animate-cell-ripple",
    ".ieee-floating-character",
    ".ieee-floating-character-svg",
    ".live-dot",
    ".trend-up",
    ".trend-down",
    ".animate-vh-beat-in",
    ".animate-vh-slide-in-right",
    ".stagger-cards",
    ".vh-pill",
  ])("does not define %s", (className) => {
    expect(css).not.toContain(className);
  });

  it("keeps the society marquee and used vh entrances", () => {
    expect(css).toContain(".society-marquee-track");
    expect(css).toContain(".animate-vh-fade-in");
    expect(css).toContain(".animate-vh-pop-in");
    expect(css).toContain("@keyframes vh-fade-in");
    expect(css).toContain("@keyframes vh-pop-in");
  });
});
