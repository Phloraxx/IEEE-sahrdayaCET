import { workshopSeats } from "../../src/server/festival/lineup.server";
import { describe, it, expect } from "vitest";
import { findVenues, venues, venueUrl } from "@/features/infinia/venues";
import { localDay, launch } from "@/lib/festival";

describe("INFINIA 3.0 guide", () => {
  it("resolves only directory landmarks, not undocumented marker numbers", () => {
    expect(venues.map((v) => v.id)).toEqual([1, 2, 3, 4, 5, 10]);
    expect(findVenues("6")).toHaveLength(0);
    for (const v of venues)
      expect(venueUrl(v.name)).toBe(`/infinia#block-${v.id}`);
  });
  it("leaves ambiguous rooms for the student to confirm", () => {
    expect(findVenues("1216")).toHaveLength(2);
    expect(venueUrl("1217")).toBe("/infinia#campus");
    expect(venueUrl("Library")).toBe("/infinia#block-4");
    expect(venueUrl("Knowledge Centre • Multimedia Hall")).toBe(
      "/infinia#block-4",
    );
    expect(venueUrl("3207")).toBe("/infinia#block-5");
  });
  it("uses the IST calendar boundary without setting an opening hour", () => {
    expect(localDay("2026-12-29T18:29:59Z")).not.toBe("2026-12-30");
    expect(localDay("2026-12-29T18:30:00Z")).toBe("2026-12-30");
    expect(launch.workshops * workshopSeats).toBe(300);
  });
});
