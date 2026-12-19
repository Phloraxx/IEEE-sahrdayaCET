import type EmblaCarousel from "embla-carousel";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Play, Pause, X } from "lucide-react";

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
];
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
export function Pictures() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [album, setAlbum] = useState(albums[0]!);
  const [index, setIndex] = useState(0);
  const step = (n: number) =>
    setIndex((i) => (i + n + album.photos.length) % album.photos.length);
  const swipe = useRef(0);
  return (
    <section className="programme-part">
      <h2>In pictures</h2>
      <div className="programme-mosaic">
        {albums.map((item) => (
          <button
            key={item.title}
            onClick={() => {
              setAlbum(item);
              setIndex(0);
              dialog.current?.showModal();
            }}
          >
            <img loading="lazy" src={`/media/${item.photos[0]}.webp`} alt="" />
            <span>
              {item.title} <em>{item.year}</em> ↗
            </span>
          </button>
        ))}
      </div>
      <dialog
        className="programme-album"
        ref={dialog}
        aria-label={`${album.title} photos`}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") step(1);
          if (e.key === "ArrowLeft") step(-1);
        }}
        onTouchStart={(e) => (swipe.current = e.touches[0]?.clientX ?? 0)}
        onTouchEnd={(e) => {
          const d = swipe.current - (e.changedTouches[0]?.clientX ?? swipe.current);
          if (Math.abs(d) > 70) step(Math.sign(d));
        }}
      >
        <button
          aria-label="Close photos"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <img
          src={`/media/${album.photos[index]}.webp`}
          loading="lazy"
          alt={`${album.title} ${album.year}, ${index + 1}`}
        />
        <div>
          <button aria-label="Previous photo" onClick={() => step(-1)}>
            <ArrowLeft />
          </button>
          <span aria-live="polite">
            {album.title} · {index + 1} / {album.photos.length}
          </span>
          <button aria-label="Next photo" onClick={() => step(1)}>
            <ArrowRight />
          </button>
        </div>
      </dialog>
    </section>
  );
}

export function EventFilms() {
  const rail = useRef<HTMLDivElement>(null);
  const slider = useRef<ReturnType<typeof EmblaCarousel> | null>(null);
  const target = useRef(2);
  const [center, setCenter] = useState(2);
  const [active, setActive] = useState<{
    index: number;
    preview: boolean;
  } | null>(null);
  const [playing, setPlaying] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  function stop() {
    window.clearTimeout(timer.current);
    setActive(null);
    setPlaying(false);
  }
  useEffect(() => {
    const element = rail.current!;
    // The programme and posters render without the below-fold drag engine.
    // Warm it shortly before the rail appears, not on every listing visit.
    let disposed = false;
    const warmup = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      warmup.disconnect();
      void import("embla-carousel").then(({ default: createCarousel }) => {
        if (disposed) return;
        element.scrollLeft = 0;
        const api = createCarousel(element, {
          loop: true,
          startIndex: target.current,
          duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 26,
        });
        slider.current = api;
        api.on("select", () => {
          const index = api.selectedScrollSnap();
          target.current = index;
          setCenter(index);
          setActive((old) => (old?.index === index ? old : null));
        });
        api.on("pointerDown", () => window.clearTimeout(timer.current));
      }, () => {
        // A stale chunk or lost connection must not disable the film controls.
        if (!disposed) element.classList.add("native-rail");
      });
    }, { rootMargin: "600px 0px" });
    warmup.observe(element);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) element.classList.add("arrived");
        else stop();
      },
      { threshold: 0.15 },
    );
    observer.observe(element);
    const hide = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.clearTimeout(timer.current);
      disposed = true;
      warmup.disconnect();
      observer.disconnect();
      slider.current?.destroy();
      slider.current = null;
    };
  }, []);
  function selectFilm(index: number) {
    if (slider.current) return slider.current.scrollTo(index);
    // Honour clicks and keyboard navigation even while the chunk is in flight.
    target.current = index;
    setCenter(index);
    const element = rail.current;
    const button = element?.querySelectorAll("button")[index];
    if (element && button) {
      element.scrollLeft += button.getBoundingClientRect().left - element.getBoundingClientRect().left
        + (button.clientWidth - element.clientWidth) / 2;
    }
  }
  function move(dir: number) {
    stop();
    selectFilm((target.current + dir + films.length) % films.length);
  }
  return (
    <section className="programme-part" id="films">
      <div className="programme-head">
        <h2>Life at IEEE</h2>
        <div>
          <button aria-label="Previous film" onClick={() => move(-1)}>
            <ArrowLeft />
          </button>
          <button aria-label="Next film" onClick={() => move(1)}>
            <ArrowRight />
          </button>
        </div>
      </div>
      <div
        ref={rail}
        className="programme-reels"
        data-watching={active !== null && !active.preview}
      >
        <div>
          {films.map(([file, title, time, poster], i) => {
            const current = active?.index === i;
            const watching = current && !active.preview;
            return (
              <div key={file}>
                <button
                  className="programme-film"
                  data-center={center === i}
                  data-watch={watching}
                  aria-label={`${watching && playing ? "Pause" : "Play"} ${title}`}
                  style={{ animationDelay: `${i * 60}ms` }}
                  onPointerEnter={(e) => {
                    if (
                      !active &&
                      e.pointerType === "mouse" &&
                      !matchMedia("(prefers-reduced-motion: reduce)").matches
                    )
                      timer.current = window.setTimeout(
                        () => setActive({ index: i, preview: true }),
                        330,
                      );
                  }}
                  onPointerLeave={() => {
                    window.clearTimeout(timer.current);
                    if (current && active.preview) stop();
                  }}
                  onClick={(e) => {
                    window.clearTimeout(timer.current);
                    const video = e.currentTarget.querySelector("video");
                    if (watching && video) {
                      if (video.paused) void video.play().catch(stop);
                      else video.pause();
                      return;
                    }
                    selectFilm(i);
                    setActive({ index: i, preview: false });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") stop();
                    if (["ArrowRight", "ArrowLeft"].includes(e.key)) {
                      e.preventDefault();
                      const j =
                        (i + (e.key === "ArrowRight" ? 1 : -1) + films.length) %
                        films.length;
                      stop();
                      selectFilm(j);
                      rail.current
                        ?.querySelectorAll("button")
                        [j]?.focus({ preventScroll: true });
                    }
                  }}
                >
                  <img
                    alt=""
                    src={`/media/${poster || file}.webp`}
                    loading="lazy"
                  />
                  {current && (
                    <video
                      key={String(active.preview)}
                      src={`/media/${file}.mp4`}
                      muted
                      playsInline
                      autoPlay
                      onPlay={() => setPlaying(true)}
                      onPause={() => setPlaying(false)}
                      onError={stop}
                      onEnded={stop}
                      onTimeUpdate={(e) => {
                        const v = e.currentTarget;
                        if (v.duration)
                          v.parentElement?.style.setProperty(
                            "--progress",
                            String(v.currentTime / v.duration),
                          );
                      }}
                    />
                  )}
                  <span>{current && playing ? <Pause /> : <Play />}</span>
                  <small>0:{time}</small>
                  <b>{title}</b>
                  {current && <i />}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
