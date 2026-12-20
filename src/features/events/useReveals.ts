import { useEffect, type RefObject } from "react";

// Observe newly paged results as well as the server-rendered first page.
// Content stays visible if JS is disabled or the animation chunk isn't ready.
export function useReveals(page: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = page.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let disposed = false;
    const motion = import("framer-motion/dom/mini");
    const observer = new IntersectionObserver(
      (entries) => {
        let order = 0;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target;
          observer.unobserve(el);
          if (reduced.matches || entry.boundingClientRect.top < 0) continue;
          const delay = Math.min(order++ * 0.055, 0.22);
          void motion.then(({ animate }) => {
            if (disposed || !el.isConnected || reduced.matches) return;
            const heading = el.matches("h2");
            animate(
              el,
              {
                opacity: [0.15, 1],
                transform: [
                  heading ? "translateY(55%) skewY(3deg)" : "translateY(38px)",
                  "none",
                ],
                clipPath: ["inset(0 0 15% 0)", "inset(0 0 0% 0)"],
              },
              { duration: 0.68, delay, ease: [0.18, 0.75, 0.25, 1] },
            );
          });
        }
      },
      { rootMargin: "0px 0px -4% 0px" },
    );
    const targets = ".ev-entry,.ev-film,.ev-screen,h2,.ev-index";
    function observe(node: Element) {
      if (node.matches(targets)) observer.observe(node);
      node.querySelectorAll(targets).forEach((el) => observer.observe(el));
    }
    observe(root);
    const changes = new MutationObserver((records) => {
      for (const r of records)
        r.addedNodes.forEach((n) => {
          if (n instanceof Element) observe(n);
        });
    });
    changes.observe(root, { childList: true, subtree: true });
    return () => {
      disposed = true;
      observer.disconnect();
      changes.disconnect();
    };
  }, [page]);
}
