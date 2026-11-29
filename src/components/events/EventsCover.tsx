import { ArrowDown, ArrowRight, ArrowUpRight } from "lucide-react";
import { Link } from "react-router";
import type { ExtendedEvent } from "@/types";
import { canRegisterForEvent } from "@/lib/event-lifecycle";
import { SocietyStrip, type SocietyStripItem } from "./SocietyStrip";

interface EventsCoverProps {
  nextEvent: ExtendedEvent | null;
  societies: SocietyStripItem[];
}

/**
 * The events cover: the campus photograph is the hero itself, behind the type,
 * not a band below it. A white scrim carries the pixel lockup and headline and
 * dissolves into the photograph, so there is no edge to see; the society marks
 * sit on the white foot of the cover. The type is deliberately only the
 * statement and one action.
 */
export function EventsCover({ nextEvent, societies }: EventsCoverProps) {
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
    "inline-flex min-h-11 w-full max-w-[20rem] items-center justify-center gap-2 rounded-full bg-[var(--ev-blue)] px-6 text-[11px] font-bold uppercase tracking-[0.14em] text-white transition-colors hover:bg-[var(--ev-deep)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ev-blue)] sm:min-h-12 sm:w-auto sm:max-w-none";

  return (
    <section className="events-cover relative isolate flex min-h-[100svh] flex-col overflow-hidden bg-white pb-16 text-[var(--ev-deep)] md:pb-0">
      <img
        src="/AGM.webp"
        alt="Aerial view of the Sahrdaya College of Engineering campus at Kodakara, Thrissur"
        loading="eager"
        decoding="async"
        className="absolute inset-0 h-full w-full object-cover"
        style={{ objectPosition: "center 46%" }}
      />

      {/* A long white scrim, not a cut: the type sits on the page; the
          photograph emerges underneath it and owns the lower cover. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 bg-[linear-gradient(to_bottom,#ffffff_0%,rgba(255,255,255,0.96)_30%,rgba(255,255,255,0.8)_48%,rgba(255,255,255,0.35)_66%,rgba(255,255,255,0.06)_82%,rgba(255,255,255,0)_92%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 opacity-[0.14] [background-image:radial-gradient(circle,#1e293b_0.8px,transparent_0.9px)] [background-size:44px_48px] [mask-image:linear-gradient(to_bottom,#000_0%,#000_42%,transparent_62%)]"
      />

      <div className="relative z-20 mx-auto w-full max-w-[1440px] shrink-0 px-5 pt-24 sm:px-8 sm:pt-24 lg:px-12 lg:pt-28">
        <div className="mx-auto max-w-[1080px] text-center">
          <p className="inline-flex flex-col items-center leading-none">
            <span className="sr-only">IEEE Sahrdaya Student Branch</span>
            <span
              aria-hidden="true"
              className="font-pixel text-[20px] tracking-[-0.02em] text-[var(--ev-blue)] sm:text-[24px]"
              style={{ textShadow: "2px 2px 0 rgba(0, 98, 155, 0.2)" }}
            >
              IEEE
            </span>
            <span
              aria-hidden="true"
              className="mt-1 font-pixel text-[12px] tracking-[-0.02em] text-[#0f172a] sm:text-[14px]"
              style={{ textShadow: "2px 2px 0 rgba(15, 23, 42, 0.14)" }}
            >
              SAHRDAYA
            </span>
          </p>

          <h1 className="mt-5 text-balance text-[clamp(2.35rem,5.6vw,5.1rem)] font-semibold leading-[0.92] tracking-[-0.055em] text-[var(--ev-blue)] max-[359px]:text-[2.2rem] sm:mt-6">
            Every workshop.
            <br />
            <span className="text-[#607585]">Every hackathon.</span>
            <br />
            One programme.
          </h1>

          <div className="mt-6 flex flex-col items-center justify-center sm:mt-7 sm:flex-row">
            {primaryIsHash ? (
              <a href={primaryHref} className={primaryClass}>
                {primaryLabel} <ArrowDown aria-hidden="true" className="h-4 w-4" />
              </a>
            ) : primaryIsInternal ? (
              <Link to={primaryHref} className={primaryClass}>
                {primaryLabel} <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            ) : (
              <a
                href={primaryHref}
                target={externalForm ? "_blank" : undefined}
                rel={externalForm ? "noopener noreferrer" : undefined}
                className={primaryClass}
              >
                {primaryLabel} <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
              </a>
            )}
          </div>
        </div>
      </div>

      <div aria-hidden="true" className="flex-1" />

      <div className="relative z-20">
        <SocietyStrip societies={societies} />
      </div>
    </section>
  );
}
