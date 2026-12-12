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
import { AlignJustify, ArrowUpRight, LogOut, Menu, Moon, Search, Sun, X } from "lucide-react";
import { AppProviders } from "@/components/app-providers";
import { useAuth } from "@/lib/auth-context";
import { preferredWorkspacePath, requireWorkspace } from "@/server/admin/guard";
import { adminMeta } from "@/lib/admin-meta";
import { destinations, readPreference, remember } from "@/lib/desk";
import type { loader as find } from "./admin.find";
import "@/features/admin/desk.css";

export const meta = () => adminMeta("Branch desk");
export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace, actor, name } = await requireWorkspace(request);
  const prefs = (key: string) => readPreference(request.headers.get("Cookie") || "", actor.id, key);
  const job = workspace.assignments[0];
  const role = job
    ? [job.title || job.roleCode.replaceAll("_", " "), job.societyName || job.eventTitle]
        .filter(Boolean)
        .join(" · ")
    : { admin: "Platform administrator", chair: "Society chair", content: "Content editor" }[actor.role] ||
      "Branch team";
  return {
    id: actor.id,
    name,
    role,
    links: destinations(workspace),
    home: preferredWorkspacePath(workspace),
    light: prefs("theme") === "light",
    compact: prefs("density") === "compact",
  };
}
type Desk = Awaited<ReturnType<typeof loader>>;
export default function Admin() {
  const data = useLoaderData<typeof loader>();
  return (
    <AppProviders key={data.id}>
      <DeskShell {...data} />
    </AppProviders>
  );
}
function DeskShell({ id, name, role, links, home, light, compact }: Desk) {
  const { signOut, status, user } = useAuth();
  const { pathname } = useLocation();
  const nav = useNavigation();
  const modal = useRef<HTMLDialogElement>(null);
  const [panel, open] = useState("");
  const [day, setDay] = useState(light);
  const [dense, setDense] = useState(compact);
  const show = (type: string) => {
    open(type);
    modal.current?.showModal();
  };
  useEffect(() => {
    if (status === "unauthenticated" || (user && user.id !== id)) window.location.replace("/");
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
    if (
      /^\/admin\/(events|registrations)\/[\w-]+$/.test(pathname) &&
      !["new", "registrations", "certificates"].includes(pathname.split("/").pop()!)
    ) {
      const prior = readPreference(document.cookie, id, "recent").split(",");
      remember(id, "recent", [...new Set([pathname, ...prior])].slice(0, 5).join(","));
    }
  }, [pathname, id]);
  const current = links
    .filter((l) => pathname === l.to.split("?")[0] || pathname.startsWith(`${l.to.split("?")[0]}/`))
    .at(-1);
  const menu = (
    <aside aria-label="IEEE Workspace navigation">
      <nav className="desk-nav">
        {links.map((l) => (
          <Link
            key={l.to}
            to={l.to}
            aria-current={current === l ? "page" : undefined}
            onClick={() => modal.current?.close()}
          >
            {l.label}
          </Link>
        ))}
      </nav>
    </aside>
  );
  const identity = (
    <>
      <span className="monogram">
        {name
          .split(/\s+/)
          .slice(0, 2)
          .map((x) => x[0])
          .join("")
          .toUpperCase()}
      </span>
      <span className="identity">
        {name}
        <small>{role}</small>
      </span>
    </>
  );
  return (
    <div className={`desk ${day ? "" : "dark"}`} data-compact={dense}>
      <header className="mast">
        <div className="desk-width">
          <div className="mast-row">
            <button className="small-menu" aria-label="Open sidebar" onClick={() => show("Workspace")}>
              <Menu />
            </button>
            <Link to={home} className="desk-mark">
              <img src="/emblem.png" alt="" width="34" height="34" />
              IEEE Sahrdaya
            </Link>
            <button className="find" onClick={() => show("Find")} aria-label="Search workspace">
              <Search size={17} />
              <span>Find in workspace</span>
              <kbd>⌘ K</kbd>
            </button>
            <button className="owner" onClick={() => show("Preferences")} aria-label={`Preferences for ${name}`}>
              {identity}
            </button>
          </div>
          <div className="wide-menu">{menu}</div>
        </div>
      </header>
      {nav.state !== "idle" && (
        <div className="working" role="status">
          {nav.state === "submitting" ? "Saving…" : "Loading…"}
        </div>
      )}
      <main className="desk-width" data-page-content tabIndex={-1}>
        <Outlet key={pathname} context={{ id, name, role }} />
      </main>
      <dialog className="desk-dialog" ref={modal} aria-label={panel} onClose={() => open("")}>
        <div className="flex items-center justify-between mb-4">
          <strong>{panel}</strong>
          <button aria-label="Close" onClick={() => modal.current?.close()}>
            <X size={20} />
          </button>
        </div>
        {panel === "Workspace" && menu}
        {panel === "Find" && <Finder links={links} close={() => modal.current?.close()} />}
        {panel === "Preferences" && (
          <div className="commands">
            <div className="owner">{identity}</div>
            <button
              onClick={() => {
                remember(id, "theme", day ? "dark" : "light");
                setDay(!day);
              }}
            >
              {day ? <Moon /> : <Sun />}Switch to {day ? "dark" : "light"} mode
            </button>
            <button
              onClick={() => {
                remember(id, "density", dense ? "normal" : "compact");
                setDense(!dense);
              }}
            >
              <AlignJustify />
              Use {dense ? "comfortable" : "compact"} rows
            </button>
            <Link to="/">
              Visit branch website <ArrowUpRight />
            </Link>
            <button onClick={signOut}>
              <LogOut />
              Sign out
            </button>
          </div>
        )}
      </dialog>
    </div>
  );
}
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
      const t = setTimeout(() => void load(`/admin/find?q=${encodeURIComponent(q)}`), 160);
      return () => clearTimeout(t);
    }
  }, [q, load]);
  const matches = links.filter((l) => l.label.toLowerCase().includes(q.toLowerCase()));
  const records = q === data?.q ? data.results : [];
  const keys = (event: React.KeyboardEvent<HTMLElement>) => {
    const items = [...event.currentTarget.parentElement!.querySelectorAll<HTMLElement>("input,a")];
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
      <input
        onKeyDown={keys}
        type="search"
        ref={input}
        aria-label="Find in workspace"
        placeholder="Type a name, ticket or tool"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
      />
      {matches.map((l) => (
        <Link key={l.to} to={l.to} onKeyDown={keys} onClick={close}>
          {l.label}
        </Link>
      ))}
      {records.map((l, i) => (
        <Link key={i} to={l.to} onKeyDown={keys} onClick={close}>
          {l.label}
          <small>{l.detail}</small>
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
