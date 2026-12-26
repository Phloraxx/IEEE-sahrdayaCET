import { Input } from "@/components/ui/input";
import { RouteSkeleton } from "@/components/admin/route-skeleton";
import {
  Link,
  Outlet,
  isRouteErrorResponse,
  useFetcher,
  useLoaderData,
  useLocation,
  useNavigation,
  useRouteError,
  type LoaderFunctionArgs,
} from "react-router";
import { useEffect, useRef, useState } from "react";
import { SelectPopperContext } from "@/components/ui/select";
import { Dialog, DialogTitle, DialogContent } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { RecordSheet } from "@/components/admin/record-sheet";
import { Tooltip } from "radix-ui";
import {
  LayoutDashboard,
  Plus,
  CalendarDays,
  ContactRound,
  ScanLine,
  WalletCards,
  Mail,
  Database,
  Award,
  Users,
  Building2,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronsUpDown,
  AlignJustify,
  ArrowUpRight,
  LogOut,
  Menu,
  Moon,
  Search,
  Sun,
  Compass,
} from "lucide-react";
import { AppProviders } from "@/components/app-providers";
import { useAuth } from "@/lib/auth-context";
import { preferredWorkspacePath, requireWorkspace } from "@/server/admin/guard";
import { adminMeta } from "@/lib/admin-meta";
import { destinations, readPreference, remember } from "@/lib/desk";
import type { loader as find } from "./admin.find";
import "@fontsource-variable/dm-sans/index.css";
import "@fontsource/instrument-serif/latin-400.css";
import "@/features/admin/desk.css";
import "@/features/admin/branch.css";
import "@/features/admin/surfaces.css";

