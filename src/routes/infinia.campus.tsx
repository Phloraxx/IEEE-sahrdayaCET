import { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  Search,
  MoonStar,
  Sun,
} from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { CanonicalLink } from "@/components/CanonicalLink";
import { publicMeta } from "@/lib/public-meta";
import { venues, findVenues } from "@/features/infinia/venues";
import "@/features/infinia/campus.css";
export const meta = () =>
  publicMeta({
    path: "/infinia/campus",
    title: "Campus guide · INFINIA 3.0 | IEEE Sahrdaya",
    description:
      "Find a classroom, lab or hall at Sahrdaya, Kodakara. Interactive campus map and floor directory.",
  });
const idOf = (n: number) => `block-${n}`;
export default function Campus() {
  const [query, setQuery] = useState("");
  const [id, select] = useState(1);
  const [day, setDay] = useState(false);
  const [copy, copied] = useState("");
  const quiet = useReducedMotion();
  const matches = findVenues(query);
  const choice = matches.find((v) => v.id === id) ?? matches[0];
  useEffect(() => {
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
  }, []);
  function pick(n: number) {
    try {
      localStorage.setItem("infinia-3-navigator", "1");
    } catch {
      /* Guide works without storage. */
    }
    select(n);
    copied("");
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
    <main className="atlas-page" data-page-content tabIndex={-1}>
      <CanonicalLink path="/infinia/campus" />
      <div className="atlas-shell">
        <header>
          <Link to="/infinia" viewTransition>
            <ArrowLeft size={18} />
            <img
              alt="INFINIA 3.0"
              width="136"
              height="16"
              src="/media/infinia/3/wordmark.svg"
            />
          </Link>
          <a href="#directory">Floor directory ↓</a>
        </header>
        <div className="atlas-title">
          <h1>
            Find your <span>way.</span>
          </h1>
          <p>Sahrdaya · Kodakara</p>
        </div>
        <div className="atlas-grid" id="atlas">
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
                href={`#${idOf(v.id)}`}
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
                {choice?.id === v.id && (
                  <motion.i
                    aria-hidden
                    initial={false}
                    animate={quiet ? {} : { y: [0, -5, 0] }}
                    transition={{ duration: 1.25, repeat: 2 }}
                  >
                    ▼
                  </motion.i>
                )}
              </a>
            ))}
            <small>Main road</small>
          </div>
          <aside aria-label="Building details">
            <div aria-live="polite">
              {query && (
                <p className="atlas-note">
                  {matches.length === 0
                    ? "No match. Try the number or the building name."
                    : matches.length > 1
                      ? `${matches.length} buildings match. Check the block on your pass.`
                      : "1 building matches."}
                </p>
              )}
              {choice && (
                <section>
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
                  <button
                    className="atlas-copy"
                    onClick={() => share(choice.id)}
                  >
                    {copy === "Copied" ? (
                      <Check size={16} />
                    ) : (
                      <Copy size={16} />
                    )}
                    {copy || "Copy building link"}
                  </button>
                </section>
              )}
            </div>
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
        <details id="directory" open>
          <summary>Floor directory</summary>
          <p>
            Numbers follow the campus guide. Rooms 1216 and 1217 appear in two
            blocks. Confirm the building with your organiser.
          </p>
          {venues.map((v) => (
            <article id={idOf(v.id)} key={v.id}>
              <h2>
                {v.id} · {v.name}
              </h2>
              <div>
                {v.floors.map(([f, r]) => (
                  <p key={f}>
                    <strong>{f}</strong> · {r}
                  </p>
                ))}
              </div>
            </article>
          ))}
        </details>
        <footer>
          <Link to="/contact">
            Ask about accessible routes <ArrowUpRight size={16} />
          </Link>
          <Link to="/my-infinia">
            My pass <ArrowUpRight size={16} />
          </Link>
        </footer>
      </div>
    </main>
  );
}
