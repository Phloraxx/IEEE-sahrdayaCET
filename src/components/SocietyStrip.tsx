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

function logoSrc(society: SocietyStripItem): string | undefined {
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
    <div className="group mx-6 flex shrink-0 items-center justify-center md:mx-10">
      <div className="relative flex h-10 w-14 items-center justify-center transition-transform duration-300 group-hover:scale-110 md:h-12 md:w-16">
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
      <div className={`mb-4 flex items-center gap-3 px-4 md:px-0 ${onPhoto ? "justify-between" : ""}`}>
        <p
          className={`whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.3em] ${
            onPhoto ? "text-white/85 [text-shadow:0_1px_2px_rgba(0,0,0,0.65)]" : "text-gray-500"
          }`}
        >
          Our societies
        </p>
        {!onPhoto ? <div aria-hidden="true" className="h-px grow bg-gray-200" /> : null}
        <p
          className={`font-mono text-[10px] tracking-[0.2em] ${
            onPhoto ? "text-white/65 [text-shadow:0_1px_2px_rgba(0,0,0,0.65)]" : "text-gray-500"
          }`}
        >
          {String(items.length).padStart(2, "0")}
        </p>
      </div>

      <div className="society-marquee-viewport relative overflow-hidden py-4">
        {!onPhoto ? (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-linear-to-r from-white to-transparent md:w-32"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-linear-to-l from-white to-transparent md:w-32"
            />
          </>
        ) : null}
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

      {!onPhoto ? (
        <div aria-hidden="true" className="h-px bg-linear-to-r from-transparent via-gray-200 to-transparent" />
      ) : null}
    </section>
  );
}
