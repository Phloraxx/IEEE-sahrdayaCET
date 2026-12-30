import { memories } from "./rewindMedia";

const base = "/media/infinia/rewind/";
const indexOf = (n) => (n + memories.length) % memories.length;

// Freeze the outgoing frame only for the wipe. The browser handles playback and
// the slow push-in, so idle slides don't require a canvas render loop.
function pixelWipe(canvas, frame, direction, schedule, unschedule) {
  // Work in print-local coordinates: a rotated bounding box would make
  // the outgoing image jump in scale just as the pixel wipe starts.
  const width = frame.clientWidth,
    height = frame.clientHeight;
  const video = frame.querySelector("video");
  const source = video?.readyState >= 2 ? video : frame.querySelector("img");
  const w = source.videoWidth || source.naturalWidth,
    h = source.videoHeight || source.naturalHeight;
  if (!w || !h || !width || !height) return;
  const style = getComputedStyle(source);
  const transform =
    style.transform === "none"
      ? new DOMMatrix()
      : new DOMMatrix(style.transform);
  const sw = source.offsetWidth,
    sh = source.offsetHeight;
  const scale = Math.max(sw / w, sh / h);
  const [fx, fy] = style.objectPosition
    .split(" ")
    .map((x) => parseFloat(x) / 100);
  const ratio = Math.min(2, window.devicePixelRatio, 1600 / width);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  ctx.fillStyle = "#08070d";
  ctx.fillRect(0, 0, width, height);
  // The still pushes in around its centre; the portrait lantern is translated.
  ctx.save();
  ctx.translate(source.offsetLeft + sw / 2, source.offsetTop + sh / 2);
  ctx.transform(
    transform.a,
    transform.b,
    transform.c,
    transform.d,
    transform.e,
    transform.f,
  );
  ctx.drawImage(
    source,
    (sw - w * scale) * fx - sw / 2,
    (sh - h * scale) * fy - sh / 2,
    w * scale,
    h * scale,
  );
  // Wipe from the print's top-left, not the outgoing photo's centre.
  ctx.restore();

  const step = Math.ceil(width / (width < 600 ? 52 : 96));
  const cells = [];
  for (let x = 0; x < width; x += step) {
    const travel = direction > 0 ? x / width : 1 - x / width;
    for (let y = 0; y < height; y += step) {
      const wave = Math.sin((7 * y) / height + travel * 3);
      const start =
        0.04 +
        0.59 * travel +
        0.1 * (1 - y / height) +
        0.18 * Math.random() +
        0.039 * wave;
      cells.push({ x, y, start, glint: Math.random() > 0.92, phase: 0 });
    }
  }
  let id;
  const start = performance.now();
  function tick(now) {
    const t = (now - start) / 860;
    if (t >= 1) {
      canvas.width = 0;
      return;
    }
    for (const cell of cells) {
      if (cell.phase === 2 || t < cell.start) continue;
      if (t > cell.start + 0.052) {
        ctx.clearRect(cell.x, cell.y, step, step);
        cell.phase = 2;
      } else if (cell.phase === 0) {
        ctx.clearRect(cell.x, cell.y, step, step);
        ctx.fillStyle = cell.glint ? "#eacfff75" : "#140f2495";
        ctx.fillRect(cell.x, cell.y, step, step);
        cell.phase = 1;
      }
    }
    id = schedule(tick);
  }
  id = schedule(tick);
  return () => {
    unschedule(id);
    canvas.width = 0;
  };
}

