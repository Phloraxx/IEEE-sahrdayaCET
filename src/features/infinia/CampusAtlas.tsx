import { useLocation } from "react-router";
import { useState, useEffect } from "react";
import { Search } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { RadioGroup } from "radix-ui";
import { venues, findVenues } from "./venues";
import "./campus.css";
export function CampusAtlas() {
  const [query, setQuery] = useState(""),
    [id, select] = useState(1);
  const matches = findVenues(query),
    choice = matches.find((v) => v.id === id) ?? matches[0];
  const route = useLocation();
  const quiet = useReducedMotion();
  useEffect(() => {
    function follow() {
      const v = venues.find((v) => location.hash === `#block-${v.id}`);
      if (v) {
        setQuery("");
        select(v.id);
      }
      if (
        v ||
        (!location.hash && new URLSearchParams(location.search).has("map"))
      )
        requestAnimationFrame(() =>
          document.getElementById("atlas")?.scrollIntoView({ block: "center" }),
        );
    }
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [route.key, route.hash]);
  function pick(n: string) {
    try {
      localStorage.setItem("infinia-3-navigator", "1");
    } catch {
      /* optional */
    }
    select(+n);
    setQuery("");
  }
  return (
    <div id="atlas" className="atlas-grid inlineAtlas">
      <label className="atlas-search">
        <Search size={18} />
        <input
          type="search"
          aria-label="Find a room, lab or building"
          placeholder="Find a room, lab or building"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <RadioGroup.Root
        value={String(choice?.id ?? "")}
        onValueChange={pick}
        aria-label="Select a building"
        className="atlas-map"
      >
        <img
          width="300"
          height="320"
          loading="lazy"
          src="/media/infinia/3/campus-pixel.png"
          alt="Illustrated campus. Main road at the bottom."
        />
        {venues.map((v) => (
          <RadioGroup.Item
            key={v.id}
            value={String(v.id)}
            style={{ left: `${v.x}%`, top: `${v.y}%` }}
            aria-label={`${v.id} · Locate ${v.name}`}
            title={v.name}
            className="atlas-marker"
            onClick={() => {
              if (choice?.id === v.id) pick(String(v.id));
            }}
          >
            <span>{v.id}</span>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
      <aside aria-label="Building details" aria-live="polite">
        {!choice ? (
          <p>No match. Try the room number or building name.</p>
        ) : (
          <>
            {query && matches.length > 1 && (
              <>
                <p>Check your block. {matches.length} buildings match.</p>
                <div className="atlas-picks">
                  {matches.map((v) => (
                    <button
                      key={v.id}
                      aria-pressed={choice.id === v.id}
                      onClick={() => select(v.id)}
                    >
                      {v.name}
                    </button>
                  ))}
                </div>
              </>
            )}
            <motion.div
              className="atlas-info"
              key={choice.id}
              initial={quiet ? false : { opacity: 0, y: 7 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
            >
              <h2>
                <b>{choice.id}</b>
                {choice.name}
              </h2>
              <dl>
                {choice.floors.map(([f, rooms]) => (
                  <div key={f}>
                    <dt>{f} floor</dt>
                    <dd>{rooms}</dd>
                  </div>
                ))}
              </dl>
            </motion.div>
          </>
        )}
      </aside>
    </div>
  );
}
