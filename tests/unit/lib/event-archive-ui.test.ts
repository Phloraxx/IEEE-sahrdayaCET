import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const read = (relativePath: string) =>
  fs.readFileSync(path.join(process.cwd(), relativePath), "utf8");

describe("event programme UI", () => {
  it("opens with a compact upcoming schedule and a searchable, bounded past programme", () => {
    const source = read("src/features/events/EventsPageClient.tsx");
    const rail = read("src/components/events/FilterRail.tsx");

    expect(source).not.toContain("EventHeroSection");
    expect(source).not.toContain("function FeaturedEvent");
    expect(source).toContain("const WALL_PAGE_SIZE = 24");
    expect(source).toContain("const LIST_PAGE_SIZE = 10");
    expect(source).not.toContain("ArchiveFilter");
    expect(source).not.toContain("ARCHIVE_FILTERS");
    expect(source).toContain("const pastEvents = useMemo");
    expect(source).toContain("yearBuckets");
    expect(source).toContain("hasMore");
    expect(source).toContain("Show more");
    expect(rail).toContain("Search the programme");
    expect(rail).toContain("Filter by society");
    expect(rail).toContain("focus-visible:ring-2");
    expect(source).not.toContain("Programme index");
    expect(source).not.toContain("Past, present, next.");
    expect(source).not.toContain("InfiniaTeaserSection");

    const route = read("src/routes/events.tsx");
    expect(route).toContain("const appUrl = APP_URL;");
    expect(route).not.toContain('typeof window !== "undefined" ? window.location.origin : APP_URL');
  });

  it("opens real event pages directly and keeps them crawlable", () => {
    const client = read("src/features/events/EventsPageClient.tsx");
    const list = read("src/components/events/EventListSection.tsx");
    const card = read("src/components/events/AnnotatedEventCard.tsx");
    const detailRoute = read("src/routes/events.$slug.tsx");

    expect(client).not.toContain("EventDetailModal");
    expect(client).not.toContain("selectedEventId");
    expect(list).not.toContain("onSelectEvent: (event: ExtendedEvent) => void");
    expect(card).toContain("to={\`/events/\${event.slug}\`}");
    expect(card).not.toContain("e.preventDefault()");
    expect(card).not.toContain("onSelect(event)");

    expect(detailRoute).toContain("fetchEventBySlug");
    expect(detailRoute).toContain('rel="canonical"');
    expect(detailRoute).toContain('type="application/ld+json"');
    expect(detailRoute).toContain("Reserve your place");
    expect(detailRoute).toContain("eventArtwork ? (");
    expect(detailRoute).toContain("EventArtworkPreview");
    expect(detailRoute).toContain("stampInitials");
    expect(detailRoute).toContain('data-testid="event-programme-hero"');
  });

  it("uses a light responsive schedule with inline artwork and no duplicated preview rail", () => {
    const list = read("src/components/events/EventListSection.tsx");
    const card = read("src/components/events/AnnotatedEventCard.tsx");
    const styles = read("src/styles/events.css");
    const fallback = read("src/components/events/EventBannerFallback.tsx");
    const artworkPreview = read("src/components/events/EventArtworkPreview.tsx");
    const barrel = read("src/components/events/EventListSection.tsx");

    expect(barrel).not.toContain("EventHeroSection");
    expect(list).toContain("Programme / {year}");
    expect(list).toContain("Next transmission");
    expect(list).toContain('aria-live="polite"');
    expect(list).not.toContain("activeEventId");
    expect(list).not.toContain("Programme preview");
    expect(list).not.toContain("AnimatePresence");
    expect(list).not.toContain("aspect-[4/5]");
    expect(card).toContain("formatEventTime");
    expect(card).toContain("Time TBA");
    expect(card).toContain("EventArtworkPreview");
    expect(card).toContain("EventBannerFallback");
    expect(card).toContain("data-next");
    expect(card).toContain("Registration open");
    expect(card).toContain('aria-hidden="true"');
    expect(card).not.toContain("motion.span");
    expect(card).not.toContain("whileTap");
    expect(card).not.toContain("animateEntrance");
    expect(card).not.toContain("onActivate");
    expect(styles).not.toContain("event-programme-hero");
    expect(styles).not.toContain("event-programme-grid");
    expect(styles).toContain("event-signal-pulse");
    expect(styles).toContain('--font-sans: "Geist Variable"');
    expect(styles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(fallback).toContain("SOCIETY_COLORS");
    expect(fallback).not.toContain("bg-linear-to-br");
    expect(artworkPreview).toContain("object-contain");
    expect(artworkPreview).toContain("blur-2xl");
    expect(artworkPreview).toContain("onError");
  });

  it("enforces accessible controls, a horizontal mobile year rail, and the events type system", () => {
    const rail = read("src/components/events/FilterRail.tsx");
    const note = read("src/components/events/FieldNote.tsx");
    const cover = read("src/components/events/EventsCover.tsx");
    const chapter = read("src/components/events/YearChapter.tsx");
    const client = read("src/features/events/EventsPageClient.tsx");
    const strip = read("src/components/SocietyStrip.tsx");
    const home = read("src/components/home/NowAtSahrdaya.tsx");
    const route = read("src/routes/events.tsx");
    const styles = read("src/styles/events.css");

    expect(rail).toContain('aria-label="Search past events"');
    expect(rail).toContain('aria-label="Filter by society"');
    expect(rail).toContain("overflow-x-auto no-scrollbar");
    expect(rail).toContain("md:sticky");
    expect(rail).toContain("min-h-11");

    expect(note).not.toContain("Noted by hand");
    expect(note).not.toContain("text-[8px]");
    expect(note).not.toContain("Caveat");
    expect(cover).toContain("Open the wall");
    expect(cover).not.toContain("Caveat");
    expect(client).toContain("font-pixel");
    expect(chapter).not.toContain("Caveat");
    expect(client).not.toContain("Caveat");

    // The cover is a photograph, not a tint plate, and the page is white.
    expect(cover).not.toContain("mix-blend");
    expect(cover).not.toContain("clip-path");
    expect(styles).not.toContain("--ev-cream");
    expect(styles).not.toContain("--ev-paper");
    expect(client).not.toContain("--ev-cream");

    // The old home page's moving society marquee is restored and shared with
    // the events cover; it is a display strip, not an archive filter.
    expect(strip).toContain('aria-label="Branch societies"');
    expect(strip).toContain("society-marquee-track");
    expect(strip).toContain("ieee-student-branch");
    expect(strip).toContain("grayscale");
    expect(home).toContain("<SocietyStrip societies={societies}");
    expect(route).toContain('fetchSocietiesFor("events")');
  });
});
