import {
  Building2, Calendar, ChevronRight, LayoutDashboard, LogOut, Moon, ScanLine, ShieldCheck, Sun, Users, WalletCards, X,
} from "lucide-react";
import { Link, useLocation } from "react-router";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";
import type { WorkspaceCapability, WorkspaceMe } from "@/lib/workspace-permissions";
import { roleLabel } from "@/lib/workspace-permissions";

type IconType = React.ComponentType<{ className?: string }>;
interface NavItem {
  label: string;
  href: string;
  icon: IconType;
  capability?: WorkspaceCapability;
  branchOnly?: boolean;
  platformAdminOnly?: boolean;
}
interface NavGroup { label: string; items: NavItem[] }

/**
 * Seven destinations. Everything else is a tab inside one of them.
 *
 * The workspace used to expose twenty-one pages, several of which were the same
 * question asked in a different shape (registrations here, attendees there,
 * certificates twice). Each destination below owns one workspace; the check-in
 * desk stays its own route because it is a camera-driven tool, not a report.
 */
const GROUPS: NavGroup[] = [
  { label: "Operate", items: [
    { label: "Overview", href: "/admin", icon: LayoutDashboard, capability: "registrations.view" },
    { label: "Events", href: "/admin/events", icon: Calendar, capability: "events.view" },
    { label: "Finance", href: "/admin/finance", icon: WalletCards, capability: "finance.view", branchOnly: true },
    { label: "Check-in", href: "/admin/check-in", icon: ScanLine, capability: "checkin.manage" },
  ]},
  { label: "Organisation", items: [
    { label: "People", href: "/admin/people", icon: Users },
    { label: "Website", href: "/admin/website", icon: Building2, capability: "societies.view" },
    { label: "Settings", href: "/admin/settings", icon: ShieldCheck, capability: "technical.manage", branchOnly: true },
  ]},
];

function visible(item: NavItem, workspace: WorkspaceMe, legacyRole: string): boolean {
  if (item.platformAdminOnly) return legacyRole === "admin";
  // A destination with no declared capability is part of the workspace itself:
  // `People` is reachable by anyone who can already open the workspace, and each
  // tab inside it decides what that caller may actually see.
  if (!item.capability) return workspace.hasWorkspace;
  const source = item.branchOnly ? workspace.branchCapabilities : workspace.capabilities;
  return source.includes(item.capability);
}

function workspaceTitle(workspace: WorkspaceMe, legacyRole: string): string {
  if (legacyRole === "admin") return "Platform Administrator";
  const assignment = workspace.assignments.find((item) => item.active);
  if (assignment) return assignment.title || roleLabel(assignment.roleCode);
  if (legacyRole === "chair") return "Society Chair · legacy";
  if (legacyRole === "content") return "Content Team · legacy";
  return "Workspace member";
}

interface AdminSidebarProps {
  open: boolean;
  onClose: () => void;
  userRole: string;
  userEmail?: string;
  workspace: WorkspaceMe;
  theme: "light" | "dark";
  onThemeToggle: () => void;
}

export function AdminSidebar({ open, onClose, userRole, userEmail, workspace, theme, onThemeToggle }: AdminSidebarProps) {
  const location = useLocation();
  const { signOut } = useAuth();
  return <>
    {open && <button type="button" className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden vh-safe-top" onClick={onClose} aria-label="Close sidebar overlay" />}
    <aside id="primary-sidebar" aria-label="IEEE Workspace navigation" className={cn(
      "fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground drawer-slide lg:w-64 lg:translate-x-0",
      open ? "translate-x-0" : "-translate-x-full",
    )}>
      <div className="flex h-18 items-center justify-between border-b border-sidebar-border px-6 vh-safe-top">
        <Link to="/" onClick={onClose} className="inline-flex flex-col items-start" aria-label="IEEE Sahrdaya home">
          <span className="inline-flex items-center gap-3">
            <img src="/emblem.png" alt="" aria-hidden="true" className="h-11 w-11 shrink-0 object-contain dark:invert" />
            <span className="flex flex-col leading-[1.15] text-foreground">
              <span className="font-pixel text-sm">IEEE</span>
              <span className="font-pixel text-sm">Sahrdaya</span>
            </span>
          </span>
          <span className="mt-1.5 pl-14 text-xs font-medium text-sidebar-foreground">Workspace</span>
        </Link>
        <button type="button" className="vh-touch flex h-9 w-9 items-center justify-center rounded-lg text-sidebar-foreground hover:bg-sidebar-accent lg:hidden" onClick={onClose} aria-label="Close sidebar"><X className="h-4 w-4" /></button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4">
        <div className="space-y-5">
          {GROUPS.map((group) => {
            const items = group.items.filter((item) => visible(item, workspace, userRole));
            if (!items.length) return null;
            return <section key={group.label}>
              <p className="mb-1.5 px-3 text-xs font-medium uppercase text-sidebar-foreground">{group.label}</p>
              <ul className="space-y-0.5">{items.map((item) => {
                const Icon = item.icon;
                const href = item.href.replace(/\/$/, "");
                const path = location.pathname.replace(/\/$/, "");
                const active = path === href || (href !== "/admin" && path.startsWith(`${href}/`));
                return <li key={item.href}><Link to={item.href} prefetch="intent" onClick={onClose} aria-current={active ? "page" : undefined} className={cn(
                  "group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors",
                  active ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                )}>
                  <Icon className={cn("h-4 w-4 shrink-0", active ? "text-sidebar-accent-foreground" : "text-sidebar-foreground group-hover:text-sidebar-accent-foreground")} />
                  <span className="flex-1 truncate">{item.label}</span>{active && <ChevronRight className="h-3 w-3 text-sidebar-foreground" />}
                </Link></li>;
              })}</ul>
            </section>;
          })}
        </div>
      </nav>

      <div className="border-t border-sidebar-border p-3">
        <div className="mb-2 flex items-center gap-3 px-3 py-2">
          <div className="min-w-0 flex-1"><div className="truncate text-xs font-medium text-foreground">{workspaceTitle(workspace, userRole)}</div>{userEmail && <div className="truncate text-xs text-sidebar-foreground">{userEmail}</div>}</div>
          <button type="button" onClick={onThemeToggle} className="vh-touch flex h-8 w-8 items-center justify-center rounded-lg text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>{theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}</button>
        </div>
        <button type="button" onClick={signOut} className="group flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"><LogOut className="h-4 w-4" />Sign out</button>
      </div>
    </aside>
  </>;
}
