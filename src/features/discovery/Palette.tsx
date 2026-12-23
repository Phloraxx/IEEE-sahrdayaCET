import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useAuth } from "@/lib/auth-context";
import { commands, search, type Destination } from "./directory";
import "./palette.css";
export default function Palette({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Destination[]>([]);
  const [phase, setPhase] = useState("loading");
  const [scope, setScope] = useState("All");
  const [index, select] = useState(0);
  const { hasWorkspace, workspacePath } = useAuth();
  const navigate = useNavigate();
  const results = search(
    [
      ...commands,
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
      if (scope === "ExeCom") return item.href.startsWith("/societies#member-");
      if (scope === "Societies") return item.section === "Society";
      if (scope === "Events") return item.href.startsWith("/events/");
      return true;
    }),
    query,
  );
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
    void navigate(item.href, { viewTransition: true });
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
        <button
          type="button"
          aria-label="Close search"
          onClick={dismiss}
        >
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
            : results.length
              ? `${results.length} ${results.length === 1 ? "result" : "results"}`
              : "No matches. Try a shorter name or “help”."}
      </div>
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
            <span>{item.title}</span>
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
