import { useEffect, useMemo } from "react";
import { useRevalidator, useSearchParams } from "react-router";
import "@/styles/events.css";
import { EventFilms, Pictures } from './EventMedia';
import { resolveEventArtwork } from '@/lib/event-artwork';
import './programme.css';
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { EventRow } from "@/components/events/AnnotatedEventCard";
import { FilterRail, type ProgrammeView } from "@/components/events/FilterRail";
import { PosterWall, type PosterGroup } from "@/components/events/PosterWall";
import { EventsCover } from "@/components/events/EventsCover";
import { CalendarSection } from "@/components/events/CalendarSection";
import type { SocietyStripItem } from "@/components/SocietyStrip";
import type { ExtendedEvent } from "@/types";
import type { SerializableEventListItem } from "@/server/public/events.server";
import { isPastEvent } from "@/lib/event-lifecycle";
import { formatMonthYear, formatYear } from "@/lib/dates";

const WALL_PAGE_SIZE = 24;
const LIST_PAGE_SIZE = 10;
const ALL_YEARS = "All years";
const ALL_SOCIETIES = "All societies";

interface EventsPageClientProps {
  initialEvents: SerializableEventListItem[];
  societies: SocietyStripItem[];
}

export default function EventsPageClient({ initialEvents, societies }: EventsPageClientProps) {
  const revalidator = useRevalidator();
  const [searchParams, setSearchParams] = useSearchParams();

  const search = searchParams.get("q") || "";
  const society = searchParams.get("society") || ALL_SOCIETIES;
  const year = searchParams.get("year") || ALL_YEARS;
  const view: ProgrammeView = searchParams.get("view") === "list" ? "list" : "wall";
  const pageSize = view === "wall" ? WALL_PAGE_SIZE : LIST_PAGE_SIZE;

  useEffect(() => {
    const refreshLifecycle = () => {
      if (document.visibilityState === "visible") void revalidator.revalidate();
    };
    const intervalId = window.setInterval(refreshLifecycle, 60_000);
    document.addEventListener("visibilitychange", refreshLifecycle);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", refreshLifecycle);
    };
  }, [revalidator]);

  const extendedEvents: ExtendedEvent[] = useMemo(
    // The listing projection is a structural subset of `ExtendedEvent`
    // (optional society, no detail-only fields); the components only read
    // the fields the projection actually carries.
    () => initialEvents.map((event) => ({ ...event, about: event.description || "Join us for this IEEE Sahrdaya event." })) as unknown as ExtendedEvent[],
    [initialEvents],
  );

  const upcomingEvents = useMemo(() => {
    const now = Date.now();
    return extendedEvents
      .filter((event) => !isPastEvent(event, now))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [extendedEvents]);

  const pastEvents = useMemo(() => {
    const now = Date.now();
    return extendedEvents
      .filter((event) => isPastEvent(event, now))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [extendedEvents]);

  const societyOptions = useMemo(() => {
    const names = new Set<string>();
    for (const event of pastEvents) {
      const name = typeof event.society === "object" ? event.society.name?.trim() : "";
      if (name) names.add(name);
    }
    /* The strip and this filter must agree on who is in the branch: a society
       with no events yet is still a filter option, and it lands on the empty
       state rather than disappearing. */
    for (const society of societies) names.add(society.name);
    return [ALL_SOCIETIES, ...Array.from(names).sort((a, b) => a.localeCompare(b))];
  }, [pastEvents, societies]);

  const yearOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const event of pastEvents) {
      const key = formatYear(event.date);
      if (!key) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [
      { value: ALL_YEARS, count: pastEvents.length },
      ...Array.from(counts.entries())
        .sort((a, b) => Number(b[0]) - Number(a[0]))
        .map(([value, count]) => ({ value, count })),
    ];
  }, [pastEvents]);

  const filteredEvents = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return pastEvents.filter((event) => {
      const societyName = typeof event.society === "object" ? event.society.name : "";
      const matchesYear = year === ALL_YEARS || formatYear(event.date) === year;
      const matchesSociety = society === ALL_SOCIETIES || societyName === society;
      const matchesSearch =
        !needle ||
        [event.title, event.description, event.venue, societyName]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(needle));
      return matchesYear && matchesSociety && matchesSearch;
    });
  }, [pastEvents, search, society, year]);

  const illustrated = useMemo(() => filteredEvents.filter(event => resolveEventArtwork(event)), [filteredEvents]);
  const results = view === 'wall' ? illustrated : filteredEvents;
  const isAllYears = year === ALL_YEARS;

  /* Every year keeps a chapter on the page: with "All years" active we cap each
     year instead of the total, so 2025–2023 are reachable without paging. */
  const yearBuckets = useMemo(() => {
    const buckets = new Map<string, ExtendedEvent[]>();
    for (const event of results) {
      const key = formatYear(event.date);
      const list = buckets.get(key);
      if (list) list.push(event);
      else buckets.set(key, [event]);
    }
    return Array.from(buckets.entries()).sort((a, b) => Number(b[0]) - Number(a[0]));
  }, [results]);

  const requestedLimit = Number(searchParams.get("limit")) || 0;
  const perYearCap = Math.max(8, requestedLimit || 8);
  const totalCap = Math.max(pageSize, requestedLimit || pageSize);

  const visibleEvents = isAllYears
    ? yearBuckets.flatMap(([, list]) => list.slice(0, perYearCap))
    : results.slice(0, totalCap);

  const hasMore = isAllYears
    ? yearBuckets.some(([, list]) => list.length > perYearCap)
    : visibleEvents.length < results.length;

  const nextLimit = isAllYears ? perYearCap + 8 : totalCap + pageSize;

  const wallGroups = useMemo<PosterGroup[]>(() => {
    const groups: PosterGroup[] = [];
    for (const event of visibleEvents) {
      const key = formatYear(event.date);
      const last = groups[groups.length - 1];
      if (last && last.year === key) last.events.push(event);
      else groups.push({ year: key, events: [event] });
    }
    return groups;
  }, [visibleEvents]);

  const listGroups = useMemo(() => {
    const groups: Array<{ label: string; events: ExtendedEvent[] }> = [];
    for (const event of visibleEvents) {
      const label = formatMonthYear(event.date);
      const last = groups[groups.length - 1];
      if (last && last.label === label) last.events.push(event);
      else groups.push({ label, events: [event] });
    }
    return groups;
  }, [visibleEvents]);

  const setParam = (key: string, value: string) => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value && value !== ALL_YEARS && value !== ALL_SOCIETIES) next.set(key, value);
        else next.delete(key);
        if (key !== "limit") next.delete("limit");
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  };

  const resetFilters = () => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete("q");
        next.delete("society");
        next.delete("year");
        next.delete("limit");
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  };

  const hasFilters = Boolean(search) || society !== ALL_SOCIETIES || year !== ALL_YEARS;
  const currentYear = formatYear(new Date().toISOString());
  const lastEvent = pastEvents[0] ?? null;

  return (
    <main className="events-page min-h-screen overflow-x-clip bg-[var(--ev-white)] text-[var(--ev-deep)] selection:bg-[var(--ev-blue)] selection:text-[var(--ev-white)]">
      <Navbar />

      <EventsCover />
      <div className="programme-body">
      {upcomingEvents.length > 0 && <CalendarSection upcoming={upcomingEvents} lastEvent={lastEvent} year={currentYear} />}
      <EventFilms />
      {!upcomingEvents.length && <section className="programme-part programme-updates" id="on-the-calendar"><div><h2>Coming up</h2><p>No upcoming dates announced yet.</p></div><a href="https://www.instagram.com/ieeesahrdaya/">Follow for updates ↗</a></section>}
      <Pictures />
      <section id="event-archive" className="programme-part scroll-mt-24 pb-24">
        <div id="programme-wall" className="scroll-mt-28">
          <h2>Event archive</h2>
          <FilterRail
            years={yearOptions}
            activeYear={year}
            onYear={(value) => setParam("year", value)}
            societies={societyOptions}
            activeSociety={society}
            onSociety={(value) => setParam("society", value)}
            search={search}
            onSearch={(value) => setParam("q", value)}
            view={view}
            onView={(value) => setParam("view", value === "wall" ? "" : value)}
            resultCount={results.length}
            hasFilters={hasFilters}
            onReset={resetFilters}
          />

          <div className="mt-10">
            {view === "wall" ? (
              <PosterWall
                groups={wallGroups}
                emptyTitle={pastEvents.length === 0 ? "The wall is still blank" : "No posters match that"}
                emptyMessage={
                  pastEvents.length === 0
                    ? "Completed events will appear here."
                    : filteredEvents.length ? "Switch to All events to see entries without artwork." : "Try another year, society or search."
                }
                onReset={pastEvents.length > 0 ? resetFilters : undefined}
              />
            ) : listGroups.length > 0 ? (
              <div className="space-y-10 md:space-y-12">
                {listGroups.map((group) => (
                  <section key={group.label} className="grid gap-4 md:grid-cols-[190px_minmax(0,1fr)] md:gap-8">
                    <div className="lg:sticky lg:top-48 lg:self-start">
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-black/65">Archive / month</div>
                      <h3 className="mt-2 text-2xl font-semibold leading-none tracking-[-0.05em] text-[var(--ev-deep)] sm:text-3xl">{group.label}</h3>
                      <div className="mt-3 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--ev-blue)]">
                        {String(group.events.length).padStart(2, "0")} listed
                      </div>
                    </div>
                    <div className="border-b border-[var(--ev-line)]">
                      {group.events.map((event) => (
                        <EventRow key={event.id} event={event} />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <div className="grid min-h-56 place-items-center border-y border-[var(--ev-line)] px-4 py-8 text-center">
                <div>
                  <h3 className="text-xl font-semibold text-[var(--ev-deep)]">{pastEvents.length === 0 ? "The event archive is growing" : "No past events match your filters"}</h3>
                  <p className="mt-2 text-sm text-black/65">
                    {pastEvents.length === 0 ? "Completed programmes will appear here." : "Try another keyword or choose a different society."}
                  </p>
                  {pastEvents.length > 0 ? (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="mt-3 inline-flex min-h-11 items-center px-3 text-xs font-bold uppercase tracking-[0.1em] text-[var(--ev-blue)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ev-blue)]"
                    >
                      Reset filters
                    </button>
                  ) : null}
                </div>
              </div>
            )}
          </div>

          {hasMore ? (
            <div className="mt-12 flex justify-center">
              <button
                type="button"
                onClick={() => setParam("limit", String(nextLimit))}
                className="inline-flex min-h-11 items-center rounded-full bg-[var(--ev-wash)] px-6 text-xs font-bold uppercase tracking-[0.1em] text-[var(--ev-deep)] shadow-[0_2px_12px_rgba(6,48,76,0.06)] ring-1 ring-[var(--ev-line-strong)] transition-colors hover:text-[var(--ev-blue)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ev-blue)]"
              >
                {isAllYears ? "Show more from every year" : `Show more ${view === "wall" ? "posters" : "events"}`}
              </button>
            </div>
          ) : null}

        </div>
      </section>
      </div>
      <Footer />
    </main>
  );
}
