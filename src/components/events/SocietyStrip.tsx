import { Link } from "react-router";

export interface SocietyStripItem {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string;
}

/** The same abbreviation the societies directory uses. */
function abbreviation(slug: string): string {
  return slug.trim().toLowerCase() === "ieee-student-branch" ? "SB" : slug.trim().toUpperCase();
}

/**
 * The society colophon under the cover: real logos where the branch uploaded
 * one, the directory's abbreviation where it did not. Each mark is a link to
 * its society page; this strip never filters the archive.
 */
export function SocietyStrip({ societies }: { societies: SocietyStripItem[] }) {
  if (societies.length === 0) return null;

  return (
    <nav aria-label="Branch societies" className="border-y border-[var(--ev-line)] bg-white">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-1.5 px-5 py-3 sm:flex-row sm:items-center sm:gap-5 sm:py-4 sm:px-8 lg:px-12">
        <p className="shrink-0 font-pixel text-[8px] uppercase leading-[1.7] tracking-[0.16em] text-[var(--ev-blue)]">
          Societies
        </p>

        <ul className="no-scrollbar flex min-w-0 flex-1 snap-x snap-mandatory items-stretch gap-1 overflow-x-auto [contain:paint] sm:flex-wrap sm:justify-start sm:overflow-visible sm:[contain:none] lg:justify-between lg:gap-2">
          {societies.map((society) => {
            const label = abbreviation(society.slug);
            return (
              <li key={society.id} className="shrink-0 snap-start lg:min-w-0 lg:flex-1">
                <Link
                  to={`/societies/${society.slug}`}
                  title={society.name}
                  className="group flex min-h-11 flex-col items-center justify-center gap-1.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-[var(--ev-wash)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ev-blue)]"
                >
                  <span className="flex h-8 items-center justify-center">
                    {society.logoUrl ? (
                      <img
                        src={society.logoUrl}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="max-h-8 w-auto max-w-[56px] object-contain"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="grid h-8 w-8 place-items-center rounded-full border border-[var(--ev-line-strong)] font-mono text-[8px] font-semibold text-[var(--ev-deep)]/75"
                      >
                        {label.slice(0, 2)}
                      </span>
                    )}
                  </span>
                  <span
                    aria-hidden="true"
                    className="max-w-full truncate font-mono text-[9px] font-semibold uppercase leading-none tracking-[0.08em] text-[var(--ev-deep)]/70 transition-colors group-hover:text-[var(--ev-blue)]"
                  >
                    {label}
                  </span>
                  <span className="sr-only">{`${label} — ${society.name}`}</span>
                </Link>
              </li>
            );
          })}
        </ul>

        <Link
          to="/societies"
          className="hidden min-h-11 shrink-0 items-center font-mono text-[9px] font-semibold uppercase tracking-[0.12em] text-[var(--ev-blue)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ev-blue)] sm:inline-flex"
        >
          All societies &rarr;
        </Link>
      </div>
    </nav>
  );
}
