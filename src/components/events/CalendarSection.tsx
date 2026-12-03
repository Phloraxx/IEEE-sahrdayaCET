import { ArrowRight, ArrowUpRight, CalendarDays, MapPin } from "lucide-react";
import { Link } from "react-router";
import type { ExtendedEvent } from "@/types";
import { formatDay, formatEventTime, formatMonth, formatWeekdayShort } from "@/lib/dates";
import { canRegisterForEvent } from "@/lib/event-lifecycle";
import { getEventAvailability } from "@/lib/event-availability";
import { CalendarTicket } from "@/components/events/CalendarTicket";

interface CalendarSectionProps {
  upcoming: ExtendedEvent[];
  lastEvent: ExtendedEvent | null;
  year: string;
}

function registerHref(event: ExtendedEvent): { href: string; external: boolean } {
  if (event.externalFormUrl) return { href: event.externalFormUrl, external: true };
  return { href: `/register/${event.id}`, external: false };
}

function NextSession({ event }: { event: ExtendedEvent }) {
  const canGrab = canRegisterForEvent(event);
  const availability = getEventAvailability(event);
  const { href, external } = registerHref(event);
  const societyName = typeof event.society === "object" ? event.society.name : "IEEE Sahrdaya";
  const statusLabel = canGrab ? "Registration open" : availability.label;
  const cta = canGrab ? "Grab a ticket" : "See the event";

  return (
    <article className="relative mt-7 overflow-hidden rounded-[28px] bg-[var(--ev-deep)] text-[var(--ev-white)] shadow-[0_30px_60px_-40px_rgba(6,48,76,0.75)]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_120%_at_100%_0%,#0d4970_0%,transparent_65%)]" />
      <div className="relative grid gap-6 p-6 sm:p-8 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:items-center lg:gap-10 lg:p-10">
        <div className="flex items-end gap-4 lg:block">
          <div className="flex items-baseline gap-2 lg:block">
            <span className="block font-mono text-6xl font-semibold leading-none tracking-[-0.09em] tabular-nums sm:text-7xl">
              {formatDay(event.date)}
            </span>
            <span className="mt-2 block font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ev-white)]/72">
              {formatMonth(event.date)} &middot; {formatWeekdayShort(event.date)}
            </span>
          </div>
          <div className="mb-1 lg:mt-5 lg:mb-0">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8fb9cf]/35 px-2.5 py-1 font-mono text-[9px] font-semibold uppercase tracking-[0.12em] text-[#a9cfe0]">
              <span aria-hidden="true" className="h-1 w-1 rounded-full bg-[#a9cfe0]" />
              {statusLabel}
            </span>
          </div>
        </div>

        <div className="min-w-0">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8fb9cf]">
            {societyName}
          </p>
          <h3 className="mt-2 max-w-2xl text-balance text-3xl font-semibold leading-[0.96] tracking-[-0.045em] sm:text-4xl lg:text-[2.9rem]">
            {event.title}
          </h3>
          {event.description ? (
            <p className="mt-3 line-clamp-2 max-w-xl text-sm leading-relaxed text-[var(--ev-white)]/72">{event.description}</p>
          ) : null}
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--ev-white)]/75">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays aria-hidden="true" className="h-3.5 w-3.5 text-[#8fb9cf]" />
              {event.timeTbc ? "Time TBA" : formatEventTime(event.date, false)}
            </span>
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <MapPin aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[#8fb9cf]" />
              <span className="truncate">{event.venue || "Venue TBA"}</span>
            </span>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--ev-white)]/72">
              {event.price > 0 ? `₹${event.price} entry` : "Free entry"}
            </span>
          </div>
        </div>

        <div className="flex flex-col items-stretch gap-2 sm:w-60 sm:self-start lg:w-48">
          {external ? (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[var(--ev-white)] px-5 text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--ev-deep)] transition-colors hover:bg-[var(--ev-wash)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ev-white)]"
            >
              {cta} <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
            </a>
          ) : (
            <Link
              to={href}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[var(--ev-white)] px-5 text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--ev-deep)] transition-colors hover:bg-[var(--ev-wash)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ev-white)]"
            >
              {cta} <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          )}
          <Link
            to={`/events/${event.slug}`}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-4 text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--ev-white)]/72 transition-colors hover:text-[var(--ev-white)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ev-white)]"
          >
            Event details <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </article>
  );
}

