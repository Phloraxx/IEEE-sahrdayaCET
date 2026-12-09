"use client";
import { useEffect, useState } from "react";

/**
 * Whether the visitor prefers reduced motion, but false until mounted.
 *
 * The server cannot see the media query, so it renders the motion branch. A
 * component that reads the preference during render therefore produces markup
 * the browser disagrees with, and React tears down and re-renders that subtree
 * (React error #418) — which is exactly what happened to the home rails.
 *
 * Deferring the preference by one render keeps the server output and the first
 * client render identical, then applies the preference. The only cost is one
 * frame of motion for a visitor who asked not to see it.
 *
 * Implemented on `matchMedia` directly: importing framer-motion just for this
 * hook put the whole animation runtime back into every bundle that asked
 * whether motion was allowed.
 */
export function useHydratedReducedMotion() {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReducedMotion(query.matches);
    const onChange = (event: MediaQueryListEvent) => setPrefersReducedMotion(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  return mounted ? prefersReducedMotion : false;
}
