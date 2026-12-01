export interface YearOpener {
  src: string;
  caption: string;
  /** Vertical focal point for the band crop, 0 = top, 1 = bottom. */
  position: number;
}

/**
 * Each year opens with a real photograph from that year's flagship, cropped
 * into a wide band. The focal point is chosen per photo so faces survive the
 * crop, and the caption always names the event the photo came from.
 *
 * Only landscape frames belong here. At `lg` the band is 3.7:1, so a portrait
 * shot keeps roughly a sixth of its height: given the 2026 speaker portrait it
 * showed a chin, then a forehead with the mouth under the caption. The hall
 * photograph from the same event opens the year instead.
 */
export const YEAR_OPENERS: Record<string, YearOpener> = {
  "2026": { src: "/media/sustainx/sustainx-live-02.webp", caption: "SustainX · the hall", position: 0.5 },
  "2025": { src: "/media/flagships/infinia-2025-community.webp", caption: "Infinia 2025 · the hall", position: 0.5 },
  "2024": { src: "/media/flagships/infinia-2024-community.webp", caption: "Infinia 2024 · community", position: 0.5 },
  "2023": { src: "/media/flagships/altair-2023-audience.webp", caption: "Altair 2023 · the room", position: 0.5 },
};
