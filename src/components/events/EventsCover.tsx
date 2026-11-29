import { ArrowDown, ArrowRight, ArrowUpRight } from "lucide-react";
import { Link } from "react-router";
import type { ExtendedEvent } from "@/types";
import { canRegisterForEvent } from "@/lib/event-lifecycle";
import { SocietyStrip, type SocietyStripItem } from "./SocietyStrip";

interface EventsCoverProps {
  nextEvent: ExtendedEvent | null;
  societies: SocietyStripItem[];
}

/** The branch line, in reading order — the same words as the home hero. */
const TAGLINE = ["Innovate", "Connect", "Inspire"] as const;

/**
 * The events cover, composed like the reference's first screen: the type, the
 * campus photograph and the society marks share one viewport, so the image is
 * present on arrival rather than after a scroll. The language is the home
 * hero's: white paper, a brand-blue wash, the pixel lockup and the tagline.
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
  const secondaryClass =
    "inline-flex min-h-11 w-full max-w-[20rem] items-center justify-center gap-2 rounded-full border border-[var(--ev-blue)]/35 px-6 text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--ev-blue)] transition-colors hover:border-[var(--ev-blue)] hover:bg-[var(--ev-wash)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ev-blue)] sm:min-h-12 sm:w-auto sm:max-w-none";

  return (
    <section className="events-cover relative isolate flex min-h-[100svh] flex-col overflow-hidden bg-white pb-16 text-[var(--ev-deep)] md:pb-0">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_34%,rgba(0,98,155,0.10)_0%,rgba(0,98,155,0.04)_42%,rgba(255,255,255,0)_72%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.16] [background-image:radial-gradient(circle,#1e293b_0.8px,transparent_0.9px)] [background-size:44px_48px]"
      />

      <div className="relative z-20 mx-auto w-full max-w-[1440px] shrink-0 px-5 pt-24 sm:px-8 sm:pt-24 lg:px-12 lg:pt-24">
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

          <h1 className="mt-4 text-balance text-[clamp(2.3rem,5.4vw,4.4rem)] font-semibold leading-[0.92] tracking-[-0.055em] text-[var(--ev-blue)] max-[359px]:text-[2.2rem] sm:mt-5">
            Every workshop.
            <br />
            <span className="text-[#607585]">Every hackathon.</span>
            <br />
            One programme.
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-pretty text-sm leading-relaxed text-[#5b6670] sm:mt-5 sm:text-base">
            The branch&rsquo;s whole calendar &mdash; the next session you can walk into, and every one that came before it.
          </p>

          <div className="mt-6 flex flex-col items-center justify-center gap-2.5 sm:mt-6 sm:flex-row sm:gap-3">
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
            {nextEvent ? (
              <a href="#event-archive" className={secondaryClass}>
                Open the wall <ArrowDown aria-hidden="true" className="h-4 w-4" />
              </a>
            ) : (
              <Link to="/societies" className={secondaryClass}>
                Meet the societies <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            )}
          </div>

          <div className="mx-auto mt-6 hidden max-w-md items-center justify-center gap-3 text-[#52606b] sm:mt-7 sm:flex sm:gap-6">
            <div aria-hidden="true" className="hero-rule h-px w-10 shrink-0 bg-[#0f172a]/20 sm:w-20" />
            <div className="flex gap-3 text-[9px] font-bold uppercase tracking-[0.24em] sm:gap-4 sm:text-[10px] sm:tracking-[0.34em]">
              {TAGLINE.map((word, index) => (
                <span key={word} className="hero-word" style={{ animationDelay: `${240 + index * 60}ms` }}>
                  {word}.
                </span>
              ))}
            </div>
            <div aria-hidden="true" className="hero-rule h-px w-10 shrink-0 bg-[#0f172a]/20 sm:w-20" />
          </div>
        </div>
      </div>

      <div className="relative z-10 mt-5 min-h-[190px] flex-1 sm:mt-6">
        <div className="events-cover-photo absolute inset-0">
          <img
            src="/AGM.webp"
            alt="Aerial view of the Sahrdaya College of Engineering campus at Kodakara, Thrissur"
            loading="eager"
            decoding="async"
            className="h-full w-full object-cover"
            style={{ objectPosition: "center 46%" }}
          />
        </div>
      </div>

      <SocietyStrip societies={societies} />
    </section>
  );
}
