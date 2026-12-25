import { useEffect, useState } from "react";
import { ArrowUpRight, Check, Copy, Search, MoonStar, Sun } from "lucide-react";
import { useReducedMotion } from "framer-motion";
import { venues, findVenues } from "./venues";
import "./campus.css";
const idOf = (n: number) => `block-${n}`;
export function CampusAtlas({ embedded = false }: { embedded?: boolean }) {
  const [query, setQuery] = useState("");
  const [id, select] = useState(1);
  const [day, setDay] = useState(false);
  const [copy, copied] = useState("");
  const quiet = useReducedMotion();
  const matches = findVenues(query);
  const choice = matches.find((v) => v.id === id) ?? matches[0];
  useEffect(() => {
    if (embedded) return;
    function follow() {
      const v = venues.find((v) => location.hash === `#${idOf(v.id)}`);
      if (v) {
        setQuery("");
        select(v.id);
        copied("");
        document.getElementById("atlas")?.scrollIntoView({ block: "nearest" });
      }
    }
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [embedded]);
  function pick(n: number) {
    try {
      localStorage.setItem("infinia-3-navigator", "1");
    } catch {
      /* Guide works without storage. */
    }
    select(n);
    copied("");
    if (embedded) return;
    window.history.replaceState(window.history.state, "", `#${idOf(n)}`);
    document.getElementById("atlas")?.scrollIntoView({
      block: "nearest",
      behavior: quiet ? "instant" : "smooth",
    });
  }
  async function share(n: number) {
    const url = `${location.origin}/infinia/campus#${idOf(n)}`;
    try {
      await navigator.clipboard.writeText(url);
      copied("Copied");
    } catch {
      copied(url);
    }
  }
  return (
    <div
      className={embedded ? "atlas-grid inlineAtlas" : "atlas-grid"}
      id="atlas"
    >
      <label className="atlas-search">
        <Search size={19} />
        <input
          type="search"
          aria-label="Find a room, lab or building"
          value={query}
          placeholder="Try 3207, AI Lab or the library"
          onChange={(e) => {
            setQuery(e.target.value);
            copied("");
          }}
        />
      </label>
      <div className="atlas-map">
        <img
          loading={embedded ? "lazy" : "eager"}
          decoding="async"
          width="720"
          height="768"
          className={day ? "day" : "night"}
          src={`/media/infinia/3/campus-${day ? "day.webp" : "pixel.png"}`}
          alt="Sahrdaya campus from above. The main road runs along the bottom. Building names and rooms follow in the directory."
        />
        <button
          type="button"
          className="atlas-toggle"
          aria-pressed={day}
          onClick={() => setDay(!day)}
        >
          {day ? <MoonStar size={17} /> : <Sun size={17} />}{" "}
          {day ? "Pixel map" : "Daylight"}
        </button>
        {venues.map((v) => (
          <a
            key={v.id}
            className="atlas-marker"
            aria-current={choice?.id === v.id ? "location" : undefined}
            href={`${embedded ? "/infinia/campus" : ""}#${idOf(v.id)}`}
            title={v.name}
            aria-label={`${v.id} · Locate ${v.name}`}
            style={{ left: `${v.x}%`, top: `${v.y}%` }}
            onClick={(e) => {
              e.preventDefault();
              setQuery("");
              pick(v.id);
            }}
          >
            <span>{v.id}</span>
          </a>
        ))}
        <small>Main road</small>
      </div>
      <aside aria-label="Building details">
        <div aria-live="polite">
          {query && (
            <div className="atlas-note">
              {matches.length === 0
                ? "No match. Try the number or the building name."
                : matches.length > 1
                  ? `${matches.length} buildings match. Check the block on your pass.`
                  : "1 building matches."}
            </div>
          )}
          {choice && (
            <div className="atlas-info">
              <h2>
                <b>{choice.id}</b>
                {choice.name}
              </h2>
              <dl>
                {choice.floors.map(([floor, rooms]) => (
                  <div key={floor}>
                    <dt>{floor} floor</dt>
                    <dd>{rooms}</dd>
                  </div>
                ))}
              </dl>
              <button className="atlas-copy" onClick={() => share(choice.id)}>
                {copy === "Copied" ? <Check size={16} /> : <Copy size={16} />}
                {copy || "Copy building link"}
              </button>
            </div>
          )}
        </div>
        {embedded && (
          <a
            className="directoryLink"
            href={`/infinia/campus${choice ? `#${idOf(choice.id)}` : ""}`}
          >
            Full campus guide <ArrowUpRight size={17} />
          </a>
        )}
        <div className="atlas-picks">
          {matches.map((v) => (
            <button
              key={v.id}
              aria-pressed={v.id === choice?.id}
              onClick={() => pick(v.id)}
            >
              <b>{v.id}</b>
              {v.name}
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}
