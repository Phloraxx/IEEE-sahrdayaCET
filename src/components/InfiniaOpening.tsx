import { useEffect, useRef, useState } from "react";

type Connection = EventTarget & { saveData?: boolean; effectiveType?: string };
function playReel(video: HTMLVideoElement) {
  if (!video.getAttribute("src")) {
    video.src = video.canPlayType('video/webm; codecs="vp9"')
      ? "/media/infinia/infinia-reel.webm" : "/media/infinia/infinia-reel.mp4";
  }
  return video.play();
}

export function InfiniaOpening() {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const manualPause = useRef(false);
  useEffect(() => {
    const video = ref.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const connection = (navigator as Navigator & { connection?: Connection }).connection;
    let inView = false;
    let desired = false;
    const sync = () => {
      desired = inView && document.visibilityState === "visible" && !reduced.matches && !connection?.saveData && !["slow-2g", "2g"].includes(connection?.effectiveType ?? "") && !manualPause.current && !video.error;
      if (desired) void playReel(video).then(() => { if (!desired) video.pause(); }).catch(() => { /* Keep the poster and retry control available. */ });
      else video.pause();
    };
    const observer = new IntersectionObserver(([entry]) => {
      inView = !!entry?.isIntersecting && entry.intersectionRatio >= .25;
      sync();
    }, { threshold: .25 });
    reduced.addEventListener("change", sync);
    connection?.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    observer.observe(video);
    return () => {
      desired = false;
      observer.disconnect();
      reduced.removeEventListener("change", sync);
      connection?.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      video.pause();
    };
  }, []);
  return <>
    <header className="festival-cover">
      <video ref={ref} muted playsInline loop preload="none" aria-hidden="true" tabIndex={-1}
        poster="/media/infinia/techx-2024-film-1.webp" style={failed ? { visibility: "hidden" } : undefined}
        onPlaying={() => { setFailed(false); setPlaying(true); }} onPause={() => setPlaying(false)} onError={() => { setPlaying(false); setFailed(true); }} />
      <h1><img src="/media/infinia/lettering.svg" alt="INFINIA" width="1050" height="156" fetchPriority="high" /></h1>
      <p>IEEE Sahrdaya’s flagship technical festival</p>
      <button type="button" className="festival-film-control" aria-label={playing ? "Pause festival film" : "Play festival film"} onClick={() => {
          const video = ref.current!;
          manualPause.current = !video.paused;
          if (video.paused) {
            if (video.error) video.load();
            void playReel(video).catch(() => { /* Keep the poster visible when playback is blocked. */ });
          } else video.pause();
        }}>{playing ? "Pause" : "Play"}</button>
    </header>
    <section id="experience" className="festival-about" aria-labelledby="about-infinia">
      <h2 id="about-infinia">About Infinia</h2>
      <p>Three days on campus, beyond the classroom.</p>
      <p>Each September, students and industry mentors take over Sahrdaya’s labs and courtyards. In 2025, students designed a campus app, programmed FPGA boards and explored an electric car up close. At night, they took the stage.</p>
    </section>
  </>;
}
