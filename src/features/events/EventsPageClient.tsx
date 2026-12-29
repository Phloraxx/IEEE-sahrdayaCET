import { useEffect, useRef, useState } from "react";
import { Link, useRevalidator, useSearchParams } from "react-router";
import {
  ArrowDown,
  ArrowUpRight,
  LayoutGrid,
  List,
  Search,
  X,
  CalendarDays,
  Users,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Footer from "@/components/Footer";
import type { SerializableEventListItem as EventItem } from "@/server/public/events.server";
import type { SocietyStripItem } from "@/components/SocietyStrip";
import {
  formatDay,
  formatMonthYear,
  formatYear,
  formatEventTime,
} from "@/lib/dates";
import { isPastEvent } from "@/lib/event-lifecycle";
import { resolveEventArtwork } from "@/lib/event-artwork";
import { HeroTitle } from "./HeroTitle";
import { Poster } from "./Poster";
import { Signal } from "./Signal";
import { FieldNotes } from "./FieldNotes";
import "./signal.css";
import { useReveals } from "./useReveals";

// Adapted from Magic UI's Interactive Hover Button, with a native anchor
// so the next section is reachable even before hydration.
function Explore({ upcoming }: { upcoming: boolean }) {
  return (
    <Button asChild className="ev-explore">
      <a href={upcoming ? "#upcoming" : "#archive"}>
        <i aria-hidden="true" />
        <span>Explore events</span>
        <span aria-hidden="true">
          Explore events <ArrowDown />
        </span>
      </a>
    </Button>
  );
}

function Entry({
  event,
  upcoming = false,
}: {
  event: EventItem;
  upcoming?: boolean;
}) {
  const art = resolveEventArtwork(event);

  return (
    <Link viewTransition className="ev-entry" to={`/events/${event.slug}`}>
      <Poster
        src={art?.src}
        label={event.society?.slug.toUpperCase() || "IEEE"}
      />
      <time dateTime={event.date}>
        {formatDay(event.date)} {formatMonthYear(event.date)}
        {upcoming && (
          <>
            <br />
            {event.timeTbc ? "Time TBA" : formatEventTime(event.date)}
          </>
        )}
      </time>
      <h3>{event.title}</h3>
      <p>
        {event.society?.name || "IEEE Student Branch"}
        {upcoming && event.venue && ` · ${event.venue}`}
      </p>
      {upcoming && event.registrationOpen && <strong>Registration open</strong>}
      <ArrowUpRight aria-hidden="true" />
    </Link>
  );
}

function Archive({
  past,
  societies,
}: {
  past: EventItem[];
  societies: SocietyStripItem[];
}) {
  const [params, setParams] = useSearchParams();
  // Keep the text field synchronous. A router navigation may finish several
  // keystrokes later, so it must never drive the input while typing.
  const [query, setQuery] = useState(params.get("q") || "");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  function type(value: string) {
    setQuery(value);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => change("q", value), 150);
  }
  const year = params.get("year") || "";
  const society = params.get("society") || "";
  const list = params.get("view") === "list";
  const pageSize = list ? 12 : 8;
  const limit = Math.max(
    pageSize,
    Number.parseInt(params.get("limit") || "", 10) || 0,
  );
  const searchField = useRef<HTMLInputElement>(null);
  const items = useRef<HTMLDivElement>(null);
  const requested = useRef<number | null>(null);
  useEffect(() => {
    if (requested.current === null) return;
    const card = items.current?.children[requested.current];
    requested.current = null;
    if (card instanceof HTMLElement) {
      card.focus({ preventScroll: true });
      card.scrollIntoView({
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
        block: "start",
      });
    }
  }, [limit]);
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if (
        e.key !== "/" ||
        e.metaKey ||
        e.altKey ||
        e.ctrlKey ||
        !(e.target instanceof HTMLElement) ||
        e.target.matches("input,textarea,select,[contenteditable]") ||
        document.querySelector('[role="dialog"]')
      )
        return;
      e.preventDefault();
      searchField.current?.focus({ preventScroll: true });
      searchField.current?.scrollIntoView({
        block: "center",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    };
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);
  const years = [...new Set(past.map((e) => formatYear(e.date)))];
  const names = [
    ...new Set([
      ...societies.map((s) => s.name),
      ...past.map((e) => e.society?.name || "IEEE Student Branch"),
    ]),
  ].sort();
  const search = query.trim().toLowerCase();
  const results = past.filter(
    (e) =>
      (!year || formatYear(e.date) === year) &&
      (!society || (e.society?.name || "IEEE Student Branch") === society) &&
      (!search ||
        [e.title, e.description, e.venue, e.society?.name, e.society?.slug]
          .join(" ")
          .toLowerCase()
          .includes(search)),
  );
  function change(key: string, value: string) {
    window.clearTimeout(timer.current);
    const next = new URLSearchParams(params);
    if (query) next.set("q", query);
    else next.delete("q");
    next.delete("limit");
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true, preventScrollReset: true });
  }
  return (
    <section
      className="ev-section"
      id="archive"
      aria-labelledby="archive-heading"
    >
      <header>
        <div>
          <small className="ev-index">
            {years.at(-1)}
            {years.length > 1 && ` — ${years[0]}`}
          </small>
          <h2 id="archive-heading">
            Past events<sup aria-live="polite">({results.length})</sup>
          </h2>
        </div>
      </header>
      <div className="ev-tools" role="search" aria-label="Past events">
        <div className="ev-find">
          <Search size={19} aria-hidden="true" />
          <Input
            ref={searchField}
            type="search"
            aria-label="Search past events"
            placeholder="Search events, topics or venues"
            value={query}
            onChange={(e) => type(e.target.value)}
          />
          {query ? (
            <button
              aria-label="Clear search"
              onClick={() => {
                type("");
                searchField.current?.focus();
              }}
            >
              <X size={17} />
            </button>
          ) : (
            <kbd aria-hidden="true">/</kbd>
          )}
        </div>
        {(["society", "year"] as const).map((key) => {
          const chapter = key === "society";
          const value = chapter ? society : year;
          return (
            <label key={key} data-filtered={!!value}>
              {chapter ? <Users size={17} /> : <CalendarDays size={17} />}
              <select
                aria-label={`Filter by ${key}`}
                value={value}
                onChange={(e) => change(key, e.target.value)}
              >
                <option value="">
                  {chapter ? "All societies" : "All years"}
                </option>
                {(chapter ? names : years).map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
              <ChevronDown size={15} />
            </label>
          );
        })}
        <div className="ev-switch">
          {[false, true].map((row) => (
            <Button
              key={String(row)}
              variant="ghost"
              size="icon-lg"
              aria-label={row ? "List view" : "Grid view"}
              aria-pressed={list === row}
              onClick={() => change("view", row ? "list" : "")}
            >
              {row ? <List /> : <LayoutGrid />}
            </Button>
          ))}
        </div>
      </div>
      <div ref={items} className={list ? "ev-list" : "ev-grid"}>
        {results.slice(0, limit).map((event) => (
          <Entry key={event.id} event={event} />
        ))}
      </div>
      {results.length === 0 && (
        <div className="ev-empty">
          {past.length
            ? "No events match your filters."
            : "Completed events will appear here."}{" "}
          {past.length > 0 && (
            <Button
              variant="link"
              onClick={() => {
                window.clearTimeout(timer.current);
                setQuery("");
                setParams({}, { preventScrollReset: true });
              }}
            >
              Clear filters
            </Button>
          )}
        </div>
      )}
      {results.length > limit && (
        <Button
          className="ev-more"
          onClick={() => {
            requested.current = limit;
            change("limit", String(limit + pageSize));
          }}
        >
          Show more <ArrowDown />
        </Button>
      )}
    </section>
  );
}

