import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation } from "react-router";
const Palette = lazy(() => import("./Palette"));
export function Shortcuts() {
  const [shown, show] = useState<string | null>(null);
  const { key, pathname, hash } = useLocation();
  const workspace = /^\/admin(?:\/|$)/.test(pathname);
  useEffect(() => {
    if (workspace || !hash.startsWith("#member-")) return;
    const id = hash.slice(1);
    const focus = () => {
      const card = document.getElementById(id);
      if (!card) return false;
      card.focus({ preventScroll: true });
      card.scrollIntoView({ block: "center", behavior: "instant" });
      return true;
    };
    if (focus()) return;
    const observer = new MutationObserver(() => {
      if (focus()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = window.setTimeout(() => observer.disconnect(), 3000);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [hash, key, workspace]);
  useEffect(() => {
    show(null);
  }, [key]);
  useEffect(() => {
    // The staff workspace owns its own capability-scoped Find shortcut.
    if (workspace) return;
    const open = (e?: Event) =>
      show(
        e instanceof CustomEvent && typeof e.detail === "string"
          ? e.detail
          : "All",
      );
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
      <Palette initialScope={shown} close={() => show(null)} />
    </Suspense>
  ) : null;
}
