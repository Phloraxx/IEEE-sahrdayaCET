// The three original workshop photographs from the supplied gallery. Native links
// still open the full photos without JavaScript or with a modifier key.
export function workshopArchive({ host, listen, track, schedule, unschedule, random, MC, reduced, paused }) {
  const viewer = host.querySelector("#workshop-photo");
  const fine = matchMedia("(hover:hover) and (pointer:fine)");
  const large = new Image();

  listen(viewer.querySelector("button"), "click", () => viewer.close());
  listen(viewer, "click", (event) => {
    if (event.target === viewer) viewer.close();
  });
  for (const shot of host.querySelectorAll("#workshop-archive .shot")) {
    const image = shot.querySelector("img"),
      mask = shot.querySelector("canvas"),
      pen = mask.getContext("2d");
    const title = shot.querySelector("span").textContent;
    shot.setAttribute("aria-haspopup", "dialog");
    listen(shot, "click", (event) => {
      if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
        return;
      event.preventDefault();
      viewer.prepend(large);
      large.src = image.src;
      large.alt = image.alt;
      viewer.querySelector("#photo-caption").textContent = title + "  /  INFINIA 2.0, 2025";
      viewer.showModal();
    });
    if (!pen) continue;
    let pts = [],
      x = -1e3,
      y = -1e3,
      frame,
      seen = false;
    function canMove() {
      return seen && fine.matches && !paused() && !reduced.matches && !document.hidden && !viewer.open;
    }
    function render() {
      frame = 0;
      let dirty = false;
      const move = canMove();
      pen.clearRect(0, 0, mask.width, mask.height);
      for (const p of pts) {
        const d = Math.hypot(p.xx - x, p.yy - y);
        const target = move && d < 86 ? (1 - d / 86) ** 2 : 0;
        p.f = move ? p.f + (target - p.f) * 0.2 : 0;
        if (Math.abs(p.f - target) > 0.004) dirty = true;
        pen.globalAlpha = p.a * (1 - p.f);
        pen.fillStyle = p.col;
        pen.fillRect(p.xx + (p.xx - x) * p.f * 1.7, p.yy + (p.yy - y) * p.f * 1.7, p.u, p.u);
      }
      if (dirty) frame = schedule(render);
    }
    function reset() {
      unschedule(frame);
      x = y = -1e3;
      render();
    }
    track(
      new ResizeObserver(() => {
        let w = (mask.width = mask.clientWidth),
          h = (mask.height = mask.clientHeight);
        pts = [];
        const step = w > 260 ? 6 : 4;
        for (let b = 0; b < h; b += step)
          for (let a = 0; a < w; a += step) {
            const edge = Math.min(a, w - a, b, h - b),
              seed = random(a * 19 + b * 33 + 3);
            const wave = step * (3.7 + Math.sin(a * 0.049 + b * 0.019) * 1.3 + Math.cos(b * 0.07) * 1.75);
            let k = edge / wave;
            if (k > seed * 1.5 && seed < 0.98) continue;
            pts.push({
              xx: a,
              yy: b,
              a: k < 1 ? 0.38 + 0.57 * seed : 0.22,
              u: k < 1 ? step : step * 0.54,
              col: seed > 0.97 ? MC.accent : MC.alternate,
              f: 0,
            });
          }
        reset();
      }),
    ).observe(shot);
    track(
      new IntersectionObserver(([entry]) => {
        seen = entry.isIntersecting;
        reset();
      }),
    ).observe(shot);
    listen(shot, "pointermove", (e) => {
      if (!canMove() || e.pointerType !== "mouse") return;
      const r = mask.getBoundingClientRect();
      x = e.clientX - r.left;
      y = e.clientY - r.top;
      if (!frame) frame = schedule(render);
    });
    for (const type of ["pointerleave", "blur"]) listen(shot, type, reset);
    listen(reduced, "change", reset);
    listen(host.querySelector("#motion"), "click", reset);
    listen(viewer, "close", reset);
  }
}