export default function EventsPageClient({
  initialEvents,
  societies,
}: {
  initialEvents: EventItem[];
  societies: SocietyStripItem[];
}) {
  const { revalidate } = useRevalidator();
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") void revalidate();
    };
    const timer = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [revalidate]);
  useReveals(page);
  const now = Date.now();
  const past = initialEvents
    .filter((e) => isPastEvent(e, now))
    .sort((a, b) => b.date.localeCompare(a.date));
  const next = initialEvents
    .filter((e) => !isPastEvent(e, now))
    .sort((a, b) => a.date.localeCompare(b.date));
  return (
    <>
      <main className="ev" data-page-content tabIndex={-1} ref={page}>
        <div className="ev-hero">
          <div className="ev-head ev-wrap">
            <HeroTitle />
            <div>
              <p className="ev-kicker">
                <i />
                IEEE Sahrdaya SB
              </p>
              <p>Hands-on workshops, expert talks and student competitions.</p>
            </div>
          </div>
          <Signal />
          <Explore upcoming={next.length > 0} />
        </div>
        <div className="ev-wrap">
          <Link to="/infinia" className="my-6 flex flex-wrap items-center justify-between gap-3 bg-[#100d19] px-6 py-8 text-white transition-colors hover:bg-[#251d39]">
            <span className="text-xl font-semibold">INFINIA 3.0 · 16–17 Jan 2027</span>
            <span className="inline-flex items-center gap-2 text-[#dfcdff]">Explore the fest <ArrowUpRight aria-hidden="true" /></span>
          </Link>
          {next.length > 0 && (
            <section className="ev-section" id="upcoming">
              <header>
                <h2>Coming up</h2>
              </header>
              <div className="ev-list">
                {next.map((event) => (
                  <Entry key={event.id} event={event} upcoming />
                ))}
              </div>
            </section>
          )}
          <Archive past={past} societies={societies} />
          <FieldNotes />
        </div>
      </main>
      <Footer />
    </>
  );
}