export const meta = () => adminMeta("Branch desk");
export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace, actor, name } = await requireWorkspace(request);
  const prefs = (key: string) =>
    readPreference(request.headers.get("Cookie") || "", actor.id, key);
  const job = workspace.assignments[0];
  const role = job
    ? [
        job.title || job.roleCode.replaceAll("_", " "),
        job.societyName || job.eventTitle,
      ]
        .filter(Boolean)
        .join(" · ")
    : {
        admin: "Admin",
        execom: "Execom",
        chair: "Society chair",
        content: "Content editor",
      }[actor.role] || "Branch team";
  return {
    create:
      workspace.branchCapabilities.includes("events.create") ||
      workspace.assignments.some(
        (a) =>
          a.scopeType === "society" && a.capabilities.includes("events.create"),
      ),
    id: actor.id,
    name,
    role,
    links: destinations(workspace),
    home: preferredWorkspacePath(workspace),
    light: prefs("theme") !== "dark",
    collapsed: prefs("rail") === "closed",
    compact: prefs("density") === "compact",
  };
}
type Desk = Awaited<ReturnType<typeof loader>>;
export default function Admin() {
  const data = useLoaderData<typeof loader>();
  return (
    <AppProviders key={data.id}>
      <SelectPopperContext.Provider value>
        <DeskShell {...data} />
      </SelectPopperContext.Provider>
    </AppProviders>
  );
}
function DeskShell({
  create,
  id,
  name,
  role,
  links,
  home,
  light,
  compact,
  collapsed,
}: Desk) {
  const { signOut, status, user } = useAuth();
  const { pathname, search } = useLocation();
  const [mini, setMini] = useState(collapsed);
  const nav = useNavigation();
  const shell = useRef<HTMLDivElement>(null);
  // Menus are portalled outside the shell. Keep the page out of the tab
  // order while a menu is expanded, not during its closing animation.
  useEffect(() => {
    const root = shell.current;
    if (!root) return;
    const observer = new MutationObserver(() => {
      root.inert = Boolean(
        root.querySelector(
          ':is([data-slot="select-trigger"],[data-slot="dropdown-menu-trigger"])[aria-expanded="true"]',
        ),
      );
    });
    observer.observe(root, {
      subtree: true,
      attributeFilter: ["aria-expanded"],
    });
    return () => {
      observer.disconnect();
      root.inert = false;
    };
  }, [pathname]);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const [panel, open] = useState("");
  const [day, setDay] = useState(light);
  const [dense, setDense] = useState(compact);
  const show = (type: string) => {
    if (
      document.querySelector(
        '[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]',
      )
    )
      return;
    open(type);
  };
  useEffect(() => {
    if (status === "unauthenticated" || (user && user.id !== id))
      window.location.replace("/");
  }, [status, user, id]);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        show("Find");
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", !day);
    return () => root.classList.remove("dark");
  }, [day]);
  useEffect(() => {
    // Recent visits: event/registration detail pages, plus the inline
    // registration detail (?detail=/?registration=) so opening a registration
    // inline still records that registration as recently visited.
    const params = new URLSearchParams(search);
    const detailId = params.get("detail") || params.get("registration") || "";
    const isDetailPath =
      /^\/admin\/(events|registrations)\/[\w-]+$/.test(pathname) &&
      !["new", "registrations", "certificates"].includes(
        pathname.split("/").pop()!,
      );
    const isInlineDetail =
      detailId &&
      (pathname === "/admin/events/registrations" ||
        pathname === "/admin/finance" ||
        /^\/admin\/events\/[\w-]+$/.test(pathname));
    if (isDetailPath || isInlineDetail) {
      const entry =
        isInlineDetail && !isDetailPath
          ? `${pathname}?detail=${detailId}`
          : pathname;
      const prior = readPreference(document.cookie, id, "recent").split(",");
      remember(
        id,
        "recent",
        [...new Set([entry, ...prior])].slice(0, 5).join(","),
      );
    }
  }, [pathname, search, id]);
  const destination =
    nav.state === "loading" &&
    !nav.formMethod &&
    nav.location.pathname !== pathname
      ? nav.location.pathname
      : "";
  const [pending, setPending] = useState("");
  useEffect(() => {
    if (!destination) return;
    const handle = setTimeout(() => setPending(destination), 240);
    return () => {
      clearTimeout(handle);
      setPending("");
    };
  }, [destination]);
  const waiting = Boolean(destination && pending === destination);
  const activePath = pathname.startsWith("/admin/registrations/")
    ? "/admin/events/registrations"
    : pathname;
  const current = links
    .filter(
      (l) =>
        activePath === l.to.split("?")[0] ||
        activePath.startsWith(`${l.to.split("?")[0]}/`),
    )
    .at(-1);
  const tools = [
    ...links,
    ...(create ? [{ label: "New event", to: "/admin/events/new" }] : []),
    ...(links.some((l) => l.label === "Database")
      ? [
          { label: "Finance", to: "/admin/finance" },
          { label: "Activity log", to: "/admin/database?table=activity" },
          { label: "Execom directory", to: "/admin/people?tab=execom" },
        ]
      : []),
  ];
  const menu = (compactNav = false) => (
    <aside aria-label="IEEE Workspace navigation">
      <nav className="desk-nav">
        {["Workspace", "Outreach", "Branch"].map((group) => {
          const entries = links.filter(
            (l) =>
              (["People", "Societies", "Settings", "Database"].includes(l.label)
                ? "Branch"
                : ["Mail", "Certificates"].includes(l.label)
                  ? "Outreach"
                  : "Workspace") === group,
          );
          if (!entries.length) return null;
          return (
            <div className="nav-group" key={group}>
              <span aria-hidden="true">{group}</span>
              {entries.map((l) => {
                const Icon = icons[l.label] || LayoutDashboard;
                const link = (
                  <Link
                    key={l.to}
                    prefetch="intent"
                    to={l.to}
                    aria-label={l.label}
                    aria-current={current === l ? "page" : undefined}
                    onClick={() => open("")}
                  >
                    <Icon size={18} strokeWidth={1.8} />
                    <span>{l.label}</span>
                  </Link>
                );
                return compactNav ? (
                  <Tooltip.Root key={l.to}>
                    <Tooltip.Trigger asChild>{link}</Tooltip.Trigger>
                    <Tooltip.Portal>
                      <Tooltip.Content
                        className="rail-tip"
                        side="right"
                        sideOffset={10}
                      >
                        {l.label}
                      </Tooltip.Content>
                    </Tooltip.Portal>
                  </Tooltip.Root>
                ) : (
                  link
                );
              })}
            </div>
          );
        })}
      </nav>
    </aside>
  );
  const monogram = name.split(/\s+/).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  const identity = (
    <>
      <span className="monogram">{monogram}</span>
      <span className="identity">
        {name}
        <small>{role}</small>
      </span>
    </>
  );
  return (
    <div
      ref={shell}
      className={`desk ${day ? "" : "dark"}`}
      data-compact={dense}
      data-mini={mini}
    >
      <header className="mast">
        <button
          className="small-menu"
          aria-label="Open sidebar"
          onClick={() => show("Workspace")}
        >
          <Menu size={20} />
        </button>
        <Link to={home} className="desk-mark" aria-label="IEEE Sahrdaya Student Branch">
          <img
            src={mini ? "/emblem.png" : "/Ieee.svg"}
            alt=""
            width={mini ? 30 : 79}
            height="30"
          />
          <span>
            Sahrdaya{" "}<small>Student Branch</small>
          </span>
        </Link>
        {create && !["/admin/events", "/admin/events/new"].includes(pathname) && (
          <Link
            to="/admin/events/new"
            className="bd-new"
            aria-label="New event"
          >
            <Plus size={18} />
            <span>New event</span>
          </Link>
        )}
        <button
          ref={searchTrigger}
          className="find"
          onClick={() => show("Find")}
          aria-labelledby="desk-search-label desk-search-keys"
          aria-keyshortcuts="Meta+K Control+K"
        >
          <Search size={16} />
          <span id="desk-search-label">Search</span>
          <kbd id="desk-search-keys">⌘ K</kbd>
        </button>
        <button
          className="theme-toggle"
          aria-label={day ? "Switch to dark theme" : "Switch to light theme"}
          title={day ? "Switch to dark theme" : "Switch to light theme"}
          onClick={() => {
            remember(id, "theme", day ? "dark" : "light");
            setDay(!day);
          }}
        >
          {day ? <Moon size={17} /> : <Sun size={17} />}
          <span>{day ? "Dark mode" : "Light mode"}</span>
        </button>
        <div className="wide-menu">
          <Tooltip.Provider delayDuration={250}>{menu(mini)}</Tooltip.Provider>
        </div>
        <button
          className="rail-toggle"
          onClick={() => {
            remember(id, "rail", mini ? "open" : "closed");
            setMini(!mini);
          }}
          aria-label={mini ? "Expand navigation" : "Collapse navigation"}
        >
          {mini ? (
            <PanelLeftOpen size={17} />
          ) : (
            <>
              <PanelLeftClose size={17} />
              Collapse
            </>
          )}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="owner" aria-label={`Preferences for ${name} · ${monogram}`}>
              <span className="owner-label">{identity}</span>
              <ChevronsUpDown size={15} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="desk-account"
            side="top"
            align="start"
            sideOffset={10}
            collisionPadding={10}
            loop
            aria-label="Preferences"
          >
            <DropdownMenuLabel className="owner-label">
              {identity}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={(e) => {
                e.preventDefault();
                remember(id, "theme", day ? "dark" : "light");
                setDay(!day);
              }}
            >
              {day ? <Moon /> : <Sun />}Switch to {day ? "dark" : "light"} mode
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={(e) => {
                e.preventDefault();
                remember(id, "density", dense ? "normal" : "compact");
                setDense(!dense);
              }}
            >
              <AlignJustify />
              Use {dense ? "comfortable" : "compact"} rows
            </DropdownMenuItem>
            {links.some((l) => l.label === "Database") && (
              <DropdownMenuItem asChild>
                <Link to="/admin/finance">
                  <WalletCards /> Finance &amp; refunds
                </Link>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem asChild>
              <Link to="/">
                <ArrowUpRight />
                Visit branch website
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => void signOut()}
            >
              <LogOut />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      <main
        className="desk-width"
        data-page-content
        tabIndex={-1}
        aria-busy={nav.state !== "idle"}
      >
        <span className="sr-only" aria-live="polite">
          {nav.state === "submitting"
            ? "Saving changes"
            : waiting
              ? "Opening workspace"
              : ""}
        </span>
        {nav.state !== "idle" && <div className="desk-progress" aria-hidden />}
        {waiting && <RouteSkeleton />}
        <div className="desk-page" key={pathname} hidden={waiting}>
          <Outlet context={{ id, name, role }} />
        </div>
      </main>
      {/* One navigation surface at a time: this bottom bar replaces the rail
          at narrow widths (see desk.css); the rail is hidden there. */}
      <nav className="desk-bottomnav" aria-label="Primary">
        {links.slice(0, 4).map((l) => {
          const Icon = icons[l.label] || LayoutDashboard;
          return (
            <Link
              key={l.to}
              to={l.to}
              aria-current={current === l ? "page" : undefined}
              aria-label={l.label === "Registrations" ? "Register · Registrations" : l.label}
            >
              <Icon size={19} strokeWidth={1.8} />
              <span>{l.label === "Registrations" ? "Register" : l.label}</span>
            </Link>
          );
        })}
        {links.length > 4 && (
          <button
            type="button"
            onClick={() => show("Workspace")}
            aria-label="More destinations"
          >
            <Menu size={19} />
            <span>More</span>
          </button>
        )}
      </nav>
      <RecordSheet
        title="Workspace"
        icon={<Compass size={18} />}
        className="workspace-sheet"
        onClose={() => open("")}
      >
        {panel === "Workspace" && (
          <>
            {create && !["/admin/events", "/admin/events/new"].includes(pathname) && (
              <Link
                className="bd-new"
                to="/admin/events/new"
                onClick={() => open("")}
              >
                <Plus size={18} />
                New event
              </Link>
            )}
            {menu()}
          </>
        )}
      </RecordSheet>
      <Dialog
        open={panel === "Find"}
        onOpenChange={(active) => {
          if (!active) open("");
        }}
      >
        <DialogContent
          className="desk-finder"
          aria-hidden={panel === "Find" ? undefined : true}
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (
              !document.querySelector(
                '[data-slot="sheet-content"][data-state="open"]',
              )
            )
              searchTrigger.current?.focus({ preventScroll: true });
          }}
        >
          <DialogTitle>Find</DialogTitle>
          <Finder links={tools} close={() => open("")} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
