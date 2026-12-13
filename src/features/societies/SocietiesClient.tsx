import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import { ArrowDown, ArrowUpRight, List, X, ChevronDown } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { SocietyStrip, logoSrc } from "@/components/SocietyStrip";
import { CoreTeam, MemberCard } from "./Team";
import { Popover } from "radix-ui";
import { Button } from "@/components/ui/button";
import { motion, useReducedMotion } from "framer-motion";
import { htmlToPlainText } from "@/lib/rich-text";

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
  slug === "core-team" ? "Core team" : slug.replace(/^ieee-/, "").toUpperCase();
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
    (bio.length > 215 ? `${bio.slice(0, 215).replace(/\s+\S*$/, "")}…` : bio);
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
      id={c.anchor}
      className={c.core ? "sb-chapter sb-core" : "sb-chapter"}
      aria-labelledby={`title-${c.slug}`}
      style={
        {
          "--paper": c.core ? "#0b2042" : colours[c.slug] || "#103254",
          "--logo-invert": ["cs", "ias", "sight"].includes(c.slug)
            ? "invert(0)"
            : "invert(1)",
          "--ink": ["cs", "ias", "sight"].includes(c.slug)
            ? "#151518"
            : "#fffdf6",
        } as CSSProperties
      }
    >
      <div className="sb-info" id={c.core ? c.slug : undefined}>
        <div className="sb-id">
          <span>
            {c.core
              ? `IEEE Sahrdaya / Student Branch · ${number(c.members.length)}`
              : `${number(index + 1)} / IEEE ${code(c.slug)}`}
          </span>
          {logo && <img src={logo} loading="lazy" alt="" />}
        </div>
        <h2 id={`title-${c.slug}`}>{c.core ? "Core team" : c.name}</h2>
        {!c.core && summary && <p>{summary}</p>}
        {!c.core && (
          <Link className="sb-more" to={`/societies/${c.slug}`}>
            Full profile <ArrowUpRight size={18} />
          </Link>
        )}
      </div>
      <div className="sb-content">
        {!c.core && (
          <h3>
            Execom <span>{number(c.members.length)}</span>
          </h3>
        )}
        {c.members.length ? (
          c.core ? (
            <CoreTeam members={c.members} />
          ) : (
            <div className="sb-roster">
              {c.members.map((m) => (
                <MemberCard key={m.id} member={m} />
              ))}
            </div>
          )
        ) : (
          <p>Committee details are not published yet.</p>
        )}
        {!c.core && (
          <>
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
          </>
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

    nav.scrollTop =
      el.parentElement!.offsetTop +
      el.offsetTop -
      (nav.clientHeight - el.offsetHeight) / 2;
  }, [active]);
  const [open, setOpen] = useState(false);
  const reduced = useReducedMotion();
  useEffect(() => {
    const wide = window.matchMedia("(min-width:768px)");
    const close = () => {
      if (wide.matches) setOpen(false);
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
    setOpen(false);
    // Let the popover hand focus back to its fixed trigger before scrolling.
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
  const links = (mobile: boolean) => (
    <div
      className="sb-links"
      style={{ "--current": active + 1 } as CSSProperties}
    >
      <i aria-hidden="true" />
      {["overview", ...chapters.map((c) => c.anchor)].map((slug, i) => {
        const label =
          i === 0
            ? "Overview"
            : chapters[i - 1]!.core
              ? "Core team"
              : chapters[i - 1]!.name;
        return (
          <a
            key={slug}
            href={`#${slug}`}
            onClick={(event) => jumpToChapter(event, slug)}
            aria-label={label}
            title={label}
            aria-current={i === active + 1 ? "location" : undefined}
            data-past={i < active + 1 || undefined}
          >
            <span>{mobile || !i ? label : code(slug)}</span>
          </a>
        );
      })}
    </div>
  );
  const societies = chapters.filter((c) => !c.core);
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
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger asChild>
            <Button className="sb-picker" type="button">
              {open ? <X /> : <List />}
              {chapters[active] ? code(chapters[active].anchor) : "Societies"}
              <motion.span
                animate={{ rotate: open ? 180 : 0 }}
                transition={{ duration: reduced ? 0 : 0.2 }}
              >
                <ChevronDown />
              </motion.span>
            </Button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              asChild
              align="end"
              sideOffset={14}
              collisionPadding={12}
              aria-label="Societies"
              onOpenAutoFocus={(event) => {
                event.preventDefault();
                const selected = (
                  event.target as HTMLElement
                ).querySelector<HTMLElement>("[aria-current]");
                selected?.focus({ preventScroll: true });
                selected?.scrollIntoView({
                  block: "center",
                  behavior: "instant",
                });
              }}
            >
              <motion.div
                className="sb-index"
                initial={reduced ? false : { scale: 0.28, opacity: 0, y: -10 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                transition={{ type: "spring", stiffness: 420, damping: 30 }}
              >
                <div className="sb-rail-title">
                  <List size={15} /> On this page
                </div>
                <nav aria-label="Society index">{links(true)}</nav>
              </motion.div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <header id="overview">
          <div className="sb-stage">
            <ChapterOrbit labels={societies.map((c) => code(c.slug))} />
            <div className="sb-heading">
              <p>IEEE Sahrdaya</p>
              <h1>
                Societies <br />
                &amp; affinity groups
              </h1>
              {chapters[0] && (
                <a
                  className="sb-start"
                  onClick={(event) => jumpToChapter(event, chapters[0]!.anchor)}
                  href={`#${chapters[0].anchor}`}
                >
                  Explore communities <ArrowDown size={17} />
                </a>
              )}
            </div>
            <div className="sb-logos">
              <SocietyStrip
                societies={societies}
                surface="photo"
                className=""
              />
            </div>
          </div>
        </header>
        {chapters[0] && (
          <div
            className="sb-break"
            style={
              {
                "--ink": chapters[0].core
                  ? "#0b2042"
                  : colours[chapters[0].slug] || "#103254",
              } as CSSProperties
            }
          >
            <Pixels />
          </div>
        )}
        {chapters.map((c, i) => (
          <Chapter
            key={c.id}
            chapter={c}
            index={chapters[0]?.core ? i - 1 : i}
          />
        ))}
      </main>
      <Footer />
    </>
  );
}
