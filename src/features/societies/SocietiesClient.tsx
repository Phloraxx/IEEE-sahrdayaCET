import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import { ArrowDown, ArrowUpRight, List, X, ChevronDown } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { SocietyStrip, logoSrc } from "@/components/SocietyStrip";
import { personInitials } from "@/lib/society-presentation";
import { htmlToPlainText } from "@/lib/rich-text";
import { buildSrcSet } from "@/lib/image-srcset";
import type { loader } from "@/routes/societies";
import { ChapterOrbit } from "./ChapterOrbit";
import "./gallery.css";

type Chapters = Awaited<ReturnType<typeof loader>>;
const colours: Record<string, string> = {
  cas: "#151515",
  cs: "#ffb63b",
  css: "#1737be",
  edsoc: "#542b97",
  embs: "#9c175b",
  "ieee-student-branch": "#00629b",
  ies: "#a13710",
  ias: "#c3ef59",
  npss: "#691d48",
  pes: "#006546",
  ras: "#b82231",
  sight: "#ffc652",
  sps: "#005365",
  wie: "#6a2593",
};
const code = (slug: string) =>
  slug === "ieee-student-branch" ? "SB" : slug.toUpperCase();
const number = (n: number) => String(n).padStart(2, "0");
// Each square switches from blue through a brief cyan highlight to the chapter colour.
// The same thresholds apply in reverse when scrolling back to the cover.
const tiles = Array.from({ length: 150 }, (_, i) => {
  const jitter = (Math.sin((i + 1) * 637.3) * 4927) % 1;
  const row = i / 150;
  return {
    start: 0.52 * (1 - row) + 0.42 * Math.abs(jitter),
    flash: i % 6 === 0 ? 0.064 : 0,
  };
});
function Pixels() {
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = grid.current!;
    const cells = Array.from(el.children) as HTMLElement[];
    let last = -1,
      frame = 0;
    function paint() {
      frame = 0;
      const rect = el.getBoundingClientRect();
      const p = Math.min(
        1,
        Math.max(
          0,
          (window.innerHeight - rect.top) / (rect.height + window.innerHeight),
        ),
      );
      if (p === last) return;
      last = p;
      tiles.forEach(({ start, flash }, i) => {
        const next = p < start ? "blue" : p < start + flash ? "cyan" : "ink";
        const cell = cells[i]!;
        if (cell.dataset.fill !== next) cell.dataset.fill = next;
      });
    }
    function queue() {
      if (!frame) frame = requestAnimationFrame(paint);
    }
    paint();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
    };
  }, []);
  return (
    <div ref={grid} className="sb-pixels" aria-hidden="true">
      {tiles.map((_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}

function Chapter({
  chapter: c,
  index,
}: {
  chapter: Chapters[number];
  index: number;
}) {
  const bio = htmlToPlainText(c.bio || "")
    .replace(/\s+/g, " ")
    .trim();
  const summary =
    bio.match(/^.{1,215}?[.!?](?=\s|$)/)?.[0] ||
    (bio.length > 215 ? bio.slice(0, 215).replace(/\s+\S*$/, "") + "…" : bio);
  const limit = Math.max(3, c.events.filter((e) => !e.past).length);
  const renderEvents = (events: Chapters[number]["events"]) =>
    events.map((e) => (
      <Link className="sb-event" key={e.slug} to={`/events/${e.slug}`}>
        <span>
          {e.past ? "" : "Upcoming · "}
          {e.date.slice(0, 10)}
        </span>
        <b>{e.title}</b>
        <ArrowUpRight size={18} />
      </Link>
    ));
  const logo = logoSrc(c);
  return (
    <section
      id={c.slug}
      className="sb-chapter"
      aria-labelledby={`title-${c.slug}`}
      style={
        {
          "--paper": colours[c.slug] || "#103254",
          "--logo-invert": ["cs", "ias", "sight"].includes(c.slug)
            ? "invert(0)"
            : "invert(1)",
          "--ink": ["cs", "ias", "sight"].includes(c.slug)
            ? "#151518"
            : "#fffdf6",
        } as CSSProperties
      }
    >
      <div className="sb-info">
        <div className="sb-id">
          <span>
            {number(index + 1)} / IEEE {code(c.slug)}
          </span>
          {logo && <img src={logo} loading="lazy" alt="" />}
        </div>
        <h2 id={`title-${c.slug}`}>{c.name}</h2>
        {summary && <p>{summary}</p>}
        <Link className="sb-more" to={`/societies/${c.slug}`}>
          Full profile <ArrowUpRight size={18} />
        </Link>
      </div>
      <div className="sb-content">
        <h3>
          Execom <span>{number(c.members.length)}</span>
        </h3>
        {c.members.length ? (
          <div className="sb-roster">
            {c.members.map((m) => (
              <figure key={m.id}>
                <div>
                  <span className="sb-badge">{code(c.slug)}</span>
                  {m.photoUrl ? (
                    <img
                      src={m.photoUrl}
                      srcSet={buildSrcSet(m.photoUrl)}
                      sizes="(max-width:767px) 44vw, 22vw"
                      alt=""
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    personInitials(m.name)
                  )}
                </div>
                <figcaption>
                  <strong>{m.name}</strong>
                  {m.position}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <p>Committee details are not published yet.</p>
        )}
        <h3>
          Events <span>{number(c.events.length)}</span>
        </h3>
        {c.events.length ? (
          <>
            {renderEvents(c.events.slice(0, limit))}
            {c.events.length > limit && (
              <details>
                <summary className="py-5 cursor-pointer font-semibold">
                  {c.events.length - limit} more past events
                </summary>
                {renderEvents(c.events.slice(limit))}
              </details>
            )}
          </>
        ) : (
          <p>No events published yet.</p>
        )}
      </div>
    </section>
  );
}
export default function SocietiesClient({ chapters }: { chapters: Chapters }) {
  const main = useRef<HTMLElement>(null),
    rail = useRef<HTMLElement>(null);

  const [active, setActive] = useState(-1);
  useEffect(() => {
    const root = main.current!,
      sections = Array.from(root.querySelectorAll<HTMLElement>(".sb-chapter"));
    let frame = 0;
    function update() {
      frame = 0;
      const h = window.innerHeight;
      const index = sections.reduce(
        (a, section, i) =>
          section.getBoundingClientRect().top < h * 0.42 ? i : a,
        -1,
      );

      rail.current?.classList.toggle(
        "on-light",
        sections[index]?.style.getPropertyValue("--ink") === "#151518",
      );
      setActive(index);
    }
    function queue() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    const observer = new ResizeObserver(queue);
    observer.observe(root);
    update();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      cancelAnimationFrame(frame);
    };
  }, [chapters]);
  useEffect(() => {
    const nav = rail.current;
    const el = nav?.querySelector("[aria-current]") as HTMLElement | undefined;
    if (!nav || !el) return;
    nav.scrollLeft = el.offsetLeft - (nav.clientWidth - el.offsetWidth) / 2;
    nav.scrollTop = el.offsetTop - (nav.clientHeight - el.offsetHeight) / 2;
  }, [active]);
  const sheet = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const wide = window.matchMedia("(min-width:768px)");
    const close = () => {
      if (wide.matches) sheet.current?.close();
    };
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);
  function jumpToChapter(
    event: React.MouseEvent<HTMLAnchorElement>,
    slug: string,
  ) {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    )
      return;
    const target = document.getElementById(slug);
    if (!target) return;
    event.preventDefault();
    sheet.current?.close();
    // Allow modal focus restoration and the page scroll lock to clear first.
    requestAnimationFrame(() => {
      if (!target.isConnected) return;
      window.history.replaceState(window.history.state, "", `#${slug}`);
      target.scrollIntoView({
        block: "start",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    });
  }
  const links = (mobile: boolean) =>
    ["overview", ...chapters.map((c) => c.slug)].map((slug, i) => {
      const current = active + 1;
      const indent = (n: number) => (n === 0 ? 8 : n === current ? 30 : 19);
      const x = indent(i),
        next = indent(i + 1);
      const label = i ? chapters[i - 1]!.name : "Overview";
      return (
        <a
          key={slug}
          onClick={(event) => jumpToChapter(event, slug)}
          href={`#${slug}`}
          aria-label={label}
          title={label}
          aria-current={i === current ? "location" : undefined}
          data-state={
            i === current ? "current" : i < current ? "past" : "future"
          }
          style={{ "--indent": `${x}px` } as CSSProperties}
        >
          <svg
            aria-hidden="true"
            width="40"
            height="32"
            viewBox="0 0 40 32"
            preserveAspectRatio="none"
          >
            {i < chapters.length && (
              <path
                d={`M${x} 22V26L${next} 38V43`}
                stroke="currentColor"
                strokeWidth="1.4"
                opacity=".6"
                fill="none"
                strokeDasharray={i >= current ? "2.5 3" : undefined}
              />
            )}
            {i === current ? (
              <path fill="currentColor" d={`M${x - 6} 10l6 3 6-3-6 13Z`} />
            ) : (
              <circle
                cx={x}
                cy="16"
                r="3.5"
                stroke="currentColor"
                strokeWidth="1.4"
                fill={i < current ? "currentColor" : "none"}
              />
            )}
          </svg>
          <span>{mobile ? label : i ? code(slug) : "Overview"}</span>
        </a>
      );
    });
  return (
    <>
      <Navbar />
      <main className="sb-story" ref={main}>
        <nav className="sb-rail" aria-label="Society index" ref={rail}>
          <div className="sb-rail-title">
            <List size={15} /> On this page
          </div>
          {links(false)}
        </nav>
        <button
          type="button"
          className="sb-picker"
          aria-haspopup="dialog"
          aria-controls="sb-index"
          onClick={() => {
            const panel = sheet.current!;
            panel.showModal();
            const nav = panel.querySelector("nav")!;
            const selected = nav.querySelector<HTMLElement>("[aria-current]");
            if (selected)
              nav.scrollTop =
                selected.offsetTop -
                (nav.clientHeight - selected.offsetHeight) / 2;
          }}
        >
          <List size={16} />
          {chapters[active] ? (
            <b>{code(chapters[active].slug)}</b>
          ) : (
            "Societies"
          )}
          <ChevronDown size={14} />
        </button>
        <dialog
          className="sb-index"
          id="sb-index"
          ref={sheet}
          aria-labelledby="sb-sheet-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) sheet.current?.close();
          }}
        >
          <div>
            <div className="sb-sheet-head">
              <h2 id="sb-sheet-title">Societies</h2>
              <button
                aria-label="Close society index"
                onClick={() => sheet.current?.close()}
              >
                <X size={20} />
              </button>
            </div>
            <nav aria-label="Society index">{links(true)}</nav>
          </div>
        </dialog>
        <header id="overview">
          <div className="sb-stage">
            <ChapterOrbit labels={chapters.map((c) => code(c.slug))} />
            <div className="sb-heading">
              <p>IEEE Sahrdaya</p>
              <h1>
                Societies <br />
                &amp; affinity groups
              </h1>
              {chapters[0] && (
                <a
                  className="sb-start"
                  onClick={(event) => jumpToChapter(event, chapters[0]!.slug)}
                  href={`#${chapters[0].slug}`}
                >
                  Explore communities <ArrowDown size={17} />
                </a>
              )}
            </div>
            <div className="sb-logos">
              <SocietyStrip societies={chapters} surface="photo" className="" />
            </div>
          </div>
        </header>
        {chapters[0] && (
          <div
            className="sb-break"
            style={
              {
                "--ink": colours[chapters[0].slug] || "#103254",
              } as CSSProperties
            }
          >
            <Pixels />
          </div>
        )}
        {chapters.map((c, i) => (
          <Chapter key={c.id} chapter={c} index={i} />
        ))}
      </main>
      <Footer />
    </>
  );
}
