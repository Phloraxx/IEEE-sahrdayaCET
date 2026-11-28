import { ArrowDown, ArrowRight, ArrowUpRight } from "lucide-react";
import { Link } from "react-router";
import type { ExtendedEvent } from "@/types";
import { formatDateShort, formatMonthYear } from "@/lib/dates";
import { canRegisterForEvent } from "@/lib/event-lifecycle";

interface EventsCoverProps {
  nextEvent: ExtendedEvent | null;
  lastEvent: ExtendedEvent | null;
}

/**
 * The events cover: a deep-blue field of type over the campus itself, cropped
 * into a dome and ringed with a dotted halftone. The image is the only campus
 * photograph the project has; this page uses it here, once.
 */
export function EventsCover({ nextEvent, lastEvent }: EventsCoverProps) {
  const canGrab = nextEvent ? canRegisterForEvent(nextEvent) : false;
  const externalForm = nextEvent?.externalFormUrl || "";
  const primaryHref = !nextEvent
    ? "#event-archive"
    : canGrab
      ? externalForm || `/register/${nextEvent.id}`
      : `/events/${nextEvent.slug}`;
  const primaryLabel = !nextEvent ? "Open the wall" : canGrab ? "Grab a ticket" : "See the event";
  const primaryIsHash = primaryHref.startsWith("#");
  const primaryIsInternal = primaryHref.startsWith("/") && !externalForm;

  const primaryClass =
    "inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[var(--ev-cream)] px-6 text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--ev-deep)] transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ev-cream)]";

  return (
    <section className="events-cover relative isolate overflow-hidden bg-[var(--ev-deep)] text-[var(--ev-cream)]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_50%_at_50%_18%,#0d4970_0%,transparent_70%)]"
      />

      <div className="relative z-20 mx-auto w-full max-w-[1440px] px-5 pt-28 sm:px-8 sm:pt-32 lg:px-12 lg:pt-40">
        <div className="mx-auto max-w-[1080px] text-center">
          <p className="font-pixel text-[8px] uppercase leading-[1.8] tracking-[0.18em] text-[var(--ev-cream)]/72 sm:text-[9px]">
            IEEE Sahrdaya <span className="text-[var(--ev-cream)]/35">/</span> Student Branch
          </p>
          <h1 className="mt-6 text-balance text-[clamp(2.7rem,8.4vw,7.4rem)] font-semibold leading-[0.88] tracking-[-0.055em] text-[var(--ev-cream)] sm:mt-8">
            Every workshop.
            <br />
            <span className="text-[#8fb9cf]">Every hackathon.</span>
            <br />
            One programme.
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-pretty text-sm leading-relaxed text-[var(--ev-cream)]/75 sm:mt-7 sm:text-lg">
            The branch&rsquo;s whole calendar &mdash; the next session you can walk into, and every one that came before it.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:mt-9 sm:flex-row">
            {primaryIsHash ? (
              <a href={primaryHref} className={`${primaryClass} w-full max-w-[20rem] sm:w-auto sm:max-w-none`}>
                {primaryLabel} <ArrowDown aria-hidden="true" className="h-4 w-4" />
              </a>
            ) : primaryIsInternal ? (
              <Link to={primaryHref} className={`${primaryClass} w-full max-w-[20rem] sm:w-auto sm:max-w-none`}>
                {primaryLabel} <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            ) : (
              <a
                href={primaryHref}
                target={externalForm ? "_blank" : undefined}
                rel={externalForm ? "noopener noreferrer" : undefined}
                className={`${primaryClass} w-full max-w-[20rem] sm:w-auto sm:max-w-none`}
              >
                {primaryLabel} <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
              </a>
            )}
            {nextEvent ? (
              <a
                href="#event-archive"
                className="inline-flex min-h-12 w-full max-w-[20rem] items-center justify-center gap-2 rounded-full border border-[var(--ev-cream)]/30 px-6 text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--ev-cream)]/85 transition-colors hover:border-[var(--ev-cream)] hover:text-[var(--ev-cream)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ev-cream)] sm:w-auto sm:max-w-none"
              >
                Open the wall <ArrowDown aria-hidden="true" className="h-4 w-4" />
              </a>
            ) : (
              <Link
                to="/societies"
                className="inline-flex min-h-12 w-full max-w-[20rem] items-center justify-center gap-2 rounded-full border border-[var(--ev-cream)]/30 px-6 text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--ev-cream)]/85 transition-colors hover:border-[var(--ev-cream)] hover:text-[var(--ev-cream)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ev-cream)] sm:w-auto sm:max-w-none"
              >
                Meet the societies <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Programme tape: the one line of real state the cover carries. */}
      <div className="relative z-20 mx-auto mt-10 flex w-full max-w-[1440px] flex-wrap items-center justify-center gap-x-5 gap-y-2 px-5 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-[var(--ev-cream)]/72 sm:mt-12 sm:text-[11px]">
        <span className="inline-flex max-w-full items-center gap-2">
          <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#8fb9cf]" />
          {nextEvent ? (
            <span className="truncate">
              Next &middot; {formatDateShort(nextEvent.date)} &middot; {nextEvent.title}
            </span>
          ) : (
            <span>Next season &middot; being finalised</span>
          )}
        </span>
        <span aria-hidden="true" className="hidden h-3 w-px bg-[var(--ev-cream)]/20 lg:block" />
        <span className="hidden max-w-full truncate sm:inline">
          {lastEvent ? `Last on the wall · ${lastEvent.title} · ${formatMonthYear(lastEvent.date)}` : "The archive is growing"}
        </span>
        <span aria-hidden="true" className="hidden h-3 w-px bg-[var(--ev-cream)]/20 lg:block" />
        <span className="hidden lg:inline">Kodakara &middot; Thrissur</span>
      </div>

      {/* The campus, cropped into a dome. */}
      <div className="relative z-10 mt-8 h-[clamp(260px,36vw,500px)] sm:mt-10">
        <div className="events-cover-world absolute inset-0">
          <img
            src="/AGM.webp"
            alt="Aerial view of the Sahrdaya College of Engineering campus at Kodakara, Thrissur"
            loading="eager"
            decoding="async"
            className="h-full w-full object-cover"
            style={{ objectPosition: "center 46%" }}
          />
          <div aria-hidden="true" className="absolute inset-0 bg-[#0a3a5c] mix-blend-color" />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[linear-gradient(180deg,rgba(6,48,76,0.92)_0%,rgba(6,48,76,0.28)_38%,rgba(6,48,76,0.55)_100%)]"
          />
          <div aria-hidden="true" className="events-cover-ripple absolute inset-0" />
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-b from-transparent to-[var(--ev-cream)]" />
        </div>
      </div>
    </section>
  );
}
