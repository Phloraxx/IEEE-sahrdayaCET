import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface RevealProps {
  children: ReactNode;
  className?: string;
  /** Transition delay in ms — used for the staggered card entrances. */
  delay?: number;
  /** Vertical rise distance in px. */
  y?: number;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

/**
 * While-in-view reveal without an animation runtime.
 *
 * Server-rendered content is fully visible (no-JS safe); after hydration the
 * wrapper arms the hidden state and an IntersectionObserver releases it when
 * the block enters the viewport. Reduced motion is handled in CSS: the
 * transition duration collapses to nothing under the media query, so the
 * block simply appears.
 */
export function Reveal({ children, className, delay = 0, y = 24, onMouseEnter, onMouseLeave }: RevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [armed, setArmed] = useState(false);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    // Already in view at mount: never arm the hidden state. Fading an
    // on-screen block in makes its text fail contrast mid-transition for
    // any check that runs during the fade; appearing immediately is also
    // what a server-rendered page should do above the fold.
    const rect = node.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.9 && rect.bottom > 0) {
      setInView(true);
      return;
    }
    setArmed(true);
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "-40px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={cn(className)}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={
        armed
          ? {
              // visibility (not opacity alone) keeps armed-but-offscreen blocks
              // out of accessibility contrast math while they wait to enter.
              // Transform-only (no opacity fade): a mid-fade block's blended
              // colours fail contrast checks that run during the entrance.
              visibility: inView ? "visible" : "hidden",
              transform: inView ? "none" : `translateY(${y}px)`,
              transition: `transform 0.7s cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms, visibility 0s ${inView ? "0s" : "0.7s"}`,
            }
          : undefined
      }
    >
      {children}
    </div>
  );
}
