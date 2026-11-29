import { Link } from "react-router";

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
 * The society colophon at the foot of the cover: the reference's logo row,
 * built from the real branch societies. Logos only — no labels, no counts,
 * no filter. Each mark links to its society page.
 */
export function SocietyStrip({ societies }: { societies: SocietyStripItem[] }) {
  const items = societies.filter((society) => isSociety(society.slug));
  if (items.length === 0) return null;

  return (
    <nav
      aria-label="Branch societies"
      className="bg-[linear-gradient(to_top,#ffffff_0%,rgba(255,255,255,0.99)_50%,rgba(255,255,255,0.94)_70%,rgba(255,255,255,0.7)_86%,rgba(255,255,255,0)_100%)]"
    >
      <div className="mx-auto w-full max-w-[1440px] px-5 pb-20 pt-6 sm:px-8 md:pb-4 lg:px-12">
        <ul className="no-scrollbar flex min-w-0 items-center gap-5 overflow-x-auto [contain:paint] sm:flex-wrap sm:justify-center sm:gap-x-6 sm:gap-y-1 sm:overflow-visible sm:[contain:none] lg:flex-nowrap lg:justify-between">
          {items.map((society) => (
            <li key={society.id} className="shrink-0">
              <Link
                to={`/societies/${society.slug}`}
                title={society.name}
                aria-label={society.name}
                className="flex min-h-11 min-w-11 items-center justify-center rounded-lg px-1.5 transition-opacity hover:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ev-blue)]"
              >
                {society.logoUrl ? (
                  <img
                    src={society.logoUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="max-h-7 w-auto max-w-[64px] object-contain"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="grid h-7 w-7 place-items-center rounded-full border border-[var(--ev-line-strong)] font-mono text-[8px] font-semibold uppercase text-[var(--ev-deep)]/75"
                  >
                    {society.slug.slice(0, 2)}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
