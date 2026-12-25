import { describe, expect, it } from "vitest";
import { loader } from "@/routes/retired-articles";
import { meta } from "@/routes/infinia";
import markup from "@/features/infinia/festival.html?raw";

describe("festival search", () => {
  it("announces the two festival dates without inventing times or offers", () => {
    const tags = meta();
    expect(tags).toContainEqual({ title: expect.stringContaining("INFINIA 3.0") });
    expect(tags).toContainEqual({ "script:ld+json": expect.objectContaining({
      "@type":"Event", startDate:"2027-01-16", endDate:"2027-01-17"
    })});
    expect(JSON.stringify(tags)).not.toContain('"offers"');
    expect(markup + JSON.stringify(tags)).not.toMatch(/30 Dec|2026-12-30|₹1,?600/);
    expect(markup).toContain("Explore the fest");
    expect(markup).toContain('<h1 aria-label="INFINIA 3.0');
    expect(JSON.stringify(tags)).not.toMatch(/infinia\/20\d{2}/);
    expect(markup.match(/<a href="\/infinia\/20[^<]+<\/a>/g)).toEqual([
      '<a href="/infinia/2025">Explore INFINIA 2.0</a>',
    ]);
  });

  it.each([
    ["how-to-become-a-member-of-ieee-for-all-the-socities", "/about#membership"],
    ["what-is-ieee-history-or-future-of-ieee-sahrdaya-sb", "/about"],
    ["achievements-and-highlights-of-ieee", "/about#highlights"],
    ["event-recap-techx-infinia-2024-where-imagination-meets-technology", "/infinia/2024"],
  ])("preserves the destination of %s", (slug, destination) => {
    const response = loader({ params: { slug } });
    expect(response.status).toBe(301);
    expect(response.headers.get("Location")).toBe(destination);
  });

  it("does not redirect unrelated URLs", () => {
    expect(() => loader({ params: { slug: "unknown" } })).toThrow(expect.objectContaining({ status: 404 }));
  });
});
