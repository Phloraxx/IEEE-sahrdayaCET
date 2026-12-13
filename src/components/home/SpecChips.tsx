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
 * AnimatedCounter) the first time the row scrolls into view. The counter
 * chunk is heavy (it carries framer-motion), so it is NOT statically
 * imported: the payload budget exists to catch framer-motion creeping
 * back onto a light page like home. Instead the chunk is fetched with a
 * dynamic `import()` started by a proximity IntersectionObserver
 * (rootMargin 600px) — after first paint, and only once the row is near
 * the viewport, so it is normally ready before the row actually enters
 * but never part of the document's initial assets. React.lazy alone
 * would not do: it triggers on first render.
 *
 * Until the chunk arrives every numeric figure renders as plain text —
 * `formatPlain`, the counter's own pad-to-2 integer formatting — in every
 * phase, including `waiting`. (Plain 00 while waiting was the other
 * option; the real value is chosen so a row that becomes visible before
 * the chunk lands shows the correct figure immediately, never a flash
 * of 00.) That plain text is exactly what SSR and no-JS paint, so there
 * is no hydration mismatch.
 *
 * Phase machine (lives on the row, so both registers roll together):
 *
 * - `settled` (server / first paint) → `waiting` (off-screen, rewound) →
 *   `released` (entered view, live). Already-in-view-at-load rows go
 *   straight to `released` and never rewind, so there is no flash of 00
 *   for a figure the visitor can already see.
 * - Chunk ready while `waiting`: the counter mounts at 0 off-screen
 *   (still ≥600px away when the prefetch fired), so release rolls
 *   00 → real value on the mounted wheels.
 * - Chunk not ready at release: the plain real value stays; when the
 *   chunk later lands it mounts at the real value and settles there
 *   (its seed is the mount value) instead of blocking on a roll.
 * - Chunk ready while `settled`/`released` (already-visible rows): mounts
 *   at the real value, no roll — and later live value changes roll,
 *   because the wheels are then mounted and pass values through.
 * - `prefers-reduced-motion` never rewinds and never loads the chunk at
 *   all: plain real value forever. A load already in flight when the
 *   setting flips on is discarded on resolution.
 *
 * Shared by the homepage figure rows so the pattern has one definition.
 */
import { useEffect, useRef, useState } from "react";
import type { ComponentType } from "react";
import type { AnimatedCounterProps } from "@/components/ui/animated-counter";

export interface SpecChipItem {
  value: string | number;
  label: string;
  /** Tighter wording for the phone chip row when the full label is long. */
  shortLabel?: string;
}

/** ~1s spring settle per wheel — stately, and lands exactly on the digit. */
const COUNT_DURATION = 1;

/** Start fetching the counter chunk when the row is this close to the viewport. */
const PREFETCH_ROOT_MARGIN = "600px";

/** settled (server/first paint) → waiting (rewound off-screen) → released (live). */
type CountPhase = "settled" | "waiting" | "released";

type CounterComponent = ComponentType<AnimatedCounterProps>;

/**
 * The counter's plain-text rendering for the values this row passes
 * (decimals 0, padStart 2, no separator): round, pad to two digits,
 * keep the sign only when the rounded magnitude is non-zero. Mirrors
 * `measure`/`format` in the vendored component so SSR text is identical
 * to what the wheels settle on.
 */
function formatPlain(value: number): string {
  const amount = Number.isFinite(value) ? value : 0;
  const scaled = Math.min(Number.MAX_SAFE_INTEGER, Math.round(Math.abs(amount)));
  const raw = String(scaled).padStart(2, "0");
  return amount < 0 && scaled > 0 ? `-${raw}` : raw;
}

export function SpecChips({ items, className = "" }: { items: readonly SpecChipItem[]; className?: string }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const loadStartedRef = useRef(false);
  const [phase, setPhase] = useState<CountPhase>("settled");
  const [Counter, setCounter] = useState<CounterComponent | null>(null);

  useEffect(() => {
    const node = rowRef.current;
    if (!node) return;
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let cancelled = false;

    const startLoad = () => {
      // Reduced motion: never load the chunk at all.
      if (loadStartedRef.current || motionQuery.matches) return;
      loadStartedRef.current = true;
      void import("@/components/ui/animated-counter")
        .then((module) => {
          // Discard if unmounted, or if reduced motion turned on mid-flight.
          if (cancelled || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
          setCounter(() => module.AnimatedCounter);
        })
        .catch(() => {
          // Plain text remains the permanent fallback for this mount.
          loadStartedRef.current = false;
        });
    };

    // Proximity prefetch: starts long before the row enters the viewport,
    // so the chunk is ready to roll from 0 — but a row the visitor never
    // scrolls near never pays for it.
    const proximityObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          startLoad();
          proximityObserver.disconnect();
        }
      },
      { rootMargin: PREFETCH_ROOT_MARGIN },
    );
    proximityObserver.observe(node);

    const onMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches) setPhase("released");
    };
    motionQuery.addEventListener("change", onMotionChange);

    // Reduced motion at load: never rewind, never count. The settled
    // plain value is final (and the proximity load above stays gated off
    // by the media query check in startLoad).
    if (motionQuery.matches) {
      return () => {
        cancelled = true;
        proximityObserver.disconnect();
        motionQuery.removeEventListener("change", onMotionChange);
      };
    }

    // Already at (or near) the viewport on load: leave it settled rather
    // than flashing 00 → count for a figure the visitor can already see.
    // The counter, when its chunk lands, mounts at the real value.
    const rect = node.getBoundingClientRect();
    if (rect.bottom > 0 && rect.top < window.innerHeight * 0.9) {
      setPhase("released");
      return () => {
        cancelled = true;
        proximityObserver.disconnect();
        motionQuery.removeEventListener("change", onMotionChange);
      };
    }

    // Off screen: phase moves to waiting (plain real text until the chunk
    // lands, then wheels seated at 00 — unseen either way), then releases
    // the real value the first time the row enters the viewport.
    setPhase("waiting");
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
      cancelled = true;
      observer.disconnect();
      proximityObserver.disconnect();
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, []);

  const renderValue = (value: string | number) => {
    if (typeof value !== "number") return value;
    if (!Counter) return formatPlain(value);
    return (
      <Counter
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
