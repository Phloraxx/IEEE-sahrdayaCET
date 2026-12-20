import { lazy, Suspense, useState, useEffect, useRef } from "react";
import { Play } from "lucide-react";
import type { Media } from "./MediaViewer";
const MediaViewer = lazy(() => import("./MediaViewer"));
const films = [
  ["infinia/techx-2024-film-1", "TechX • 01", "08"],
  [
    "sustainx/sustainx-hero-loop",
    "SustainX",
    "07",
    "sustainx/sustainx-live-01",
  ],
  ["infinia/techx-2024-film-2", "TechX • 02", "10"],
  ["infinia/techx-2024-robot-football", "Robot football", "04"],
  ["infinia/techx-2024-film-3", "TechX • 03", "08"],
  [
    "infinia/techx-2024-highlights",
    "TechX highlights",
    "43",
    "infinia/techx-2024-video-poster",
  ],
] as const;
const albums = [
  {
    title: "SustainX",
    year: 2026,
    photos: [
      "sustainx/sustainx-live-02",
      "sustainx/sustainx-live-01",
      "sustainx/sustainx-live-03",
    ],
  },
  {
    title: "Infinia",
    year: 2025,
    photos: [
      "flagships/infinia-2025-expo",
      "infinia/2025-drones-photo",
      "infinia/2025-uixor-workshop",
      "infinia/2025-panel-photo",
      "infinia/2025-hoverx-workshop",
      "flagships/infinia-2025-community",
      "infinia/2025-evening-photo",
    ],
  },
  {
    title: "Altair",
    year: 2023,
    photos: [
      "flagships/altair-2023-audience",
      "flagships/altair-2023-teamwork",
      "flagships/altair-2023-conversations",
    ],
  },
];

const photos = albums.flatMap((album) =>
  album.photos.map((photo, index) => ({ photo, index, album })),
);
const playlist = films.map(([file, title, , poster]) => ({
  file,
  title,
  poster: poster || file,
}));

function PhotoStrip({
  open,
}: {
  open: (media: Media, trigger: HTMLButtonElement) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  useEffect(() => {
    const el = strip.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0,
      previous = 0,
      x = el.scrollLeft,
      visible = false;
    let drag: { id: number; origin: number; last: number } | null = null;
    function move(delta: number) {
      if (Math.abs(x - el.scrollLeft) > 1) x = el.scrollLeft;
      const period = el.scrollWidth / 2;
      x = reduced.matches
        ? Math.max(0, Math.min(el.scrollWidth - el.clientWidth, x + delta))
        : (((x + delta) % period) + period) % period;
      el.scrollLeft = x;
    }
    function down(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0) return;
      dragged.current = false;
      drag = { id: e.pointerId, origin: e.clientX, last: e.clientX };
    }
    function pull(e: PointerEvent) {
      if (!drag || e.pointerId !== drag.id) return;
      if (!dragged.current) {
        if (Math.abs(e.clientX - drag.origin) < 6) return;
        dragged.current = true;
        el.setPointerCapture(e.pointerId);
      }
      move(drag.last - e.clientX);
      drag.last = e.clientX;
    }
    function end(e: PointerEvent) {
      if (drag?.id === e.pointerId) drag = null;
    }
    function tick(now: number) {
      if (!visible || reduced.matches) return;
      move(Math.min(50, now - previous) * 0.034);
      previous = now;
      frame = requestAnimationFrame(tick);
    }
    function run() {
      cancelAnimationFrame(frame);
      previous = performance.now();
      tick(previous);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      run();
    });
    observer.observe(el);
    reduced.addEventListener("change", run);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", pull);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      reduced.removeEventListener("change", run);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", pull);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, []);
  return (
    <section className="ev-section ev-photos">
      <header>
        <div>
          <small className="ev-index">
            {albums.length} albums / {photos.length} photos
          </small>
          <h2>In pictures.</h2>
        </div>
      </header>
      <div ref={strip} className="ev-strip">
        {[0, 1].map((copy) => (
          <div className="ev-reel" key={copy} aria-hidden={!!copy}>
            {photos.map(({ album, photo, index }) => (
              <button
                tabIndex={copy ? -1 : 0}
                aria-haspopup="dialog"
                className="ev-photo"
                key={photo}
                onClick={(e) =>
                  (!dragged.current || !e.detail) &&
                  open(
                    {
                      photos: album.photos,
                      title: album.title,
                      year: album.year,
                      start: index,
                    },
                    e.currentTarget,
                  )
                }
              >
                <img
                  draggable={false}
                  loading="lazy"
                  src={`/media/${photo}.webp`}
                  alt=""
                />
                <span>
                  {album.title} · {album.year}
                </span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

export function FieldNotes() {
  const [featured, setFeatured] = useState(0);
  const [active, setActive] = useState<{
    media: Media;
    trigger: HTMLButtonElement;
  } | null>(null);
  return (
    <div id="stories">
      <PhotoStrip open={(media, trigger) => setActive({ media, trigger })} />
      <section className="ev-section ev-cinema">
        <header>
          <div>
            <small className="ev-index">Short films / 01 — 06</small>
            <h2>In motion.</h2>
          </div>
        </header>
        <div className="ev-screening">
          <button
            className="ev-screen"
            aria-label={`Play ${films[featured]?.[1]}`}
            aria-haspopup="dialog"
            onClick={(e) =>
              setActive({
                media: { playlist, start: featured },
                trigger: e.currentTarget,
              })
            }
          >
            {films.map(([file, , , poster], i) => (
              <img
                key={file}
                loading="lazy"
                data-show={featured === i}
                src={`/media/${poster || file}.webp`}
                alt=""
              />
            ))}
            <Play fill="currentColor" />
          </button>
          <div className="ev-films">
            {films.map(([file, title, duration, poster], i) => (
              <button
                key={file}
                aria-haspopup="dialog"
                className="ev-film"
                data-show={featured === i}
                onPointerEnter={() => setFeatured(i)}
                onFocus={() => setFeatured(i)}
                onClick={(e) =>
                  setActive({
                    media: { playlist, start: i },
                    trigger: e.currentTarget,
                  })
                }
              >
                <img
                  loading="lazy"
                  alt=""
                  src={`/media/${poster || file}.webp`}
                />
                <span>{title}</span>
                <small>00:{duration}</small>
                <Play size={18} />
              </button>
            ))}
          </div>
        </div>
      </section>
      {active && (
        <Suspense fallback={<p role="status">Opening viewer…</p>}>
          <MediaViewer {...active} close={() => setActive(null)} />
        </Suspense>
      )}
    </div>
  );
}
