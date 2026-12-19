import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
// Update the input immediately, but only navigate once typing pauses.
export function useDelayedSearch(commit: (text: string) => void) {
  const timer = useRef<number | undefined>(undefined);
  const { pathname, search } = useLocation();
  const view = new URLSearchParams(search);
  view.delete("q");
  view.delete("page");
  const key = `${pathname}?${view}`;
  useEffect(() => () => clearTimeout(timer.current), [key]);
  return (text: string) => {
    clearTimeout(timer.current);
    if (!text) commit("");
    else timer.current = window.setTimeout(() => commit(text), 180);
  };
}
