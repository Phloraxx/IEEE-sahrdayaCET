import {FestivalAction} from "@/features/infinia/Action";
import './campus-scene.css';
import React from 'react';
import { useHydratedReducedMotion } from "@/lib/use-hydrated-reduced-motion";

/* Identity hero: pixel wordmark straight on the starfield (no card).
   Scroll-linked parallax stays out so the section honours reduced-motion
   architecture rules.

   Performance: the wordmark used to be a framer-motion element whose start
   state was transparent, so the server shipped invisible text and the largest
   heading on the page only appeared after the route's JavaScript had hydrated
   and animated in. On a cold 1.6 Mbps/4x-CPU phone that made hydration the
   LCP.

   It still makes an entrance, but as CSS from the first frame. Each line is
   wrapped twice: the outer mask clips, the inner div carries the rise. The
   h1 and h2 themselves stay unanimated and fully opaque, which is what the
   release gate asserts on their computed style (`animationName: "none"`,
   `opacity: 1`), and what keeps the identity readable in the server document.
   The mask also carries the stepped text shadow intact, and each line costs
   one compositor transform.

   Timing, whole sequence under 0.75s (the framer-motion original finished
   past 3.1s): wordmark lines 0.46s starting at 0 and 0.07s, the rules draw
   from 0.18s, the three words settle from 0.24s in 60ms steps and the last
   one lands at 0.74s. */

/** The branch line, in reading order. */
const TAGLINE = ["INNOVATE", "CONNECT", "INSPIRE"] as const;

/** First word's delay, then the step between words, in milliseconds. */
const WORD_START = 240;
const WORD_STEP = 60;

const NewYear = React.lazy(() => import("./NewYear"));

function SeasonalSky() {
  const [active, setActive] = React.useState(false);
  React.useEffect(() => {
    const now = Date.now();
    const end = Date.parse("2027-01-08T00:00:00+05:30");
    if (now < Date.parse("2027-01-01T00:00:00+05:30") || now >= end) return;
    setActive(true);
    const timer = window.setTimeout(() => setActive(false), end - now);
    return () => clearTimeout(timer);
  }, []);
  return active ? <React.Suspense fallback={null}><NewYear /></React.Suspense> : null;
}

export const Hero: React.FC = () => {
  // Kept for the reduced-motion contract: the entrance is CSS, so this does
  // not gate the server markup, and the star layers read the same preference.
  useHydratedReducedMotion();
  const cue = React.useRef<HTMLAnchorElement>(null);
  React.useEffect(() => {
    const updateCue = () => { if (cue.current) cue.current.hidden = window.scrollY > 48; };
    updateCue();
    window.addEventListener("scroll", updateCue, {passive: true});
    return () => window.removeEventListener("scroll", updateCue);
  }, []);

  return (
    <section className="relative min-h-dvh flex flex-col items-center justify-center z-0 px-4 py-20 sm:py-24 overflow-hidden [@media(max-height:500px)_and_(orientation:landscape)]:pt-12 [@media(max-height:500px)_and_(orientation:landscape)]:md:pt-24 [@media(max-height:500px)_and_(orientation:landscape)]:md:pb-3">
      {/* Softens the brand wash under the wordmark so the centre stays white
          and the stars keep a little air. It is a lift now, not a ground: the
          paper and its blue wash are painted by .hero-stage in globals.css. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_44%,rgba(255,255,255,0.55)_0%,rgba(255,255,255,0.15)_40%,rgba(255,255,255,0)_72%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] campus-scene md:bottom-0 [@media(max-height:500px)]:hidden"
      >
        <div className="campus-forest" />
        <div className="campus-clouds">
          {[10, 53, 79, 25].map((phase) => (
            <svg key={phase} viewBox="0 0 50 10" style={{ animationDelay: `${-phase}s` }}>
              <path fill="currentColor" d="M0 8h4v2H0zM6 10V8h5V6h4V4h5V2h3V0h9v2h2v2h5v2h3v2h6v2z" />
            </svg>
          ))}
        </div>
        <div className="campus-flock"><i /><i /><i /></div>
        {/* Window coordinates are measured from the sprite's bottom centre. */}
        {[-67, -41, -20, 14, 35, 60].map((x, i) => (
          <span key={x} className="campus-light" style={{
            left: `calc(50% + ${x} * var(--pixel))`,
            bottom: `calc(${i % 2 ? 24 : 14} * var(--pixel))`,
            animationDelay: `${-i * 3.1}s, 0s`,
          }} />
        ))}
      </div>
      <SeasonalSky />
      <div className="w-full h-full flex flex-col items-center justify-center relative">
        <div className="text-center relative [@media(min-height:600px)]:-top-8 min-[375px]:max-sm:scale-[1.2] transform translate-y-[-10%]" data-testid="hero-identity">
          {/* Main title. Mask clips, inner div rises, headings stay static and
              opaque. The mask's clip margin is the room the stepped shadow
              needs. */}
          <div className="flex flex-col items-center justify-center gap-2 md:gap-4 mb-8 [@media(max-height:500px)]:mb-3">
            <div className="hero-line-mask">
              <div className="hero-line">
                <h1
                  aria-label="IEEE Sahrdaya Student Branch"
                  className="font-pixel text-5xl sm:text-7xl md:text-8xl lg:text-9xl text-ieee-blue tracking-tighter"
                  style={{ textShadow: "3px 3px 0px rgba(0, 98, 155, 0.22), 6px 6px 0px rgba(15, 23, 42, 0.08)" }}
                >
                  IEEE
                </h1>
              </div>
            </div>
            <div className="hero-line-mask">
              <div className="hero-line hero-line-late">
                <h2
                  className="font-pixel text-3xl sm:text-5xl md:text-6xl lg:text-7xl text-gray-900 tracking-tighter"
                  style={{ textShadow: "3px 3px 0px rgba(15, 23, 42, 0.16), 6px 6px 0px rgba(15, 23, 42, 0.06)" }}
                >
                  SAHRDAYA
                </h2>
              </div>
            </div>
          </div>

          {/* Subtitle / Divider: the rules draw outward while the wordmark
              lands, then the three words settle in sequence. */}
          <div className="flex items-center justify-center gap-4 md:gap-6 mt-8 md:mt-12 opacity-70 [@media(max-height:500px)]:mt-3">
            <div className="hero-rule h-px bg-gray-400 w-12 md:w-32 hidden sm:block" />

            <div className="flex gap-4 font-sans text-[10px] md:text-xs font-bold tracking-[0.2em] md:tracking-[0.4em] text-gray-600">
              {TAGLINE.map((word, index) => (
                <span
                  key={word}
                  className="hero-word"
                  style={{ animationDelay: `${WORD_START + index * WORD_STEP}ms` }}
                >
                  {word}.
                </span>
              ))}
            </div>

            <div className="hero-rule h-px bg-gray-400 w-12 md:w-32 hidden sm:block" />
          </div>
        </div>
        <FestivalAction />
        <div className="relative w-full">
          <a ref={cue} href="#events" className="branch-cue" aria-label="Around the branch">
            <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
              <path d="M1 1h4v3h3v3h2V4h3V1h4v4h-3v3h-3v3H7V8H4V5H1z"/>
              <path opacity=".5" d="M1 8h4v3h3v3h2v-3h3V8h4v4h-3v3h-3v3H7v-3H4v-3H1z"/>
            </svg>
          </a>
        </div>
      </div>
    </section>
  );
};