function SessionRow({ event }: { event: ExtendedEvent }) {
  const societyName = typeof event.society === "object" ? event.society.name : "IEEE Sahrdaya";
  const time = event.timeTbc ? "Time TBA" : formatEventTime(event.date, false);
  return (
    <Link
      to={`/events/${event.slug}`}
      className="group grid grid-cols-[58px_minmax(0,1fr)_auto] items-center gap-4 border-b border-[var(--ev-line)] py-4 transition-colors hover:bg-[var(--ev-deep)]/[0.035] focus-visible:bg-[var(--ev-deep)]/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ev-blue)] sm:grid-cols-[86px_minmax(0,1fr)_150px_auto] sm:gap-6 sm:py-5"
    >
      <div className="min-w-0">
        <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--ev-blue)]">
          {formatMonth(event.date)}
        </div>
        <div className="font-mono text-3xl font-semibold leading-none tracking-[-0.08em] tabular-nums text-[var(--ev-deep)]">
          {formatDay(event.date)}
        </div>
        <div className="mt-1 font-mono text-[10px] font-medium uppercase tracking-[0.06em] text-black/65">
          {formatWeekdayShort(event.date)}
        </div>
      </div>
      <div className="min-w-0">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-black/65">{societyName}</p>
        <h4 className="mt-1 break-words text-lg font-semibold leading-[1.1] tracking-[-0.03em] text-[var(--ev-deep)] transition-colors group-hover:text-[var(--ev-blue)] sm:text-xl">
          {event.title}
        </h4>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-black/65 sm:hidden">
          <span>{time}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{event.venue || "Venue TBA"}</span>
        </div>
      </div>
      <div className="hidden min-w-0 text-xs leading-relaxed text-black/65 sm:block">
        <div className="font-semibold text-[var(--ev-deep)]/80">{time}</div>
        <div className="truncate">{event.venue || "Venue TBA"}</div>
      </div>
      <span
        aria-hidden="true"
        className="grid h-10 w-10 place-items-center rounded-full border border-[var(--ev-deep)]/15 text-[var(--ev-deep)]/60 transition-colors group-hover:border-[var(--ev-deep)] group-hover:bg-[var(--ev-deep)] group-hover:text-[var(--ev-white)]"
      >
        <ArrowUpRight className="h-4 w-4" />
      </span>
    </Link>
  );
}

/**
 * Section 01. With sessions ahead it leads with the next one and lists the
 * rest; without any it becomes the next-season stub instead of an empty grid.
 */
export function CalendarSection({ upcoming, lastEvent, year }: CalendarSectionProps) {
  const [next, ...rest] = upcoming;

  return (
    <section id="on-the-calendar" className="scroll-mt-24 px-5 pt-12 sm:px-8 sm:pt-14 lg:px-12 lg:pt-16">
      <div className="mx-auto max-w-[1440px]">
        {next ? (
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
            <div>
              <p className="font-pixel text-[8px] uppercase leading-[1.6] tracking-[0.16em] text-[var(--ev-deep)]/75 sm:text-[9px]">
                <span className="text-[var(--ev-blue)]">01</span> / On the calendar
              </p>
              <h2 className="mt-3 text-4xl font-semibold leading-none tracking-[-0.055em] text-[var(--ev-deep)] sm:text-5xl">
                The next sessions.
              </h2>
            </div>
            <p className="max-w-sm text-sm leading-relaxed text-black/65 sm:text-right">
              Tickets open on the event page. Free sessions still need a seat booked.
            </p>
          </div>
        ) : null}

        {next ? (
          <>
            <NextSession event={next} />
            {rest.length > 0 ? (
              <div className="mt-10">
                <div className="flex items-baseline justify-between gap-4 border-b border-[var(--ev-deep)]/20 pb-2">
                  <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ev-deep)]/75">
                    Also ahead
                  </h3>
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--ev-blue)]">
                    {String(rest.length).padStart(2, "0")} more
                  </span>
                </div>
                {rest.map((event) => (
                  <SessionRow key={event.id} event={event} />
                ))}
              </div>
            ) : null}
          </>
        ) : (
          <CalendarTicket lastEvent={lastEvent} year={year} />
        )}
      </div>
    </section>
  );
}
