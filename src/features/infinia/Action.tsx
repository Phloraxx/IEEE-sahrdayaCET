import { useEffect, useState } from "react";
import "./pixel-action.css";
import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router";
import { useAuth } from "@/lib/auth-context";
import { explore, type Mode } from "@/lib/festival";

export type Workshop = {
  id: string;
  title: string;
  instructor: string;
  prerequisites: string;
  venue: string;
  start: string;
  end: string;
  left: number | null;
};
type Snapshot = {
  action: typeof explore;
  mode: Mode;
  workshops?: Workshop[];
  notice?: string;
  workshopState?: "soon" | "open" | "paused" | "closed" | "ended" | "offline";
};
const initial: Snapshot = { action: explore, mode: "teaser" };
export function useFestival(guide = false) {
  const { status, user } = useAuth();
  const identity = user?.id ?? status;
  const [current, set] = useState<{ key: string; data: Snapshot }>();
  const key = `${identity}:${guide}`;
  useEffect(() => {
    if (status === "loading") return;
    let controller: AbortController;
    async function refresh() {
      if (document.hidden) return;
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const response = await fetch(
          guide ? "/api/session?festival=3&guide=1" : "/api/session?festival=3",
          {
            cache: "no-store",
            signal,
          },
        );
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!signal.aborted)
          set({ key, data: data.owner === identity ? data : initial });
      } catch {
        if (!signal.aborted)
          set({
            key,
            data: {
              ...initial,
              notice: "Cannot check registration right now. Please refresh.",
              workshopState: "offline",
            },
          });
      }
    }
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refresh, 60000);
    return () => {
      controller?.abort();
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(timer);
    };
  }, [identity, key, status, guide]);
  return current?.key === key ? current.data : initial;
}
export function FestivalAction() {
  const { action, mode } = useFestival();
  if (mode === "archived") return null;
  const siteOnly = action.href === explore.href;
  return (
    <div className="festival-home-links">
      <Link
        to={explore.href}
        className="festival-action festival-action-home"
        aria-label={explore.label}
        viewTransition
      >
        <img
          className="festival-home-pip"
          src="/media/infinia/3/pip.png"
          width="28"
          height="37"
          alt=""
        />
        <span>Explore</span>
        <img
          className="festival-home-logo"
          src="/media/infinia/3/wordmark.svg"
          width="150"
          height="18"
          alt="INFINIA 3.0"
        />
        <svg viewBox="0 0 12 12" aria-hidden="true">
          <path
            d="M5 0h2v8h2V6h2v2H9v2H7v2H5v-2H3V8H1V6h2v2h2Z"
            fill="currentColor"
          />
        </svg>
      </Link>
      {!siteOnly ? (
        <Link
          className="festival-home-next"
          to={action.href}
          aria-label={action.label}
        >
          {action.label.split(" • ")[0]}
          <ArrowUpRight size={17} aria-hidden="true" />
        </Link>
      ) : action.label !== explore.label ? (
        <span className="festival-home-note">
          {action.label.split(" • ")[0]}
        </span>
      ) : null}
    </div>
  );
}
