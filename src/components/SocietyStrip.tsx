import { useState } from "react";

export interface SocietyStripItem {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string;
}

/** The branch is the parent, not one of the societies on the strip. */
function isSociety(slug: string): boolean {
  return slug.trim().toLowerCase() !== "ieee-student-branch";
}

/**
 * Derived, transparent copies of the uploaded logos. Five uploads (RAS, WIE,
 * CSS, EDSOC, IES) arrived with an opaque white background; the white-on-photo
 * treatment turned that rectangle white. These copies key the white out (and
 * all thirteen are resized to the marquee's 2x size so the strip does not
 * download 3000px uploads). Unknown/new societies fall back to the upload.
 */
const DERIVED_SOCIETIES = new Set([
  "cas",
  "cs",
  "css",
  "edsoc",
  "embs",
  "ies",
  "ias",
  "npss",
  "pes",
  "ras",
  "sight",
  "sps",
  "wie",
]);

export function logoSrc(society: SocietyStripItem): string | undefined {
  if (DERIVED_SOCIETIES.has(society.slug)) return `/society-logos/${society.slug}.png`;
  return society.logoUrl;
}

function SocietyMark({ society, decorative, onPhoto }: { society: SocietyStripItem; decorative: boolean; onPhoto: boolean }) {
  const [src, setSrc] = useState(() => logoSrc(society));
  const [broken, setBroken] = useState(false);
  const label = society.name || society.slug;

  const handleError = () => {
    if (src && society.logoUrl && src !== society.logoUrl) {
      setSrc(society.logoUrl);
      return;
    }
    setBroken(true);
  };

  return (
    <div className={`group flex shrink-0 items-center justify-center ${onPhoto ? "mx-6 md:mx-10" : "mx-8 md:mx-14"}`}>
      <div
        className={`relative flex items-center justify-center transition-transform duration-300 group-hover:scale-110 ${
          onPhoto ? "h-10 w-14 md:h-12 md:w-16" : "h-14 w-20 md:h-16 md:w-24"
        }`}
      >
        {src && !broken ? (
          <img
            src={src}
            alt={decorative ? "" : label}
            aria-hidden={decorative ? "true" : undefined}
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={handleError}
            className={`absolute inset-0 h-full w-full object-contain ${
              onPhoto
                ? "opacity-80 grayscale brightness-0 invert drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)] transition-opacity duration-500 group-hover:opacity-100 group-hover:grayscale-0 group-hover:brightness-100 group-hover:invert-0"
                : "opacity-40 grayscale transition duration-500 group-hover:opacity-90 group-hover:grayscale-0"
            }`}
          />
        ) : (
          <div
            aria-hidden="true"
            className="grid h-10 w-10 place-items-center rounded-full bg-gray-100 text-[10px] font-bold text-gray-500 md:h-12 md:w-12"
          >
            {label.charAt(0)}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The home page's moving society marquee, restored from the pre-rewrite home
 * and reused on the events cover. Four copies make the loop seamless; the
 * duplicates are hidden from assistive technology.
 */
export function SocietyStrip({
  societies,
  className = "mt-12 md:mt-16",
  surface = "page",
}: {
  societies: SocietyStripItem[];
  className?: string;
  surface?: "page" | "photo";
}) {
  const items = societies.filter((society) => isSociety(society.slug));
  if (items.length === 0) return null;

  const repeated = [...items, ...items, ...items, ...items];
  const onPhoto = surface === "photo";

  return (
    <section aria-label="Branch societies" className={`relative ${className}`}>
      {/* On the page the label keeps the content column while the rail bleeds
          past both edges; on the photograph the strip is already inset. */}
      <div className={onPhoto ? "mb-4 flex items-center gap-3 px-4 md:px-0" : "mx-auto mb-4 flex max-w-[1320px] items-center gap-3 px-5 sm:px-6 lg:px-10"}>
        <p
          className={`whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.3em] ${
            onPhoto ? "text-white/85 [text-shadow:0_1px_2px_rgba(0,0,0,0.65)]" : "text-gray-500"
          }`}
        >
          Our societies
        </p>
        {!onPhoto ? <div aria-hidden="true" className="h-px grow bg-gray-200" /> : null}
      </div>

      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard access to the horizontal scroll region. */}
      <div tabIndex={0} role="region" aria-label="Society logos" className="society-marquee-viewport relative overflow-hidden py-4">
        <div className="society-marquee-track flex w-max items-center">
          {repeated.map((society, index) => (
            <SocietyMark
              key={`${society.id}-${index}`}
              society={society}
              decorative={index >= items.length}
              onPhoto={onPhoto}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