export function rewind({
  host,
  signal,
  listen,
  track,
  schedule,
  unschedule,
  reduced,
  paused,
}) {
  const frame = host.querySelector(".rewind-frame");
  const canvas = host.querySelector("canvas");
  const year = host.querySelector(".rewind-year");
  let index = 0,
    requested = 0,
    visible = false,
    held = false,
    revision = 0;
  let video = null,
    timer,
    hold,
    pointer,
    stopWipe,
    preload;
  const quiet = () => reduced.matches || paused();
  const running = () =>
    visible && !document.hidden && !quiet() && !held && !signal.aborted;
  const poster = (i) => `${base}${memories[i][0]}.webp`;

  function clearVideo() {
    if (!video) return;
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.remove();
    video = null;
  }
  function sync() {
    clearTimeout(timer);
    const play = running();
    host.toggleAttribute("data-running", play);
    host.toggleAttribute("data-paused", held);
    if (!play) {
      video?.pause();
      stopWipe?.();
      return;
    }
    const [file, , , , clip] = memories[index];
    if (clip && !video) {
      video = document.createElement("video");
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      video.setAttribute("aria-hidden", "true");
      video.poster = poster(index);
      if (file === "2024-lantern") video.className = "rewind-lantern";
      video.src = `${base}${file}.webm`;
      frame.append(video);
    }
    // A rejected autoplay request (e.g. Low Power Mode) leaves the still visible.
    if (video && !video.ended) void video.play().catch(() => {});
    if (!navigator.connection?.saveData) {
      preload = new Image();
      preload.fetchPriority = "low";
      preload.src = poster(indexOf(index + 1));
    }
    const ms = file === "2024-lantern" ? 8600 : 4550;
    timer = setTimeout(() => advance(1), ms);
  }
  async function advance(direction) {
    clearTimeout(timer);
    const ticket = ++revision;
    const target = (requested = indexOf(requested + direction));
    const [file, alt, x, y, clip] = memories[target];
    const img = preload?.src.endsWith(poster(target)) ? preload : new Image();
    if (!img.src) img.src = poster(target);
    try {
      await img.decode();
    } catch {
      if (ticket === revision && !signal.aborted) sync();
      return;
    }
    if (ticket !== revision || signal.aborted) return;
    stopWipe?.();
    if (!quiet() && visible)
      stopWipe = pixelWipe(canvas, frame, direction, schedule, unschedule);
    clearVideo();
    index = target;
    img.alt = alt;
    if (file === "2024-lantern") img.className = "rewind-lantern";
    else if (!clip) img.className = "rewind-photo";
    frame.style.setProperty("--focus", `${100 * x}% ${100 * y}%`);
    frame.style.removeProperty("--mobile-focus");
    if (file === "2025-game")
      frame.style.setProperty("--mobile-focus", "12% 50%");
    frame.replaceChildren(img);
    year.textContent = file.slice(0, 4);
    host.style.setProperty(
      "--print-angle",
      `${[-4, 3, -2, 4, -3, 2][index % 6]}deg`,
    );
    sync();
  }

  function toggle() {
    held = !held;
    sync();
  }
  listen(host, "pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
    host.setPointerCapture(e.pointerId);
    hold = setTimeout(() => {
      pointer = null;
      toggle();
    }, 520);
  });
  listen(host, "pointermove", (e) => {
    if (
      pointer &&
      Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) > 10
    )
      clearTimeout(hold);
  });
  listen(host, "pointerup", (e) => {
    if (pointer?.id !== e.pointerId) return;
    clearTimeout(hold);
    const dx = e.clientX - pointer.x,
      dy = e.clientY - pointer.y;
    pointer = null;
    if (Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy) * 1.2)
      void advance(dx < 0 ? 1 : -1);
    else if (Math.hypot(dx, dy) < 13) void advance(1);
  });
  listen(host, "pointercancel", () => {
    pointer = null;
    clearTimeout(hold);
  });
  listen(host, "keydown", (e) => {
    if (e.key === " ") {
      e.preventDefault();
      toggle();
    }
    if (e.key === "Enter") {
      e.preventDefault();
      void advance(1);
    }
  });
  listen(document, "visibilitychange", sync);
  listen(reduced, "change", sync);
  track(
    new IntersectionObserver(
      ([entry]) => {
        visible = entry.intersectionRatio >= 0.23;
        sync();
      },
      { threshold: [0, 0.23] },
    ),
  ).observe(host);
  signal.addEventListener(
    "abort",
    () => {
      clearTimeout(timer);
      clearTimeout(hold);
      stopWipe?.();
      clearVideo();
    },
    { once: true },
  );
  frame.querySelector("img").classList.add("rewind-photo");
  return sync;
}
