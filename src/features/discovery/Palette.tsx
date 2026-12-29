import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useAuth } from "@/lib/auth-context";
import { commands, search, suggestion, type Destination } from "./directory";
import "./palette.css";
import { useFestival } from "@/features/infinia/Action";
export default function Palette({
  close,
  initialScope,
}: {
  close: () => void;
  initialScope: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Destination[]>([]);
  const [phase, setPhase] = useState("loading");
  const [scope, setScope] = useState(initialScope);
  const [index, select] = useState(0);
  const { hasWorkspace, workspacePath } = useAuth();
  const navigate = useNavigate();
  const { action } = useFestival();
  const personal = action.href === "/my-infinia";
  const actionable = personal || action.href.startsWith("/register/");
  const scoped: Destination[] = [
    ...commands.map((c) =>
      c.href === "/my-infinia" && personal
        ? {
            ...c,
            title: action.label.split(" • ")[0]!,
            aliases: `${c.aliases} my infinia`,
          }
        : c,
    ),
    ...(hasWorkspace
      ? [
          {
            title: "IEEE Workspace",
            section: "Staff",
            href: workspacePath,
            aliases: "admin desk",
          },
        ]
      : []),
    ...items,
  ].filter((item) => {
    if (scope === "ExeCom") return item.kind === "person";
    if (scope === "Societies") return item.kind === "society";
    if (scope === "Events") return item.kind === "event";
    return true;
  });
  const quick = !query.trim() && scope === "All";
  const paths = [
    actionable ? action.href : "/infinia",
    "/my-events",
    "/infinia#days",
    "/infinia#campus",
    "/verify",
    "/infinia#post",
  ];
  const matches = quick
    ? paths.flatMap((path) => {
        const item = scoped.find((c) => c.href === path);
        return item
          ? [item]
          : path === action.href
            ? [{ title: action.label, href: path, section: "Tech fest" }]
            : [];
      })
    : search(scoped, query);
  if (personal && !quick) {
    const place = matches.findIndex((c) => c.href === action.href);
    if (place > 0 && /ticket|pass|receipt|payment|qr/i.test(query)) {
      matches.unshift(...matches.splice(place, 1));
    }
  }
  const results = matches;
  const hint =
    !results.length && phase === "ready"
      ? suggestion(scoped, query)
      : undefined;
  const active = Math.min(index, results.length - 1);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    input.current?.focus();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6500);
    let live = true;
    fetch("/search-index.json", {
      credentials: "omit",
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!Array.isArray(data)) throw Error();
        if (live) {
          setItems(data);
          setPhase("ready");
          select(0);
        }
      })
      .catch(() => {
        if (live) setPhase("error");
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      live = false;
      controller.abort();
      clearTimeout(timeout);
      dialog.close();
    };
  }, []);
  useEffect(() => {
    document
      .getElementById(`find-${active}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active, query]);
  function dismiss() {
    // Native close restores focus immediately, but queues its close event.
    // Clear the mounted palette now so the next shortcut can reopen it.
    ref.current?.close();
    close();
  }
  function go(item: Destination) {
    dismiss();
    const transition =
      !item.href.includes("#") &&
      !/^\/(my-|register|payment|ticket|admin)/.test(item.href);
    void Promise.resolve(
      navigate(item.href, { viewTransition: transition }),
    ).then(() => {
      if (item.href.endsWith("#plan"))
        window.dispatchEvent(new Event("branch:plan"));
    });
  }
  return (
    <dialog
      ref={ref}
      className="branch-find"
      aria-label="Search IEEE Sahrdaya"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onClose={(e) => {
        if (!e.currentTarget.open) close();
      }}
    >
      <header>
        <span aria-hidden="true">⌕</span>
        <input
          ref={input}
          value={query}
          maxLength={100}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls="find-list"
          aria-activedescendant={active >= 0 ? `find-${active}` : undefined}
          autoComplete="off"
          aria-label="Search pages, events, ExeCom and societies"
          placeholder="Find people, societies, events…"
          onChange={(e) => {
            setQuery(e.target.value);
            select(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !results.length) return;
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              select(
                (active + (e.key === "ArrowUp" ? -1 : 1) + results.length) %
                  results.length,
              );
            }
            if (e.key === "Enter") {
              e.preventDefault();
              go(results[active]!);
            }
          }}
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            className="clear-find"
            onClick={() => {
              setQuery("");
              select(0);
              input.current?.focus();
            }}
          >
            Clear
          </button>
        )}
        <button type="button" aria-label="Close search" onClick={dismiss}>
          ×
        </button>
      </header>
      <div className="find-filters" role="group" aria-label="Search in">
        {["All", "Events", "ExeCom", "Societies"].map((label) => (
          <button
            type="button"
            key={label}
            aria-pressed={scope === label}
            onClick={() => {
              setScope(label);
              select(0);
              input.current?.focus();
              document.getElementById("find-list")?.scrollTo(0, 0);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="find-info" role="status">
        {phase === "error"
          ? "Directory unavailable · Page shortcuts only"
          : phase === "loading"
            ? "Loading the public directory…"
            : quick
              ? "Quick actions"
              : results.length
                ? `${results.length} ${results.length === 1 ? "result" : "results"}`
                : "No matches. Try a shorter name or “help”."}
      </div>
      {hint && (
        <button
          type="button"
          className="find-hint"
          onClick={() => {
            setQuery(hint);
            select(0);
            input.current?.focus();
          }}
        >
          Did you mean <strong>{hint}</strong>?
        </button>
      )}
      <div role="listbox" aria-label="Search results" id="find-list">
        {results.map((item, i) => (
          <button
            type="button"
            key={item.href}
            id={`find-${i}`}
            tabIndex={-1}
            role="option"
            aria-selected={active === i}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => go(item)}
          >
            <span>{highlight(item.title, query)}</span>
            <small>{item.section}</small>
            <span aria-hidden="true">↗</span>
          </button>
        ))}
      </div>
      <footer>
        ↑ ↓ Move &nbsp; · &nbsp; Enter to open &nbsp; · &nbsp; Esc to close
      </footer>
    </dialog>
  );
}

function highlight(title: string, query: string) {
  const term = query.trim().toLowerCase();
  const at = title.toLowerCase().indexOf(term);
  return !term || at === -1 ? (
    title
  ) : (
    <>
      {title.slice(0, at)}
      <mark>{title.slice(at, at + term.length)}</mark>
      {title.slice(at + term.length)}
    </>
  );
}
