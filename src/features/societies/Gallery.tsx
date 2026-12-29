import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type ComponentType,
  type PropsWithChildren,
  type CSSProperties,
} from "react";
import { Link } from "react-router";
import { List, X, ChevronDown } from "lucide-react";
import Footer from "@/components/Footer";
import { ChapterOrbit } from "./ChapterOrbit";
import "./gallery.css";
import "./modes.css";

const MobileIndex = lazy(() => import("./MobileIndex"));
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
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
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

type GalleryProps = {
  chapters: { anchor: string; name: string; label: string }[];
  firstColour: string;
  teams?: boolean;
  OrbitFrame?: ComponentType<PropsWithChildren>;
  strip: ReactNode;
  children: ReactNode;
};

export function Gallery({
  chapters,
  teams = false,
  OrbitFrame,
  firstColour,
  strip,
  children,
}: GalleryProps) {
  const [preview, setPreview] = useState(-1);
  const mode = teams ? "Execom" : "Societies";
  const indexLabel = teams ? "Team index" : "Society index";
  const first = chapters[0]?.anchor;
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
  const [loaded, setLoaded] = useState(false);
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
        const label = chapters[i - 1]?.name ?? "Overview";
        return (
          <a
            key={slug}
            href={`#${slug}`}
            onClick={(event) => jumpToChapter(event, slug)}
            aria-label={mobile || !i || label.startsWith(`${chapters[i - 1]!.label  } `) || label === chapters[i-1]!.label
              ? label : `${chapters[i - 1]!.label  } · ${  label}`}
            title={label}
            aria-current={i === active + 1 ? "location" : undefined}
            data-past={i < active + 1 || undefined}
          >
            <span>{mobile || !i ? label : chapters[i - 1]!.label}</span>
          </a>
        );
      })}
    </div>
  );
  const picker = (
    <button
      className="sb-picker"
      type="button"
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={
        loaded
          ? undefined
          : () => {
              setLoaded(true);
              setOpen(true);
            }
      }
    >
      {open ? <X size={16} /> : <List size={16} />}
      {chapters[active]?.label ?? mode}
      <ChevronDown
        size={16}
        className={`motion-safe:transition-transform ${open ? "rotate-180" : ""}`}
      />
    </button>
  );
  const switcher = (
    <nav className="sb-mode" aria-label="Branch directory">
      {([false, true] as const).map((isTeam) => {
        const label = isTeam ? "Execom" : "Societies";
        if (isTeam !== teams)
          return (
            <Link
              key={label}
              to={isTeam ? "/teams" : "/societies"}
              viewTransition
              prefetch="intent"
              aria-label={isTeam ? "Meet the Execom" : "Explore societies"}
            >
              {label}
            </Link>
          );
        const content = (
          <>
            <span className="sb-plate" aria-hidden />
            {label}
          </>
        );
        return first ? (
          <a
            key={label}
            className="sb-start"
            aria-current="page"
            title={teams ? "Meet the team" : "Explore societies"}
            href={`#${first}`}
            aria-label={teams ? "Execom members" : "Explore societies"}
            onClick={(event) => jumpToChapter(event, first)}
          >
            {content}
          </a>
        ) : (
          <span key={label} className="sb-start">
            {content}
          </span>
        );
      })}
    </nav>
  );
  return (
    <>
      <main className={teams ? "sb-story sb-execom" : "sb-story"} ref={main}>
        <nav className="sb-rail" aria-label={indexLabel} ref={rail}>
          <div className="sb-rail-title">
            <List size={15} /> On this page
          </div>
          {links(false)}
        </nav>
        {loaded ? (
          <Suspense fallback={picker}>
            <MobileIndex
              title={mode}
              indexLabel={indexLabel}
              open={open}
              onOpenChange={setOpen}
              trigger={picker}
            >
              {links(true)}
            </MobileIndex>
          </Suspense>
        ) : (
          picker
        )}
        <header id="overview">
          <div className="sb-stage">
            <ChapterOrbit
              labels={chapters.map((c) => c.label)}
              woven={teams}
              Frame={OrbitFrame}
            />
            {!teams && (
              <nav className="sb-map" aria-label="Explore society constellation">
                <div className="sb-nodes">
                {chapters.map(({name,anchor,label},i) => {
                  const angle = i * Math.PI * 2 / chapters.length;
                  return <a key={anchor} href={`#${anchor}`} aria-label={`${label} · ${name}`}
                    onPointerEnter={() => setPreview(i)} onFocus={() => setPreview(i)} onBlur={() => setPreview(-1)}
                    onPointerLeave={() => setPreview(-1)} onKeyDown={e => { if(e.key === "Escape") setPreview(-1); }}
                    onClick={e => {setPreview(-1); jumpToChapter(e,anchor);}}
                    style={{left: `${50+44.0625*Math.sin(angle)}%`, top:`${50-44.0625*Math.cos(angle)}%`}}>
                    {label}
                  </a>
                })}
                {chapters[preview] && <div key={preview} className="sb-selection" aria-hidden="true">
                  <b>{chapters[preview]!.label}</b>{chapters[preview]!.name}
                </div>}
                </div>
              </nav>
            )}
            <div className="sb-heading">
              <p>IEEE Sahrdaya</p>
              <h1>
                {teams ? (
                  <>
                    Executive <br />
                    committee
                  </>
                ) : (
                  <>
                    Societies <br />
                    &amp; affinity groups
                  </>
                )}
              </h1>
              {switcher}
            </div>
            <div className="sb-logos">{strip}</div>
          </div>
        </header>
        {first && (
          <div
            className="sb-break"
            style={{ "--ink": firstColour } as CSSProperties}
          >
            <Pixels />
          </div>
        )}
        {children}
      </main>
      <Footer />
    </>
  );
}
