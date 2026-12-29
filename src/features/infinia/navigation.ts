/** Smooth only explicit festival jumps, never wheel, touch or browser history. */
export function festivalNavigation(host: HTMLElement, signal: AbortSignal, quiet: () => boolean) {
  // The server renders day summaries; the canvas and session cards can change
  // their heights on hydration. Re-align a deep link only until the user acts.
  const links = [...host.querySelectorAll<HTMLAnchorElement>('#start nav a[href^="#"]')];
  const chapterObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const link = links.find(a => a.hash === `#${  entry.target.id}`);
      if (entry.isIntersecting) link?.setAttribute("aria-current", "location");
      else link?.removeAttribute("aria-current");
    }
  }, {threshold: 0.08});
  for (const link of links) {
    const target = host.querySelector(link.hash);
    if (target) chapterObserver.observe(target);
  }
  signal.addEventListener("abort", () => chapterObserver.disconnect(), {once:true});
  const fragment = location.hash;
  let pending = fragment ? document.getElementById(fragment.slice(1)) : null;
  if (!pending || !host.contains(pending) || !pending.matches("main > section, main > article, #workshop-archive"))
    pending = null;
  let frame = 0;
  const interrupt = () => {
    pending = null;
    cancelAnimationFrame(frame);
    frame = 0;
  };
  signal.addEventListener("abort", interrupt, { once: true });
  for (const event of ["touchstart", "wheel", "pointerdown", "resize", "popstate"]) {
    window.addEventListener(event, interrupt, { signal, passive: true });
  }
  window.addEventListener(
    "keydown",
    (event) => {
      if (/^(Arrow|Page|Home|End|Tab|Escape| )/.test(event.key)) interrupt();
    },
    { signal },
  );
  if (pending) {
    document.fonts.ready.then(() => {
      if (signal.aborted || !pending) return;
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (location.hash === fragment) pending?.scrollIntoView({ block: "start", behavior: "instant" });
          pending = null;
          frame = 0;
        });
      });
    });
  }
  function travelTo(target: HTMLElement, center = false, onFinish?: () => void) {
    interrupt();
    const from = window.scrollY;
    const offset = center
      ? (innerHeight - target.offsetHeight) / 2
      : parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
    const top = from + target.getBoundingClientRect().top - offset;
    const end = Math.max(0, Math.min(top, document.documentElement.scrollHeight - innerHeight));
    const distance = end - from;
    const duration = Math.min(670, 210 + Math.sqrt(Math.abs(distance)) * 6);
    const start = performance.now();
    const initialHeight = document.documentElement.scrollHeight;
    function step(now: number) {
      const t = quiet() || Math.abs(distance) < 2 ? 1 : Math.min(1, Math.max(0, (now - start) / duration));
      // Cosine easing limits peak velocity on the long flight to the arcade.
      // Recalculate when lazy content changes how far there is to travel.
      const eased = .5 - Math.cos(t * Math.PI) / 2;
      const shifted = document.documentElement.scrollHeight !== initialHeight;
      const destination = shifted || t === 1 ? window.scrollY + target.getBoundingClientRect().top - offset : end;
      window.scrollTo({ top: from + (destination - from) * eased, behavior: "instant" });
      if (t < 1) frame = requestAnimationFrame(step);
      else {
        frame = 0;
        onFinish?.();
      }
    }
    step(start);
  }
  // Delegation also covers the links created when the day changes.
  host.addEventListener(
    "click",
    (event) => {
      if (event.defaultPrevented || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
        return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href^="#"]') : null;
      if (!link || link.target || link.hasAttribute("download")) return;
      const section = document.getElementById(link.hash.slice(1));
      if (!section || !host.contains(section)) return;
      event.preventDefault();
      travelTo(section, false, () => {
        // Keep the router's current location key; don't create a history entry per scroll.
        history.replaceState(history.state, "", link.hash);
        section.tabIndex = -1;
        section.focus({ preventScroll: true });
      });
    },
    { signal },
  );
  return travelTo;
}
