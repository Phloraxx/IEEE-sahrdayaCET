import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router";
import type { ExtendedEvent } from "@/types";
import { formatDay, formatMonth, formatYear } from "@/lib/dates";
import { resolveEventArtwork } from "@/lib/event-artwork";
import { EventArtworkPreview } from "./EventArtworkPreview";

/** One poster on the wall. The artwork is always shown in full. */
export function PosterCard({ event }: { event: ExtendedEvent }) {
  const spotRef = useRef<HTMLDivElement>(null);
  const artwork = resolveEventArtwork(event);
  const societyName = typeof event.society === "object" ? event.society.name : "IEEE Sahrdaya";
  const societySlug = typeof event.society === "object" ? event.society.slug : undefined;

  const handlePointerMove = (pointerEvent: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerEvent.pointerType === "touch") return;
    const spot = spotRef.current;
    if (!spot) return;
    const rect = pointerEvent.currentTarget.getBoundingClientRect();
    spot.style.setProperty("--spot-x", `${pointerEvent.clientX - rect.left}px`);
    spot.style.setProperty("--spot-y", `${pointerEvent.clientY - rect.top}px`);
  };

  if (!artwork) return null;

  return (
    <Link to={`/events/${event.slug}`} className="wall-card group block transition-opacity duration-300 focus-visible:outline-none">
      <div
        onPointerMove={handlePointerMove}
        className="relative overflow-hidden rounded-[15px] transition-transform duration-300 ease-out group-hover:-translate-y-1 group-focus-visible:ring-2 group-focus-visible:ring-[var(--ev-blue)] group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-[var(--ev-white)]"
      >
        <EventArtworkPreview
          mode="dynamic"
          src={artwork.src}
          alt={`${event.title} event artwork`}
          title={event.title}
          societyName={societyName}
          societySlug={societySlug}
        />
        <div
          ref={spotRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-30 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          style={{
            background:
              "radial-gradient(220px circle at var(--spot-x, 50%) var(--spot-y, 50%), rgba(255,255,255,0.22), rgba(255,255,255,0) 70%)",
          }}
        />
        <span
          aria-hidden="true"
          className="absolute right-3 top-3 z-30 grid h-9 w-9 translate-y-1 place-items-center rounded-full bg-[#00629B] text-white opacity-0 transition duration-300 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100"
        >
          <ArrowUpRight className="h-4 w-4" />
        </span>
      </div>

      <time className="mt-4 block text-xs font-semibold uppercase tracking-wider text-[#00629b]">{formatDay(event.date)} {formatMonth(event.date)} {formatYear(event.date)}</time>
      <h3 className="mt-1 text-base font-semibold leading-tight tracking-tight sm:text-lg group-hover:text-[#00629b]">{event.title}</h3>
      <p className="mt-1 text-sm text-slate-600">{societyName}</p>
    </Link>
  );
}
