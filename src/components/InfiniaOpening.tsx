import { useEffect, useRef, useState } from "react";

export function InfiniaOpening() {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const manualPause = useRef(false);
  useEffect(() => {
    const video = ref.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) video.pause();
      else if (!reduced.matches && !manualPause.current) void video.play().catch(() => { /* Keep the poster visible when playback is blocked. */ });
    });
    const pause = () => { if (reduced.matches) video.pause(); };
    reduced.addEventListener("change", pause);
    observer.observe(video);
    return () => {
      observer.disconnect();
      reduced.removeEventListener("change", pause);
    };
  }, []);
  return <>
    <header className="festival-cover">
      <video ref={ref} muted playsInline loop preload="none" aria-hidden="true"
        poster="/media/infinia/techx-2024-film-1.webp" src="/media/infinia/infinia-reel.mp4"
        onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      <h1><img src="/media/infinia/lettering.svg" alt="INFINIA" width="1050" height="156" fetchPriority="high" /></h1>
      <p>IEEE Sahrdaya’s flagship technical festival</p>
      <button type="button" className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:bottom-28 focus-visible:right-6 focus-visible:bg-black focus-visible:p-3" onClick={() => {
          const video = ref.current!;
          manualPause.current = !video.paused;
          if (video.paused) void video.play().catch(() => { /* Keep the poster visible when playback is blocked. */ });
          else video.pause();
        }}>{playing ? "Pause festival film" : "Play festival film"}</button>
    </header>
    <section id="experience" className="festival-about" aria-labelledby="about-infinia">
      <h2 id="about-infinia">About Infinia</h2>
      <p>Three days on campus, beyond the classroom.</p>
      <p>Each September, students and industry mentors take over Sahrdaya’s labs and courtyards. In 2025, students designed a campus app, programmed FPGA boards and explored an electric car up close. At night, they took the stage.</p>
    </section>
  </>;
}
