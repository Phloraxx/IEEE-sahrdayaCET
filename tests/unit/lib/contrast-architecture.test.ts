import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

/**
 * Computed-contrast guards for small text on fixed background registers.
 *
 * Ratios below were computed for the alpha-blended colour over its actual
 * background (WCAG relative luminance), not guessed from the class name:
 *
 * - `text-black/48` on the `#f4f2ed` page register blends to a 3.63:1
 *   ratio — below the 4.5:1 AA floor for small text. `/65` is 6.68:1.
 * - `text-white/15` (WIE event-year display text) on `#24152a` is 1.58:1,
 *   below even the 3:1 large-text floor. `/40` is 3.80:1 at display size.
 * - `text-white/45` (SustainX gallery counter) on the `#090a0d` photo
 *   overlay is 4.49:1 — just under the floor. `/65` is 8.43:1.
 *
 * Neighbouring alphas that pass were left alone: `text-black/55` is
 * 4.62:1 on `#f4f2ed`, and `text-slate-400` on `slate-950` is 7.87:1.
 */
describe("small-text contrast guards", () => {
  it("my-events small text clears AA on the paper register", () => {
    const source = read("src/routes/my-events.tsx");
    expect(source).not.toContain("text-black/48");
    expect(source).toContain("text-black/65");
  });

  it("WIE event-year display text clears the large-text floor", () => {
    const source = read("src/features/societies/wie/WIEActivitySection.tsx");
    expect(source).not.toContain("text-white/15");
    expect(source).toContain("text-white/40");
  });

  it("SustainX gallery counter clears AA on the photo overlay", () => {
    const source = read("src/components/events/SustainXEventStory.tsx");
    expect(source).not.toContain("text-white/45");
    expect(source).toContain("text-white/65");
  });
});
