import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RouterProvider, createMemoryRouter } from "react-router";
import EventsPageClient from "@/features/events/EventsPageClient";
import type { SerializableEventListItem } from "@/server/public/events.server";

function event(id: number, upcoming = false): SerializableEventListItem {
  return {
    id: String(id),
    slug: `event-${id}`,
    title: `Workshop ${id}`,
    status: upcoming ? "published" : "completed",
    date: upcoming
      ? "2099-04-12T12:00:00Z"
      : `2025-01-${String(id).padStart(2, "0")}T12:00:00Z`,
    endDate: "",
    timeTbc: true,
    venue: "Hall",
    price: 0,
    description: "",
    bannerUrl: "",
    registrationOpen: upcoming,
    registrationMode: "internal",
    registrationStart: "",
    registrationDeadline: "",
    maxCapacity: 0,
    registeredCount: 0,
    waitlistReservedCount: 0,
    society: { id: "cs", slug: "cs", name: "Computer Society" },
  };
}
function render(
  search = "",
  initialEvents = Array.from({ length: 16 }, (_, i) => event(i + 1)),
) {
  const router = createMemoryRouter(
    [
      {
        path: "/events",
        element: createElement(EventsPageClient, {
          initialEvents,
          societies: [],
        }),
      },
    ],
    { initialEntries: [`/events${search}`] },
  );
  try {
    return renderToStaticMarkup(createElement(RouterProvider, { router }));
  } finally {
    router.dispose();
  }
}

describe("Events listing SSR", () => {
  it("links to the most recent programmes first and bounds the initial grid", () => {
    const html = render();
    expect(html).not.toContain('id="upcoming"');
    expect(html).toContain('aria-label="Search past events"');
    expect(html).toContain('aria-label="Filter by society"');
    expect(html).toContain("Show more");
    expect(html.indexOf('href="/events/event-16"')).toBeLessThan(
      html.indexOf('href="/events/event-15"'),
    );
    expect(html.match(/href="\/events\/event-/g)).toHaveLength(8);
  });
  it("honours view, search, society, year and expanded results in shared URLs", () => {
    const html = render(
      "?view=list&limit=16&society=Computer+Society&year=2025",
    );
    expect(html).toContain('class="ev-list"');
    expect(html.match(/href="\/events\/event-/g)).toHaveLength(16);
    expect(render("?q=workshop+14")).toContain('href="/events/event-14"');
    expect(render("?q=workshop+14")).not.toContain('href="/events/event-15"');
    expect(render("?year=2024")).toContain("Clear filters");
    expect(render("?society=Other")).toContain("Clear filters");
  });
  it("keeps the upcoming schedule visible even with an empty archive", () => {
    const html = render("?q=none", [event(1, true)]);
    expect(html).toContain('id="upcoming"');
    expect(html).toContain('href="/events/event-1"');
    expect(html).toContain("Registration open");
    expect(html).toContain("Time TBA");
    expect(html).toContain("Completed events will appear here.");
  });
});
