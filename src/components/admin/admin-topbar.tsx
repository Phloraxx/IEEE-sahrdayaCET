import { useEffect, useMemo, useState } from "react";
import { Menu, Plus, Search } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router";
import { cn } from "@/lib/utils";
import type { WorkspaceMe } from "@/lib/workspace-permissions";

interface AdminTopbarProps { onOpenSidebar: (e: React.MouseEvent<HTMLElement>) => void; sidebarOpen: boolean; isNavigating: boolean; workspace: WorkspaceMe; }
/**
 * The seven destinations, longest prefix first so a sub-route names its parent.
 * A retired address never reaches this component: it is a redirect on the server.
 */
const LABELS: [string, string][] = [
  ["/admin/events", "Events"],
  ["/admin/people", "People"],
  ["/admin/finance", "Finance"],
  ["/admin/website", "Website"],
  ["/admin/settings", "Settings"],
  ["/admin/check-in", "Check-in"],
  ["/admin", "Overview"],
];

export function AdminTopbar({ onOpenSidebar, sidebarOpen, isNavigating, workspace }: AdminTopbarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [environment, setEnvironment] = useState("WORKSPACE");
  useEffect(() => {
    const host = window.location.hostname;
    setEnvironment(host.startsWith("staging.") ? "STAGING" : host === "ieeesahrdaya.com" || host === "www.ieeesahrdaya.com" ? "PRODUCTION" : "LOCAL");
  }, []);
  const page = useMemo(() => {
    // `/admin` is a prefix of everything, so it is matched last.
    const match = LABELS.find(([prefix]) => prefix !== "/admin" && (location.pathname === prefix || location.pathname.startsWith(`${prefix}/`)));
    return match?.[1] ?? "Overview";
  }, [location.pathname]);
  const search = (e: React.FormEvent) => { e.preventDefault(); const value = query.trim(); if (value) navigate(`/admin/events/registrations?q=${encodeURIComponent(value)}`); };
  return <>
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-card/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-card/80 lg:h-16 lg:px-6 vh-safe-top">
      <button type="button" className="vh-touch flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden" onClick={onOpenSidebar} aria-label="Open sidebar" aria-expanded={sidebarOpen} aria-controls="primary-sidebar"><Menu className="h-4 w-4" /></button>
      <div className="min-w-0"><div className="truncate text-sm font-semibold">{page}</div></div>
      <span className={cn("hidden rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider sm:inline-flex", environment === "PRODUCTION" ? "border-destructive/30 text-destructive" : "border-primary/25 text-primary dark:text-[#9d94ff]")}>{environment}</span>
      {workspace.capabilities.includes("registrations.view") ? <form onSubmit={search} className="ml-auto hidden w-full max-w-sm md:block"><div className="relative"><Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" /><input value={query} onChange={(e) => setQuery(e.target.value)} className="h-9 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-sm shadow-none outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/25" placeholder="Search attendee, email, phone or ticket…" aria-label="Search registrations" /></div></form> : <div className="ml-auto" />}
      {workspace.capabilities.includes("events.create") && <Link to="/admin/events/new" className="hidden h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 sm:inline-flex"><Plus className="h-3.5 w-3.5" />New event</Link>}
    </header>
    <div className={cn("fixed inset-x-0 top-0 z-50 h-0.5 bg-primary/15 transition-opacity duration-300 lg:left-64", isNavigating ? "opacity-100" : "opacity-0")} aria-hidden="true"><div className="loading-bar-fill h-full w-1/3 bg-primary" /></div>
  </>;
}
