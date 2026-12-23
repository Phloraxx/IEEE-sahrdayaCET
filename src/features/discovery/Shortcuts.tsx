import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation } from "react-router";
const Palette = lazy(() => import("./Palette"));
export function Shortcuts() {
  const [shown, show] = useState(false);
  const { key, pathname } = useLocation();
  const workspace = /^\/admin(?:\/|$)/.test(pathname);
  useEffect(() => {
    show(false);
  }, [key]);
  useEffect(() => {
    // The staff workspace owns its own capability-scoped Find shortcut.
    if (workspace) return;
    const open = () => show(true);
    const keydown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.repeat ||
        e.altKey ||
        e.shiftKey ||
        (!e.metaKey && !e.ctrlKey) ||
        e.key.toLowerCase() !== "k"
      )
        return;
      if (
        document.querySelector('dialog[open],[aria-modal="true"]') ||
        (e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,select,[contenteditable=true]"))
      )
        return;
      e.preventDefault();
      open();
    };
    window.addEventListener("keydown", keydown);
    window.addEventListener("branch:find", open);
    return () => {
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("branch:find", open);
    };
  }, [workspace]);
  return shown ? (
    <Suspense
      fallback={
        <span role="status" className="sr-only">
          Opening search…
        </span>
      }
    >
      <Palette close={() => show(false)} />
    </Suspense>
  ) : null;
}
