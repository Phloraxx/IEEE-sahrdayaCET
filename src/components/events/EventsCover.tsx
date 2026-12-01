import { ArrowDown, ArrowRight, ArrowUpRight } from "lucide-react";
import { Link } from "react-router";
import type { ExtendedEvent } from "@/types";
import { canRegisterForEvent } from "@/lib/event-lifecycle";
import { SocietyStrip, type SocietyStripItem } from "@/components/SocietyStrip";

interface EventsCoverProps {
  nextEvent: ExtendedEvent | null;
  societies: SocietyStripItem[];
}

/**
 * The cover is the photograph: it runs at full strength from the top of the
 * page to the society marquee. The statement is a small white caption in one
 * soft pool of shade near the foot — a museum label, not a poster title — with
 * a single underlined text action that never changes size between states.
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

  const linkClass =
    "group inline-flex min-h-11 items-center text-[11px] font-semibold uppercase tracking-[0.14em] text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white sm:text-xs";
  const linkInner =
    "inline-flex items-center gap-2 border-b border-white/45 pb-1.5 transition-colors group-hover:border-white";

  return (
    <section className="events-cover relative isolate flex min-h-[100svh] flex-col overflow-hidden bg-white text-[var(--ev-deep)]">
      <img
        src="/AGM.webp"
        alt="Aerial view of the Sahrdaya College of Engineering campus at Kodakara, Thrissur"
        loading="eager"
        decoding="async"
        className="absolute inset-0 h-full w-full object-cover"
        style={{ objectPosition: "center 46%" }}
      />

      {/* One soft pool, no band and no white plate: the photo stays clean at
          the top and only the caption has ground beneath it. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 bg-[radial-gradient(120%_62%_at_50%_74%,rgba(6,17,29,0.78)_0%,rgba(6,17,29,0.66)_42%,rgba(6,17,29,0.28)_72%,rgba(6,17,29,0)_100%)]"
      />

      <div className="relative z-20 flex flex-1 flex-col px-5 pt-24 sm:px-8 lg:px-12">
        <div aria-hidden="true" className="flex-1" />
        <div className="mx-auto w-full max-w-[420px] pb-7 text-center sm:pb-8">
          <p className="font-pixel text-[8px] uppercase leading-[2] tracking-[0.18em] text-white/90">
            <span className="text-white/55">00</span> / The programme
          </p>
          <h1 className="mt-4 text-balance text-[26px] font-semibold leading-[1.14] tracking-[-0.03em] text-white sm:text-[36px] sm:leading-[1.12]">
            Every workshop.
            <br />
            Every hackathon.
            <br />
            One programme.
          </h1>

          <div className="mt-7 flex justify-center">
            {primaryIsHash ? (
              <a href={primaryHref} className={linkClass}>
                <span className={linkInner}>{primaryLabel} <ArrowDown aria-hidden="true" className="h-4 w-4" /></span>
              </a>
            ) : primaryIsInternal ? (
              <Link to={primaryHref} className={linkClass}>
                <span className={linkInner}>{primaryLabel} <ArrowRight aria-hidden="true" className="h-4 w-4" /></span>
              </Link>
            ) : (
              <a
                href={primaryHref}
                target={externalForm ? "_blank" : undefined}
                rel={externalForm ? "noopener noreferrer" : undefined}
                className={linkClass}
              >
                <span className={linkInner}>{primaryLabel} <ArrowUpRight aria-hidden="true" className="h-4 w-4" /></span>
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="relative z-20 bg-[linear-gradient(to_top,rgba(6,17,29,0.6)_0%,rgba(6,17,29,0.24)_55%,rgba(6,17,29,0)_100%)] pb-20 pt-5 md:pb-4">
        <div className="mx-auto w-full max-w-[1440px] px-5 sm:px-8 lg:px-12">
          <SocietyStrip societies={societies} className="mt-0" surface="photo" />
        </div>
      </div>
    </section>
  );
}