const icons: Record<string, typeof Users> = {
  "New event": Plus,
  Overview: LayoutDashboard,
  Events: CalendarDays,
  Schedule: CalendarDays,
  Registrations: ContactRound,
  "Check-in": ScanLine,
  Finance: WalletCards,
  Mail,
  Database,
  Certificates: Award,
  People: Users,
  Societies: Building2,
  Settings,
};

function Finder({ links, close }: { links: Desk["links"]; close: () => void }) {
  const [term, setTerm] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const { load, data } = useFetcher<typeof find>();
  const q = term.trim().slice(0, 100);
  useEffect(() => {
    input.current?.focus();
  }, []);
  useEffect(() => {
    if (q.length >= 2) {
      const t = setTimeout(
        () => void load(`/admin/find?q=${encodeURIComponent(q)}`),
        160,
      );
      return () => clearTimeout(t);
    }
  }, [q, load]);
  const matches = links.filter((l) =>
    l.label.toLowerCase().includes(q.toLowerCase()),
  );
  const records = q === data?.q ? data.results : [];
  const keys = (event: React.KeyboardEvent<HTMLElement>) => {
    const items = [
      ...event.currentTarget.parentElement!.querySelectorAll<HTMLElement>(
        "input,a",
      ),
    ];
    const i = items.indexOf(event.target as HTMLElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      items[(i + items.length + delta) % items.length]?.focus();
    }
    if (event.key === "Enter" && i === 0) items[1]?.click();
  };
  return (
    <div className="commands" role="search">
      <Input
        onKeyDown={keys}
        type="search"
        ref={input}
        aria-label="Find in workspace"
        placeholder="Type a name, ticket or tool"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
      />
      {matches.map((l) => {
        const Icon = icons[l.label] || LayoutDashboard;
        return (
          <Link key={l.to} to={l.to} onKeyDown={keys} onClick={close}>
            <Icon size={17} /> {l.label}
          </Link>
        );
      })}
      {records.map((l, i) => (
        <Link key={i} to={l.to} onKeyDown={keys} onClick={close}>
          <Search size={16} />
          <span>
            {l.label}
            <small>{l.detail}</small>
          </span>
        </Link>
      ))}
      <small aria-live="polite">
        {q.length >= 2 && data?.q !== q
          ? "Searching…"
          : !records.length && !matches.length
            ? "No matches. Try another name or ticket."
            : ""}
      </small>
    </div>
  );
}
export function ErrorBoundary() {
  const error = useRouteError();
  const status = isRouteErrorResponse(error) ? error.status : 500;
  return (
    <main className="desk dark grid place-content-center p-6">
      <h1>
        {status === 403
          ? "Access unavailable"
          : status === 404
            ? "Record unavailable"
            : "Unable to load this workspace"}
      </h1>
      <p className="my-4">
        {status === 403
          ? "Your current assignment does not include this area."
          : status === 404
            ? "Check the link or choose another record."
            : "Reload to check the current state before retrying a change."}
      </p>
      <div className="flex gap-5 text-primary">
        <Link to="/admin">My workspace</Link>
        <Link to="/">Branch website</Link>
      </div>
    </main>
  );
}
