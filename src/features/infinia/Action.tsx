import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Link, useLocation } from "react-router";
import { useAuth } from "@/lib/auth-context";
import { explore, type Mode } from "@/lib/festival";

type Snapshot = { action: typeof explore; mode: Mode };
const initial: Snapshot = { action: explore, mode: "teaser" };
const CampaignContext = createContext(initial);
export const useCampaign = () => useContext(CampaignContext);
export function CampaignProvider({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  const { pathname } = useLocation();
  const identity = user?.id ?? status;
  const [current, set] = useState<{ key: string; data: Snapshot }>();
  const key = `${identity}:${pathname}`;
  useEffect(() => {
    if (status === "loading" || pathname.startsWith("/admin")) return;
    let controller: AbortController;
    async function refresh() {
      if (document.hidden) return;
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const response = await fetch("/api/session?festival=3", {
          cache: "no-store",
          signal,
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!signal.aborted)
          set({ key, data: data.owner === identity ? data : initial });
      } catch {
        if (!signal.aborted) set({ key, data: initial });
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
  }, [identity, key, status, pathname]);
  return (
    <CampaignContext.Provider
      value={current?.key === key ? current.data : initial}
    >
      {children}
    </CampaignContext.Provider>
  );
}
export function FestivalAction({
  placement,
}: {
  placement: "hero" | "page" | "events";
}) {
  const { action, mode } = useCampaign();
  if (mode === "archived" && placement !== "page") return null;
  const jump = placement === "page" && action.href === "/infinia";
  const button = (
    <Link
      to={jump ? "#festival-news" : action.href}
      aria-label={
        !jump && action.label.includes("Do not pay twice")
          ? action.label
          : undefined
      }
      className="inline-flex min-h-11 max-w-full items-center justify-center gap-3 rounded-full bg-[#4e28ae] px-5 py-3 text-center text-sm font-bold text-white shadow-sm hover:bg-[#331777] focus-visible:outline-2 focus-visible:outline-offset-4"
    >
      {jump ? "Festival updates" : action.label.split(" • ")[0]}
      <span aria-hidden>↗</span>
    </Link>
  );
  if (placement === "hero")
    return (
      <div className="relative z-10 -mt-3 px-5 text-center [@media(max-height:480px)]:hidden">
        {button}
      </div>
    );
  if (placement === "page")
    return <div className="festival-shortcut">{button}</div>;
  return (
    <aside className="ev-wrap my-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#4e28ae]/20 bg-[#f5f1ff] p-6">
      <Link className="font-bold text-[#331777]" to="/infinia">
        INFINIA 3.0 · Festival preview
      </Link>
      {button}
    </aside>
  );
}
