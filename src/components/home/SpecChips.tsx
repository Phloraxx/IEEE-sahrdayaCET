/**
 * Branch figures, in two registers.
 *
 * Phones keep the quiet spec chips: a pixel numeral with a mono uppercase
 * label on a light rounded fill, the way mistral.ai lists model figures
 * (`1.05T`, `52 ACTIVE`). From `md` up the same figures become the hairline
 * ledger the branch has always used: three columns ruled top and bottom,
 * divided by 1px lines, a large pixel numeral with a small tracked label
 * underneath. Still metadata, never hero numbers.
 *
 * Numeric figures count up on an odometer wheel (vendored Rare UI
 * AnimatedCounter) the first time the row scrolls into view. The wrapper
 * below keeps the four properties that make that safe:
 *
 * - SSR / no-JS / first paint render the real value: the phase starts
 *   settled, so the server document and the first client render agree.
 * - `prefers-reduced-motion` never rewinds; the real value stays put and
 *   the counter itself settles instantly under reduced motion.
 * - The rewind to 00 happens after mount, only when the row is still off
 *   screen (at/above the fold it never rewinds, so there is no flash of
 *   00 for something already visible). The IntersectionObserver then
 *   releases the real value exactly once.
 * - After that one-shot release the live value passes straight through,
 *   so a revalidated count rolls the wheels to the new figure.
 *
 * The phase lives on the row, not per figure, so both registers (phone
 * chips and the desktop ledger, which are both in the DOM) roll together
 * instead of whichever one the media query happens to show.
 *
 * Shared by the homepage figure rows so the pattern has one definition.
 */
import { useEffect, useRef, useState } from "react";
import { AnimatedCounter } from "@/components/ui/animated-counter";

export interface SpecChipItem {
  value: string | number;
  label: string;
  /** Tighter wording for the phone chip row when the full label is long. */
  shortLabel?: string;
}

/** ~1s spring settle per wheel — stately, and lands exactly on the digit. */
const COUNT_DURATION = 1;

/** settled (server/first paint) → waiting (rewound off-screen) → counting (released, live). */
type CountPhase = "settled" | "waiting" | "released";

export function SpecChips({ items, className = "" }: { items: readonly SpecChipItem[]; className?: string }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<CountPhase>("settled");

  useEffect(() => {
    const node = rowRef.current;
    if (!node) return;
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    // Reduced motion: never rewind. The settled server value is final.
    if (motionQuery.matches) return;

    // Already at (or near) the viewport on load: leave it settled rather
    // than flashing 00 → count for a figure the visitor can already see.
    const rect = node.getBoundingClientRect();
    if (rect.bottom > 0 && rect.top < window.innerHeight * 0.9) {
      setPhase("released");
      return;
    }

    // Off screen: rewind the wheels to 00 while nobody can see it, then
    // release the real value the first time the row enters the viewport.
    setPhase("waiting");
    const onMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches) setPhase("released");
    };
    motionQuery.addEventListener("change", onMotionChange);
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setPhase("released");
          observer.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "-40px 0px" },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, []);

  const renderValue = (value: string | number) => {
    if (typeof value !== "number") return value;
    return (
      <AnimatedCounter
        value={phase === "waiting" ? 0 : value}
        duration={COUNT_DURATION}
        padStart={2}
        separator=""
      />
    );
  };

  return (
    <div ref={rowRef} className={className}>
      <div className="flex flex-wrap justify-center gap-1.5 md:hidden">
        {items.map((item) => (
          <span key={item.label} className="inline-flex items-baseline gap-1.5 rounded-md bg-gray-100 px-2 py-1.5">
            <strong className="font-pixel text-[11px] leading-none text-gray-900">{renderValue(item.value)}</strong>
            <span className="font-mono text-[9px] font-semibold uppercase leading-none tracking-[0.08em] text-gray-600">
              {item.shortLabel ?? item.label}
            </span>
          </span>
        ))}
      </div>

      <dl className="hidden md:grid md:grid-cols-3">
        {items.map((item, index) => (
          <div
            key={item.label}
            className={`flex flex-col-reverse items-center py-6 text-center lg:py-7 ${index > 0 ? "border-l border-gray-200" : ""}`}
          >
            <dt className="m-0 mt-3 font-mono text-[10px] font-semibold uppercase leading-none tracking-[0.2em] text-gray-500">
              {item.label}
            </dt>
            <dd className="m-0 font-pixel text-3xl leading-none tracking-tight text-gray-900 lg:text-4xl">
              {renderValue(item.value)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
