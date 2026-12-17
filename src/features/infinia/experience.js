import { workshopArchive } from "./workshopArchive";
import { lifetime } from "./lifetime";
import { festivalNavigation } from "./navigation";
import { effects } from "./effects";

export function mountFestival(host, signal) {
  const { schedule, unschedule, after, track, listen } = lifetime(signal);
  let showOpening = !matchMedia("(prefers-reduced-motion:reduce)").matches && !location.hash;
  try {
    if (sessionStorage.getItem("infinia-intro")) showOpening = false;
    if (showOpening) sessionStorage.setItem("infinia-intro", "seen");
  } catch {}
  if (showOpening) host.classList.add("intro");
  // Sahrdaya, Kodakara — a 212-pixel elevation. Shared between the valley, the two skies and the postcard.
  function facade(c, x, y, scale, night, lit = 1, ground = false) {
    c.save();
    c.translate(x, y);
    c.scale(scale, scale);
    const r = (x, y, w, h, f) => {
      c.fillStyle = f;
      c.fillRect(x, y, w, h);
    };
    const [wall, rim, side, tile, slope, roof, shadow, glass, gold, ink] = night
      ? ["#9d82cd", "#dac1ef", "#654d94", "#725aab", "#574383", "#372561", "#47346c", "#1e183d", "#ffce9f", "#130f29"]
      : [
          "#f4c4ce",
          "#ffe2cf",
          "#cb8ea5",
          "#cd587c",
          "#a83c6c",
          "#802e60",
          "#965787",
          "#42295f",
          "#ffd989",
          "#221638",
        ];
    const ran = (i) => Math.abs(Math.sin(i * 42.37) * 423) % 1;
    r(-100, 29, 200, 34, ink);
    r(-99, 30, 198, 24, wall);
    for (let s of [-1, 1]) {
      c.save();
      c.scale(s, 1);
      // Hipped roof and the two set-back returns at the ends of the building.
      for (let j = 0; j < 23; j++) {
        const w = 74 + Math.round(j * 1.35);
        r(0, 6 + j, w, 1, j === 0 ? rim : tile);
        if (j > 0) r(74 - Math.floor(j / 3), 6 + j, w - 74 + Math.floor(j / 3), 1, slope);
        if (j % 3 === 2) r(1, 6 + j, w - 10, 1, slope);
      }
      r(0, 28, 105, 2, roof);
      r(0, 30, 104, 1, rim);
      r(0, 31, 104, 2, side);
      r(72, 33, 2, 22, shadow);
      r(75, 33, 24, 21, side);
      r(77, 33, 21, 21, wall);
      for (const a of [15, 24, 33, 55, 64, 79, 86, 93]) {
        for (let f = 0; f < 2; f++) {
          let b = 35 + f * 10,
            w = a > 70 ? 4 : 5;
          r(a - 1, b - 1, w + 2, 8, rim);
          r(a, b, w, 6, glass);
          const u = ran((a + f * 128) * s + 72);
          if (u < lit * (night ? 0.69 : 0.2)) r(a, b + 1, w, 4, gold);
          else r(a, b + 1, w, 2, shadow);
          r(a + 2, b, 1, 6, shadow);
          r(a - 1, b + 6, w + 2, 1, side);
        }
      }
      // Three gables, twin tall glazing strips, open arcade at ground level.
      r(40, 26, 14, 28, side);
      r(40, 26, 13, 28, wall);
      for (let j = 0; j < 10; j++) r(46 - j, 16 + j, 1 + j * 2, 1, j === 9 ? rim : slope);
      r(41, 26, 11, 3, side);
      r(41, 31, 11, 23, glass);
      r(43, 30, 7, 1, glass);
      for (let k = 0; k < 3; k++) r(43 + 3 * k, 31, 1, 23, shadow);
      r(0, 53, 101, 2, side);
      r(0, 53, 101, 1, rim);
      r(0, 55, 101, 2, shadow);
      for (let x = 12; x < 101; x += 14) {
        r(x, 57, 2, 7, wall);
        r(x, 57, 1, 7, rim);
        r(x - 1, 57, 4, 1, side);
      }
      c.restore();
    }
    r(-12, 22, 24, 32, side);
    r(-11, 21, 22, 32, wall);
    for (let j = 0; j < 12; j++) r(-j - 1, 10 + j, j * 2 + 2, 1, j == 11 ? rim : slope);
    r(-2, 17, 4, 4, rim);
    r(-6, 19, 12, 2, rim);
    for (let a of [-9, 1]) {
      r(a, 36, 8, 17, glass);
      r(a + 1, 35, 6, 1, glass);
      r(a + 3, 36, 1, 17, shadow);
      r(a, 26, 8, 6, glass);
      r(a + 1, 26, 6, 3, gold);
    }
    r(-13, 32, 26, 2, rim);
    r(-12, 34, 24, 1, shadow);
    r(-11, 53, 22, 1, rim);
    for (let k = 0; k < 4; k++) {
      r(-98 - k * 2, 63 + k * 2, 196 + 4 * k, 2, shadow);
      r(-98 - k * 2, 63 + k * 2, 196 + 4 * k, 1, side);
    }
    if (ground) {
      for (let i = -146; i < 146; i += 2) {
        let a = Math.abs(i),
          top =
            69 +
            Math.round(1.8 * Math.sin(i / 9) + Math.cos(i / 6) + ran(i) * 3) -
            Math.floor(Math.max(0, a - 103) / 2);
        r(i, top, 3, Math.round((146 - a) * 0.52) + 3, ink);
        r(i, top, 3, 3, shadow);
        if (a < 15) {
          r(i, 70, 2, 1, side);
          r(i, 73, 2, 1, shadow);
        }
        if (a > 21 && a < 122 && i % 8 === 0) {
          let h = 6 + Math.floor(ran(i + 71) * 14);
          r(i, top - h, 2, h + 1, ink);
          for (let j = 2; j < h - 2; j += 2) r(i - Math.floor(j / 4), top - h + j, 2 + 2 * Math.floor(j / 4), 2, ink);
          if (i % 24 === 0) r(i + 4, top - 3, 2, 2, gold);
        }
      }
    }
    c.restore();
  }
  function panorama(c, night, t) {
    let seed = 1781;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const r = (x, y, w, h, f) => {
      c.fillStyle = f;
      c.fillRect(Math.round(x), Math.round(y), w, h);
    };
    const circle = (x, y, radius, col) => {
      for (let b = -radius; b <= radius; b++) {
        let a = Math.floor(Math.sqrt(radius * radius - b * b));
        r(x - a, y + b, a * 2 + 1, 1, col);
      }
    };
    const [air, haze, glow, cloud, hill, leaf, mid, low, floor, sun] = night
      ? ["#100d19", "#45326d", "#9f74cc", "#7963b1", "#4c397d", "#483672", "#2d2150", "#17112d", "#08070d", "#ffe5c5"]
      : [
          "#100d19",
          "#885baf",
          "#ffb491",
          "#f49fa7",
          "#a0629a",
          "#653d83",
          "#412857",
          "#231536",
          "#08070d",
          "#fff0c8",
        ];
    const sky = (j) => blend(air, glow, Math.max(0, Math.min(1, j / 67)) ** 1.18);
    for (let j = 0; j < 130; j++) r(0, j, 440, 1, sky(j));
    for (let k = 0; k < 450; k++) {
      const x = rand() * 440,
        y = rand() * 62;
      r(x, y, 1, 1, blend(sky(y), sun, rand() * (night ? 0.85 : 0.44)));
    }
    const a = night ? 298 : 131,
      py = (night ? 53 : 28) + (night ? -34 : 27) * t;
    circle(a, py, night ? 10 : 20, sun);
    if (night) circle(a + 4, py - 4, 9, sky(py));
    for (let k = 0; k < 22; k++) {
      let x = rand() * 488 - 34 + (t - 0.5) * 23,
        y = rand() * 32 + 17;
      for (let j = 0; j < 6; j++)
        r(
          x + rand() * 23,
          y + rand() * 4,
          Math.floor(3 + rand() * 35),
          1,
          blend(sky(y), cloud, 0.28 + rand() * 0.35),
        );
    }
    for (let j = 0; j < 3; j++)
      for (let x = 0; x < 440; x += 2) {
        let y = 59 + j * 11 + Math.sin(x * 0.04 + j * 2) * 8 + Math.cos(x * 0.103 + j) * 4 + rand() * 3;
        r(x, y, 2, 60, [hill, leaf, mid][j]);
      }
    const crown = (x, y, s) => {
      for (let j = 0; j < 22; j++) {
        let dx = (rand() - 0.5) * s,
          dy = (rand() - 0.5) * s;
        circle(x + dx, y + dy, Math.round(1 + rand() * s * 0.32), dy < -s * 0.3 ? leaf : dy < -1 ? mid : low);
      }
    };
    for (let k = 0; k < 60; k++) crown(rand() * 440, 74 + rand() * 14, 12);
    facade(c, 220, 24 + Math.round((1 - t) * 14), 1, night, 0.18 + 0.82 * t);
    r(0, 103, 440, 40, floor);
    for (let j = 0; j < 13; j++) {
      r(0, 95 + j, 440, 1, blend(mid, floor, j / 12));
      r(207 - j * 3, 95 + j, 26 + 6 * j, 1, blend(leaf, floor, j / 12));
    }
    function palm(x, y, h, s) {
      for (let j = 0; j < h; j++) r(x + s * Math.floor((j * j) / (h * 9)), y - j, 2, 1, low);
      let X = x + s * Math.floor(h / 9),
        Y = y - h;
      for (let j = 0; j < 11; j++) {
        let w = (j % 2 ? -1 : 1) * (8 + rand() * 13),
          rise = rand() * 12 + 3;
        for (let i = 0; i <= 16; i++) {
          let u = i / 16,
            v = Y - Math.sin(u * 2.8) * rise + u * 7;
          r(X + w * u, v, 2, 2 + Math.floor(rand() * 4), i < 9 ? low : mid);
        }
      }
    }
    for (let d of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        let x = 220 + d * (23 + i * 14);
        r(x, 84, 1, 13, low);
        crown(x, 83, 8);
        crown(x, 78, 5);
      }
      for (let i = 0; i < 9; i++) {
        let x = 220 + d * (102 + i * 18);
        crown(x, 85, 16);
        palm(x, 98, Math.round(28 + rand() * 46), d);
      }
      for (let i = 0; i < 5; i++) {
        let x = 220 + d * (60 + 27 * i);
        r(x, 79, 1, 20, floor);
        r(x - 2, 79, 5, 1, floor);
        r(x - 1, 80, 3, 3, sun);
        r(x - 1, 83, 3, 1, floor);
      }
      for (let i = 0; i < 30; i++) crown(220 + d * (77 + rand() * 147 + (1 - t) * 40), 103, 11);
    }
    let pos = Math.round(139 + 81 * t);
    r(pos - 8, 101, 16, 1, low);
    spaceman(c, pos, 101 - (t > 0.99 ? 0 : Math.floor(Math.abs(Math.sin(5 * Math.PI * t)) * 3)), 1);
    for (let j = 0; j < 65; j++) {
      let x = rand() * 440,
        y = rand() * 10 + 94;
      if (Math.abs(x - 220) > 27) r(x, y, 2, 1, rand() > 0.95 ? sun : mid);
    }
  }

  const theme = getComputedStyle(host);
  const MC = Object.fromEntries(
    "space alternate surface plum accent violet highlight text muted pixel"
      .split(" ")
      .map((key) => [key, theme.getPropertyValue("--" + key).trim()]),
  );
  const faceSans = theme.getPropertyValue("--sans").trim(),
    faceMono = theme.getPropertyValue("--mono").trim();
  const hexByte = (x) => Math.round(x).toString(16).padStart(2, "0");
  const blend = (a, b, t) =>
    "#" +
    [1, 3, 5]
      .map((i) => hexByte(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t))
      .join("");
  const alpha = (color, t) => color + hexByte(Math.max(0, Math.min(t, 1)) * 255);
  const $ = (s) => host.querySelector(s),
    reduced = matchMedia("(prefers-reduced-motion:reduce)"),
    canvas = $("#land"),
    g = canvas.getContext("2d"),
    ground = document.createElement("canvas"),
    ctx = ground.getContext("2d");
  let W,
    H,
    base,
    px = 0,
    py = 0,
    face = 1,
    flight = -10000,
    active = true,
    frame,
    prev = -100,
    level = 0,
    anim = 0;
  let stopped = false,
    travelling = false;
  const travelTo = festivalNavigation(host, signal, () => reduced.matches || stopped);
  const pilot = [
      "    ######   ",
      "   #wwwwww#  ",
      "  #ww######  ",
      "  #w#llllk## ",
      "  #w#kkkklk# ",
      "  #v#kkkkkk# ",
      "  #vw######  ",
      "   #vwwww#   ",
      " ##v#######  ",
      "#pp#wwvwwpw# ",
      "#pp#w#www#ww#",
      "#pp#v#ppp#vv#",
      " ##ww#####ww#",
      "  ###vwvw### ",
      "    #vw#w#   ",
      "    #ww#ww#  ",
      "    ### ###  ",
    ],
    ink = { "#": MC.space, w: MC.text, v: MC.accent, p: MC.violet, l: MC.accent, k: MC.surface };
  const far = document.createElement("canvas"),
    near = document.createElement("canvas");
  function resize() {
    W = canvas.width = ground.width = canvas.clientWidth;
    H = canvas.height = ground.height = canvas.clientHeight;
    const m = W < 700,
      step = m ? 5 : Math.max(6, Math.round(W / 180)),
      a = Math.round((W * 0.194) / step) * step,
      b = Math.round((W * 0.285) / step) * step;
    let seed = 31;
    function rand() {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    }
    const layers = [
      [
        MC.violet,
        [
          [0, 0.28],
          [0.07, 0.45],
          [0.15, 0.32],
          [0.24, 0.59],
          [0.33, 0.46],
          [0.48, 0.76],
          [0.61, 0.61],
          [0.72, 0.67],
          [0.84, 0.32],
          [0.92, 0.5],
          [1, 0.18],
        ],
      ],
      [
        blend(MC.violet, MC.plum, 0.43),
        [
          [0, 0.49],
          [0.09, 0.32],
          [0.18, 0.54],
          [0.29, 0.73],
          [0.36, 0.65],
          [0.52, 0.87],
          [0.73, 0.55],
          [0.81, 0.67],
          [0.94, 0.29],
          [1, 0.41],
        ],
      ],
      [
        MC.plum,
        [
          [0, 0.3],
          [0.08, 0.65],
          [0.19, 0.69],
          [0.27, 0.85],
          [0.46, 0.9],
          [0.59, 0.76],
          [0.71, 0.84],
          [0.86, 0.49],
          [0.93, 0.55],
          [1, 0.41],
        ],
      ],
      [
        MC.surface,
        [
          [0, 0.65],
          [0.12, 0.55],
          [0.24, 0.8],
          [0.44, 0.94],
          [0.66, 0.89],
          [0.78, 0.76],
          [0.88, 0.78],
          [0.94, 0.61],
          [1, 0.58],
        ],
      ],
      [
        MC.alternate,
        [
          [0, 0.54],
          [0.09, 0.6],
          [0.17, 0.48],
          [0.22, 0.48],
          [0.28, 0.91],
          [0.45, 1],
          [0.65, 0.96],
          [0.79, 0.9],
          [0.86, 0.76],
          [0.94, 0.81],
          [1, 0.65],
        ],
      ],
      [
        MC.space,
        [
          [0, 0.71],
          [0.09, 0.76],
          [0.17, 0.65],
          [0.24, 0.65],
          [0.3, 0.98],
          [0.44, 1],
          [0.57, 1],
          [0.72, 0.97],
          [0.83, 0.86],
          [0.9, 0.87],
          [1, 0.8],
        ],
      ],
    ];
    far.width = near.width = W;
    far.height = near.height = H;
    for (let [i, [color, pts]] of layers.entries()) {
      if (i === 3) {
        const k = Math.min(H * 0.0047, W * 0.00167);
        for (const p of [ctx, far.getContext("2d")]) {
          p.imageSmoothingEnabled = false;
          facade(p, Math.round(W * 0.5), Math.round(H * 0.485), k, true, 0.64, true);
        }
      }
      let plane = (i < 3 ? far : near).getContext("2d");
      plane.fillStyle = color;
      ctx.fillStyle = color;
      let k = 1;
      for (let x = 0; x < W; x += step) {
        let t = x / W;
        while (t > pts[k][0]) k++;
        const [l, y] = pts[k - 1],
          [r, z] = pts[k];
        let top =
          y +
          ((z - y) * (t - l)) / (r - l) +
          0.018 * Math.sin(50 * t + i) +
          0.012 * Math.cos(130 * t) +
          0.015 * (rand() - 0.5);
        if (i === 4 && t > 0.148 && t < 0.226) top = 0.48;
        if (i === 4 && t >= 0.226 && t < 0.268) top = 0.48 + 10 * (t - 0.226);
        let Y = Math.round((top * H) / step) * step;
        ctx.fillRect(x, Y, step, H - Y);
        plane.fillRect(x, Y, step, H - Y);
        if (i < 5) {
          const edge = blend(color, MC.highlight, i === 4 ? 0.56 : 0.26);
          const shade = blend(color, MC.space, 0.28);
          for (let p of [ctx, plane]) {
            p.fillStyle = edge;
            if (i !== 5) p.fillRect(x, Y, step, Math.max(1, (step * 0.32) | 0));
            p.fillStyle = shade;
            for (let m = 0; m < 6; m++)
              if (random(m + x * 3 + i * 91) > 0.68) p.fillRect(x, Y + step * (m + 1), step, step);
            p.fillStyle = color;
          }
        }
        if (i === 4 && t > 0.15 && t < 0.22) base = Y;
      }
    }
    px = a;
    py = base;
    paint(0);
  }
  function paint(t) {
    g.clearRect(0, 0, W, H);
    if (stopped || reduced.matches || scrollY <= 0) {
      g.drawImage(ground, 0, 0);
    } else {
      g.drawImage(far, 0, Math.min(52, Math.round(scrollY * 0.18)));
      g.drawImage(near, 0, 0);
    }
    let u = W < 700 ? 2 : Math.min(4, Math.max(2, Math.round(W / 450))),
      x = px,
      y = py;
    let phase = stopped || reduced.matches ? 0 : (t % 9200) / 9200,
      hop = 0;
    if (!stopped && !reduced.matches && t >= flight && t - flight < 1480)
      hop = Math.max(hop, Math.sin((Math.PI * (t - flight)) / 1480) * 1.9);
    let rise = Math.round((hop * u * 10) / u) * u;
    if (!travelling) {
      g.save();
      g.translate(x, y - rise);
      g.scale(face * u, u);
      for (let i = 0; i < pilot.length; i++)
        for (let j = 0; j < pilot[i].length; j++) {
          let c = pilot[i][j];
          if (c === " ") continue;
          g.fillStyle = ink[c];
          g.fillRect(j - 6, i - 17, 1, 1);
        }
      if (!stopped && !reduced.matches && phase > 0.09 && phase < 0.22 && !hop) {
        g.fillStyle = ink["#"];
        g.fillRect(6, -8, 3, 4);
        g.fillStyle = ink.w;
        g.fillRect(6, -7, 2, 2);
        let lift = Math.sin(t * 0.015) > 0 ? 1 : 0;
        g.fillRect(7, -8 - lift, 1, 2);
        g.fillStyle = ink.p;
        g.fillRect(7, -5, 2, 1);
      }
      if (hop > 0.08) {
        g.fillStyle = MC.accent;
        g.fillRect(-5, -4, 2, 2);
        g.fillStyle = MC.violet;
        g.fillRect(-5, -1, 1, 1);
        if (hop > 0.45) g.fillRect(-4, 1, 1, 1);
      }
      g.restore();
    }
  }
  function loop(t) {
    if (stopped || !active || reduced.matches || document.hidden) return;
    if (t - prev > (W < 760 ? 90 : 55)) {
      paint(t);
      prev = t;
    }
    frame = schedule(loop);
  }
  function resume() {
    unschedule(frame);
    paint(0);
    if (!reduced.matches && active && !stopped) frame = schedule(loop);
  }
  track(
    new IntersectionObserver(([entry]) => {
      active = entry.isIntersecting;
      resume();
    }),
  ).observe(canvas);
  listen(document, "visibilitychange", resume);
  listen(reduced, "change", resume);
  $("#start").addEventListener("pointerdown", (e) => {
    if (e.clientY >= canvas.getBoundingClientRect().top && !reduced.matches) {
      flight = performance.now();
      face = e.clientX < px ? -1 : 1;
    }
  });
  $("#start").onpointermove = (e) => {
    if (e.pointerType !== "mouse" || stopped || reduced.matches) return;
    face = e.clientX < px ? -1 : 1;
  };
  listen(window, "resize", resize);
  resize();
  for (const part of host.querySelectorAll("main>article,main>section")) part.tabIndex = -1;
  const lines = [...host.querySelectorAll("#paths path")],
    digits = [...host.querySelectorAll("#digits b")];
  function story() {
    const h = innerHeight,
      top = $("#ask").getBoundingClientRect().top,
      clamp = (n) => Math.min(1, Math.max(0, n));
    const v = stopped || reduced.matches ? 1 : clamp((h - $("#paths").getBoundingClientRect().top) / (0.53 * h));
    lines.forEach((l, i) => {
      let z = clamp(v * 1.3 - Math.abs(2.5 - i) * 0.1);
      l.style.strokeDashoffset = 1 - z;
      digits[i].style.opacity = 0.66 + 0.34 * clamp((z - 0.75) * 4);
    });
    $("#ask .thread").style.transform = `scaleY(${stopped || reduced.matches ? 1 : clamp((h - top) / (0.55 * h))})`;
    travel();
    $("#choice").style.opacity =
      stopped || reduced.matches
        ? 1
        : 0.75 + 0.25 * clamp((h - $("#choice").getBoundingClientRect().top) / (0.12 * h));
  }
  listen(window, "scroll", story, { passive: true });
  listen(window, "resize", story);
  listen(reduced, "change", story);
  const gate = $("#gate"),
    mark = $("#mark"),
    root = host,
    fly = $("#fly"),
    card = $("#card"),
    sign = $("#sign");
  let jobs = [],
    sky = 0;
  function cancel() {
    root.classList.remove("intro");
    jobs.splice(0).forEach((a) => a.cancel());
  }
  function intro(force = false) {
    cancel();
    if (stopped || reduced.matches || (!force && (scrollY > 2 || location.hash))) return;
    root.classList.add("intro");
    const a = (sel, frames, delay, duration, easing = "cubic-bezier(.18,.82,.22,1)") => {
      const j = $(sel).animate(frames, { delay, duration, easing, fill: "both" });
      jobs.push(j);
      return j;
    };
    const show = (sel, x, y, t) => a(sel, [{ opacity: x }, { opacity: y }], 0, t, "steps(1,end)");
    show("#one", 1, 0, 1067);
    show("#two", 0, 1, 1067);
    a("#two", [{ visibility: "visible" }, { visibility: "hidden" }], 0, 2083, "steps(1,end)");
    show("#three", 0, 1, 2083);
    a("#three span", [{ transform: "translateY(110%)" }, { transform: "translateY(0)" }], 2083, 500);
    a(
      "#mark",
      [
        { opacity: 0, transform: "scale(.04)" },
        { opacity: 1, transform: "scale(1)" },
      ],
      0,
      1000,
      "cubic-bezier(.14,.8,.34,1)",
    );
    a("#mark", [{ backgroundColor: MC.text }, { backgroundColor: MC.accent }], 2020, 310);
    a("#center", [{ opacity: 1 }, { opacity: 0 }], 3070, 365, "cubic-bezier(.45,0,.3,1)");
    a("#gate", [{ backgroundColor: MC.space }, { backgroundColor: MC.space + "00" }], 3220, 340, "ease-in-out");
    for (const [sel, d, dy, time] of [
      ["#land", 3230, 20, 730],
      [".lead h1", 3300, 10, 610],
      ["header", 3440, 0, 480],
      [".go", 3500, 7, 520],
    ])
      a(
        sel,
        [
          { opacity: 0, transform: `translateY(${dy}px)` },
          { opacity: 1, transform: "none" },
        ],
        d,
        time,
      );
    jobs[jobs.length - 1].onfinish = cancel;
  }
  $("#replay").onclick = () => {
    cancel();
    history.replaceState(history.state, "", location.pathname + location.search);
    scrollTo({ top: 0, behavior: "instant" });
    schedule(() => intro(true));
  };
  listen(
    window,
    "scroll",
    () => {
      if (scrollY > 3 && jobs.length) cancel();
    },
    { passive: true },
  );
  listen(window, "keydown", (e) => {
    if (e.key === "Escape" || e.key === "Tab") cancel();
  });
  gate.addEventListener("click", () => {
    showOpening = false;
    cancel();
  });
  function spaceman(c, x, y, u, flip = 1) {
    c.save();
    c.translate(x, y);
    c.scale(flip * u, u);
    pilot.forEach((row, i) =>
      [...row].forEach((ch, j) => {
        if (ink[ch]) {
          c.fillStyle = ink[ch];
          c.fillRect(j - 6, i - 17, 1, 1);
        }
      }),
    );
    c.restore();
  }
  spaceman(fly.getContext("2d"), 24, 68, 4);
  function travel() {
    let r = canvas.getBoundingClientRect(),
      s = $("#paths").getBoundingClientRect(),
      d = Math.max(0, Math.min(1, scrollY / Math.max(1, $("#start").offsetHeight * 0.98))),
      t = d * d * (3 - 2 * d),
      u = W < 700 ? 2 : Math.min(4, Math.max(2, Math.round(W / 450))),
      moving = !reduced.matches && !stopped && d > 0.001;
    if (moving !== travelling) {
      travelling = moving;
      paint(performance.now());
    }
    fly.style.display = moving ? "block" : "none";
    if (moving) {
      let x = px + (W * 0.5 - px) * t - Math.sin(t * Math.PI) * W * 0.06,
        y = (r.top + scrollY + py) * (1 - t) + (s.top + scrollY - 10) * t - 75 * Math.sin(t * Math.PI);
      fly.style.width = u * 13 + "px";
      fly.style.height = u * 17 + "px";
      fly.style.transform = `translate(${x - u * 6}px,${y - u * 17}px) rotate(${Math.sin(t * Math.PI) * 14}deg)`;
    }
  }
  function random(i) {
    const a = Math.sin(i * 368.7) * 5558;
    return a - Math.floor(a);
  }
  function ascii(c, w, h) {
    c.textAlign = "center";
    c.font = `12px ${faceMono}`;
    for (let y = 0; y < h; y += 15)
      for (let x = 0; x < w; x += 10) {
        let d = (Math.abs(x - w * 0.5) / w) * 2,
          v = random(x * 3 + y * 7);
        if (d < 0.58 && v < 0.985) continue;
        let m = Math.sin(y / 130 + Math.cos(x / 130) * 1.8) * 0.07;
        if (d > 0.78 + m + 0.04 * Math.sin(y / 39 + x / 80)) {
          let bank = " ·.:+=xX#";
          c.fillStyle = `${alpha(MC.violet, 0.12 + 0.35 * v)}`;
          c.fillText(bank[Math.max(0, Math.min(8, Math.floor((d - 0.78 - m) * 23 + v * 3)))], x, y);
        } else if (v > 0.966) {
          c.fillStyle = MC.accent + "97";
          c.fillText(v > 0.996 ? "+" : ".", x, y);
        }
      }
  }
  function hills(c, w, h, pal) {
    let step = Math.max(4, Math.round(w / 140));
    for (let [i, color] of pal.entries()) {
      c.fillStyle = color;
      for (let x = 0; x < w; x += step) {
        let t = x / w,
          f =
            0.35 +
            0.13 * i +
            0.135 * Math.sin(7 * t + i * 2) +
            0.07 * Math.sin(18 * t + i) +
            0.02 * Math.cos(54 * t + i) +
            0.015 * random(x + i);
        if (i === pal.length - 1 && t > 0.62 && t < 0.81) f = 0.72;
        let y = Math.round((f * h) / step) * step;
        c.fillRect(x, y, step, h - y);
      }
    }
  }
  function scenes() {
    for (let sel of ["#stars", "#night"]) {
      let a = $(sel),
        c = a.getContext("2d"),
        w = (a.width = a.clientWidth),
        h = (a.height = a.clientHeight);
      if (sel === "#stars") ascii(c, w, h);
      else {
        for (let i = 0; i < w * 0.13; i++) {
          c.fillStyle = MC.accent + "80";
          c.fillRect(random(i) * w, random(i + 332) * h, 2, 2);
        }
        c.save();
        let start = Math.floor(h * 0.66);
        c.translate(0, start);
        hills(c, w, h - start, [MC.violet, blend(MC.violet, MC.plum, 0.5), MC.plum, MC.surface, MC.space]);
        spaceman(
          c,
          Math.round(w * 0.72),
          Math.round((0.72 * (h - start)) / Math.max(4, Math.round(w / 140))) * Math.max(4, Math.round(w / 140)),
          w > 700 ? 3 : 2,
          -1,
        );
        c.restore();
      }
    }
  }
  function printCard() {
    $("#cardFeedback").textContent = "";
    card.setAttribute(
      "aria-label",
      "Personalised INFINIA postcard with " + $(".buttons [aria-pressed=true]").textContent + " sky",
    );
    const c = card.getContext("2d"),
      colors = [
        [MC.highlight, MC.space, MC.accent, MC.violet, blend(MC.violet, MC.plum, 0.48), MC.plum, MC.alternate],
        [MC.violet, MC.space, MC.accent, MC.highlight, MC.plum, MC.surface, MC.space],
        [MC.space, MC.text, MC.plum, blend(MC.plum, MC.violet, 0.4), MC.violet, MC.accent, MC.highlight],
        [MC.alternate, MC.highlight, MC.accent, MC.violet, MC.highlight, MC.plum, MC.surface],
        [MC.surface, MC.text, MC.violet, MC.highlight, MC.accent, MC.plum, MC.space],
      ][sky];
    c.fillStyle = colors[0];
    c.fillRect(0, 0, 1080, 810);
    c.fillStyle = colors[1];
    c.textAlign = "left";
    c.font = `500 28px ${faceSans}`;
    c.fillText("INFINIA 3.0   /   IEEE Sahrdaya", 57, 74);
    c.font = `400 79px ${faceSans}`;
    c.fillText("Beyond boundaries.", 52, 208, 974);
    c.fillText("Into possibilities.", 52, 296, 974);
    c.font = `400 34px ${faceSans}`;
    c.fillText("— " + (sign.value.trim() || "A fellow explorer"), 58, 378, 750);
    c.fillStyle = colors[2];
    for (let i = 0; i < 44; i++) {
      let x = Math.round(random(i) * 1060),
        y = 405 + Math.round(random(i + 88) * 220);
      c.fillRect(x, y, 4, 4);
    }
    c.save();
    c.translate(0, 378);
    hills(c, 1080, 432, colors.slice(2));
    facade(c, 380, 69, 3, true, 1, true);
    spaceman(c, 787, 312, 8, -1);
    c.restore();
    if (sky === 4) {
      c.strokeStyle = MC.accent;
      c.lineWidth = 3;
      c.beginPath();
      for (const [x, y] of [
        [670, 428],
        [741, 397],
        [816, 467],
        [900, 418],
        [966, 448],
      ]) {
        c.lineTo(x, y);
        c.fillStyle = MC.pixel;
        c.fillRect(x - 6, y - 6, 12, 12);
      }
      c.stroke();
    }
    c.fillStyle = sky === 1 ? MC.surface : colors[4];
    c.fillRect(917, 67, 11, 127);
    c.fillRect(859, 125, 127, 11);
    c.fillRect(904, 112, 37, 37);
  }
  $(".buttons")
    .querySelectorAll("button")
    .forEach(
      (b, i) =>
        (b.onclick = () => {
          sky = i;
          for (let t of $(".buttons").children) t.setAttribute("aria-pressed", t === b);
          printCard();
        }),
    );
  sign.oninput = printCard;
  $("#download").onclick = () => {
    printCard();
    card.toBlob((blob) => {
      const feedback = $("#cardFeedback");
      if (!blob) {
        feedback.textContent = "Unable to create the PNG. Please try again.";
        return;
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "INFINIA-3-postcard.png";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 15000);
      feedback.textContent = "1080 × 810 PNG · " + $(".buttons [aria-pressed=true]").textContent + " sky";
    }, "image/png");
  };
  $("#motion").onclick = () => {
    stopped = !stopped;
    $("#motion").textContent = stopped ? "Resume motion" : "Pause motion";
    root.classList.toggle("quiet", stopped);
    story();
    resume();
  };
  listen(window, "resize", () => {
    cancel();
    scenes();
    travel();
  });
  listen(reduced, "change", () => {
    cancel();
    travel();
  });
  scenes();
  story();
  printCard();
  if (showOpening) intro();
  document.fonts.ready.then(() => {
    if (!signal.aborted) printCard();
  });
  const lab = $("#workshop"),
    screen = $("#machine").getContext("2d"),
    hands = $("#hands"),
    left = new Image(),
    right = new Image();
  left.src = "/media/infinia/3/left.webp";
  right.src = "/media/infinia/3/right.webp";
  let visibleLab = false,
    loaded = false,
    blink = 0,
    clock = 0,
    focusPC = false,
    runId,
    prevLab = 0,
    exploreX = -999,
    exploreY = -999;
  function pc(ms) {
    const c = screen;
    let rect = (x, y, w, h, col) => {
      c.fillStyle = col;
      c.fillRect(x, y, w, h);
    };
    let ink = MC.surface,
      lite = MC.highlight,
      mid = MC.violet,
      violet = MC.violet;
    c.clearRect(0, 0, 84, 74);
    rect(6, 69, 72, 2, MC.plum);
    rect(15, 4, 54, 51, ink);
    rect(12, 7, 60, 45, ink);
    rect(15, 7, 54, 45, mid);
    rect(15, 7, 51, 42, lite);
    rect(17, 9, 47, 38, MC.accent);
    rect(20, 12, 42, 32, ink);
    rect(22, 14, 38, 28, MC.space);
    rect(24, 15, 34, 1, MC.plum);
    rect(24, 18, 1, 20, MC.plum);
    rect(67, 10, 2, 38, violet);
    rect(20, 46, 11, 1, mid);
    rect(55, 46, 6, 2, ink);
    rect(56, 46, 3, 1, focusPC ? MC.text : violet);
    rect(33, 55, 18, 5, ink);
    rect(36, 55, 12, 3, mid);
    rect(27, 59, 30, 2, ink);
    rect(15, 62, 54, 5, ink);
    rect(12, 65, 60, 4, ink);
    rect(16, 64, 52, 3, mid);
    for (let i = 0; i < 12; i++) rect(18 + i * 4, 64, 3, 1, ink);
    rect(34, 66, 16, 1, ink);
    const greet = focusPC || Math.floor(ms / 500) % 8 === 1;
    spaceman(c, greet ? 36 : 41, 36, 1);
    if (greet) {
      rect(43, 26, 2, 3, MC.text);
      rect(45, 24, 2, 3, MC.accent);
      rect(49, 19, 5, 2, MC.highlight);
      rect(49, 22, 5, 2, MC.highlight);
      rect(51, 26, 1, 1, MC.pixel);
    } else {
      rect(29, 22, 1, 1, mid);
      rect(54, 34, 1, 1, mid);
    }
  }
  let points = [];
  function sample() {
    if (!loaded) return;
    let w = hands.clientWidth,
      h = hands.clientHeight,
      d = Math.min(devicePixelRatio, 2),
      pitch = Math.max(3.25, Math.min(7, w / 220)),
      line = pitch * 1.37;
    hands.width = Math.round(w * d);
    hands.height = Math.round(h * d);
    let tmp = document.createElement("canvas"),
      cols = (tmp.width = Math.ceil(w / pitch)),
      rows = (tmp.height = Math.ceil(h / line)),
      c = tmp.getContext("2d", { willReadFrequently: true });
    points = [];
    [left, right].forEach((im, j) => {
      let dir = j ? 1 : -1;
      c.save();
      c.clearRect(0, 0, cols, rows);
      c.scale(1 / pitch, 1 / line);
      c.translate(w * 0.5 + dir * Math.max(w * 0.137, $("#machine").clientWidth * 0.72), h * 0.44 - dir * h * 0.04);
      c.scale(w * 0.0008, Math.min(w * 0.001, h / 410));
      c.rotate(j ? 0.79 : 0.69);
      c.drawImage(im, j ? -475 : -350, j ? -430 : -634, 880, 1086);
      c.restore();
      const data = c.getImageData(0, 0, cols, rows).data;
      for (let i = 0; i < cols * rows; i++) {
        const a = data[4 * i + 3] / 255,
          v = data[i * 4 + 1] / 255,
          seed = random(i);
        if (a < 0.12) continue;
        points.push([
          ((i % cols) + 0.5) * pitch,
          (Math.floor(i / cols) + 0.5) * line,
          Math.min(1, (0.18 + v * 1.47) * a * (0.79 + seed * 0.38)),
          seed,
          Math.min(5, Math.floor(v * 6 + seed * 0.8)),
        ]);
      }
    });
    c = hands.getContext("2d");
    c.setTransform(d, 0, 0, d, 0, 0);
    c.font = `600 ${line}px ${faceMono}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    panel(0);
  }
  const codes = [".:·", "-_;", "+/=~", "xz>7<", "A29X#", "8W@%"];
  function panel(ms) {
    pc(ms);
    const c = hands.getContext("2d"),
      w = hands.clientWidth;
    c.clearRect(0, 0, w, hands.clientHeight);
    let animate = ms && !reduced.matches && !stopped;
    c.globalAlpha = 1;
    const middle = hands.clientHeight * 0.45;
    for (let j of [-1, 1]) {
      const onset = w * 0.5 + j * Math.max(w * 0.137, $("#machine").clientWidth * 0.72);
      const stop = w * 0.5 + j * $("#machine").clientWidth * 0.34;
      for (let i = 0; i < 32; i++) {
        const p = i / 31,
          point = onset * (1 - p) + stop * p;
        const strength = animate ? 0.5 + 0.44 * Math.sin(ms * 0.004 - i * 0.27) : 0.55;
        c.fillStyle = alpha(i === 11 ? MC.pixel : MC.accent, 0.26 + strength * 0.69);
        const y =
          middle -
          j * hands.clientHeight * 0.045 * (1 - p) +
          Math.sin(p * 9 + (animate ? ms * 0.002 : 0)) * Math.sin(p * Math.PI) * 4;
        c.fillRect(Math.round(point), Math.round(y), i % 4 ? 1 : 2, i % 4 ? 1 : 2);
      }
    }
    for (let [x, y, a, seed, k] of points) {
      const dist = Math.abs(0.5 - x / w) * 2;
      let wave = animate ? Math.max(0, 1 - Math.abs(dist + (ms % 4100) / 1750 - 1.23) * 6) : 0,
        local = animate ? Math.max(0, 1 - Math.hypot(x - exploreX, y - exploreY) / 85) : 0,
        energy = Math.max(local, wave);
      let set = codes[k];
      c.fillStyle = energy > 0.2 ? (seed > 0.981 ? MC.pixel : MC.highlight) : MC.violet;
      c.globalAlpha = Math.min(1, a * (1 + energy * 0.85));
      let r = energy > 0.12 ? random(seed * 9999 + Math.floor(ms / 90)) : seed;
      c.fillText(
        set[Math.floor(r * set.length)],
        x + (x - exploreX) * local * 0.32,
        y + (y - exploreY) * local * 0.32,
      );
    }
  }
  function cycle(t) {
    if (!visibleLab || stopped || reduced.matches || document.hidden) return;
    if (t - prevLab >= (W < 760 ? 145 : 90)) {
      panel(t);
      prevLab = t;
    }
    runId = schedule(cycle);
  }
  function redraw() {
    unschedule(runId);
    panel(0);
    if (visibleLab && !stopped && !reduced.matches) runId = schedule(cycle);
  }
  Promise.all([left.decode(), right.decode()])
    .then(() => {
      if (signal.aborted) return;
      loaded = true;
      sample();
      redraw();
    })
    .catch(() => {});
  listen(window, "resize", sample);
  listen(document, "visibilitychange", redraw);
  listen(reduced, "change", redraw);
  $("#motion").addEventListener("click", redraw);
  $("#lab").onpointermove = (e) => {
    if (e.pointerType !== "mouse") return;
    const r = hands.getBoundingClientRect();
    exploreX = e.clientX - r.left;
    exploreY = e.clientY - r.top;
  };
  $("#lab").onpointerleave = () => (exploreX = -999);
  for (const type of ["pointerenter", "focus", "pointerleave", "blur"])
    $("#enlarge").addEventListener(type, () => {
      focusPC = type === "pointerenter" || type === "focus";
      pc(0);
    });
  track(
    new IntersectionObserver(([e]) => {
      visibleLab = e.isIntersecting;
      redraw();
    }),
  ).observe($("#lab"));

  workshopArchive({ host, listen, track, schedule, unschedule, random, MC, reduced, paused: () => stopped });

  // Festival preview, planner and arcade

  const days = [
    [
      [
        "Morning · Proposed",
        "Meet your crew",
        "Pick up your kit, meet the other teams and break the ice with people outside your department.",
      ],
      [
        "Afternoon · Proposed",
        "13 society zones",
        "Start with a question about computer vision. Then explore hands-on activities across 13 IEEE societies before a second talk on intelligent systems.",
      ],
      [
        "Evening · Proposed",
        "Student stage & jam",
        'Dance, live jamming and music over dinner. <a href="#live" class="plain">See the stage</a>',
      ],
      [
        "Late night · Proposed",
        "Movie night & gaming arena",
        'Choose a film or take the controls. Campus game titles and access details haven’t been announced. <a class="plain" href="#arcade">Play Star Catch</a>',
      ],
    ],
    [
      [
        "Morning · Proposed",
        "Smarter cars, safer roads",
        "Explore how driver assistance systems use sensors to spot what a driver might miss.",
      ],
      [
        "10 AM – 1 PM · Proposed",
        "Hands-on workshops",
        'Choose a track and spend the morning building something. <a href="#workshop" class="plain">See workshop details</a>',
      ],
      [
        "Afternoon · Proposed",
        "Project exhibition",
        "Walk the expo floor and meet the students behind the prototypes. See how their projects work, and ask what they would change next.",
      ],
      [
        "Finale · Proposed",
        "Closing performances",
        "One last gathering for the campus cultural programme. Performers and set times have not been announced.",
      ],
    ],
  ];
  const cacheKey = "ieee-infinia-3-flight-v1",
    route = $("#itinerary"),
    art = $("#routeCanvas"),
    passenger = $("#traveler");
  const shortlist = new Set(),
    badges = new Set();
  const sessions = days.flatMap((day, i) =>
    day.map(([when, title], n) => ({ id: `${i}-${n}`, day: i, title, when: when.split(" ·")[0] })),
  );
  function fromLocal() {
    try {
      const v = JSON.parse(localStorage.getItem(cacheKey) || "{}");
      for (const item of sessions) if (v.ids?.includes(item.id)) shortlist.add(item.id);
      for (const stamp of ["room", "stars"]) if (v.stamps?.includes(stamp)) badges.add(stamp);
    } catch {}
  }
  function remember() {
    try {
      localStorage.setItem(cacheKey, JSON.stringify({ ids: [...shortlist], stamps: [...badges] }));
    } catch {}
  }
  function stamp(id) {
    badges.add(id);
    remember();
    if (route.open) refreshPlan();
  }
  fromLocal();
  // One route model for sessions, the workshop lab and the PNG.
  let currentDay = 0,
    suggestion = null,
    pickSequence = [0, 0];
  function apply() {
    for (const b of host.querySelectorAll(".keep")) {
      const saved = shortlist.has(b.dataset.id);
      b.setAttribute("aria-pressed", saved);
      b.querySelector("span").textContent = saved ? "Saved" : "Save";
      b.title = saved ? "Remove from my plan" : "Save to my plan";
      const entry = sessions.find((s) => s.id === b.dataset.id);
      b.setAttribute(
        "aria-label",
        (saved ? "Saved, remove " : "Save ") + entry.title + (saved ? " from my plan" : " to my plan"),
      );
      b.closest(".session").classList.toggle("chosen", saved);
    }
    $("#routeBtn b").textContent = shortlist.size ? String(shortlist.size) : "";
    $("#myroute").textContent = shortlist.size ? "My plan (" + shortlist.size + ")" : "My plan";
    $("#myroute").classList.toggle("ready", shortlist.size > 0);
    $("#routeBtn").setAttribute(
      "aria-label",
      "My plan, " + shortlist.size + (shortlist.size === 1 ? " saved session" : " saved sessions"),
    );
    const inPlan = shortlist.has("1-1");
    $("#saveLab").setAttribute("aria-pressed", inPlan);
    $("#saveLab").textContent = inPlan ? "Remove from plan" : "Save to my plan";
    remember();
  }
  function toggleSession(id) {
    const session = sessions.find((item) => item.id === id);
    if (!session) return;
    const add = !shortlist.has(id);
    if (add) shortlist.add(id);
    else shortlist.delete(id);
    apply();
    $("#planStatus").textContent = session.title + (add ? " saved." : " removed.");
    host.querySelectorAll(".recommend").forEach((e) => e.classList.remove("recommend"));
    suggestion = null;
    $("#advice").textContent = add ? "Saved to your plan." : "Removed from your plan.";
    drawPip(add ? "saved" : "wave");
  }
  function drawPip(pose = "wave") {
    const el = $("#pip"),
      c = el.getContext("2d");
    c.clearRect(0, 0, 32, 25);
    const r = (x, y, w, h, col = MC.text) => {
      c.fillStyle = col;
      c.fillRect(x, y, w, h);
    };
    spaceman(c, 12, 22, 1);
    if (pose === "saved") {
      r(18, 13, 4, 3);
      r(20, 11, 9, 8, MC.violet);
      r(21, 10, 7, 8, MC.highlight);
      r(22, 12, 5, 1, MC.plum);
      r(22, 14, 3, 1, MC.plum);
      r(25, 16, 2, 1, MC.plum);
      r(23, 7, 2, 2, MC.pixel);
    } else if (pose === "look") {
      r(17, 12, 6, 2);
      r(21, 11, 3, 1);
      r(20, 7, 7, 4, MC.plum);
      r(18, 8, 8, 2, MC.accent);
      r(25, 6, 3, 6, MC.violet);
      r(27, 7, 1, 3, MC.highlight);
      r(29, 4, 1, 1, MC.pixel);
    } else {
      r(18, 12, 3, 3);
      r(20, 9, 2, 4);
      r(20, 8, 3, 2, MC.accent);
      r(23, 5, 2, 2, MC.pixel);
    }
    if (!stopped && !reduced.matches && pose !== "wave")
      el.animate([{ translate: "0 0" }, { translate: "0 -5px", offset: 0.45 }, { translate: "0 0" }], {
        duration: 340,
        easing: "ease-out",
      });
  }
  function refreshPlan() {
    apply();
    const list = $("#savedPicks");
    list.replaceChildren();
    const active = sessions.filter((s) => shortlist.has(s.id));
    $("#exportPlan").disabled = !active.length;
    $("#exportPlan").hidden = !active.length;
    $("#editPlan").textContent = active.length ? "Edit picks" : "Browse programme";
    $("#traveler").hidden = !active.length;
    $("label[for=traveler]").hidden = !active.length;
    $(".routeArt").hidden = !active.length;
    route.classList.toggle("empty", !active.length);
    $(".routeNote").textContent = active.length
      ? "Download your saved sessions as an image. This keepsake is separate from registration."
      : "Your plan is empty.";

    if (!active.length) {
      const p = document.createElement("p");
      p.textContent = "Select Save on a programme card to add a session here.";
      list.append(p);
    }
    for (const day of [0, 1]) {
      const picks = active.filter((s) => s.day === day);
      if (!picks.length) continue;
      const heading = document.createElement("h3");
      heading.textContent = `Day 0${day + 1}`;
      list.append(heading);
      for (const item of picks) {
        const line = document.createElement("div");
        line.className = "picked";
        line.textContent = item.title;
        let remove = document.createElement("button");
        remove.textContent = "×";
        remove.setAttribute("aria-label", "Remove " + item.title);
        remove.onclick = () => {
          const idx = [...list.querySelectorAll("button")].indexOf(remove);
          toggleSession(item.id);
          refreshPlan();
          const next = list.querySelectorAll("button");
          (next[idx] || next[idx - 1] || $("#editPlan")).focus();
        };
        line.append(remove);
        list.append(line);
      }
    }
    $("#planFeedback").textContent = badges.size
      ? `${badges.size} of 2 arcade stamps earned.`
      : "Win an arcade game to earn a stamp.";
    printRoute();
  }
  function openRoute() {
    route.showModal();
    route.scrollTop = 0;
    refreshPlan();
    if (!reduced.matches && !stopped)
      art.animate(
        [
          { opacity: 0.5, transform: "translateY(-14px) rotate(-2deg)" },
          { opacity: 1, transform: "rotate(2deg)" },
        ],
        { duration: 435, easing: "cubic-bezier(.2,.8,.2,1)" },
      );
  }
  $("#footPlan").onclick = $("#myroute").onclick = $("#routeBtn").onclick = openRoute;
  $("#closeRoute").onclick = () => route.close();
  route.addEventListener("click", (e) => {
    if (e.target === route) route.close();
  });
  $("#editPlan").onclick = () => {
    route.close();
    $("#days .switch [aria-pressed=true]").focus({ preventScroll: true });
    travelTo($("#days"));
  };
  passenger.oninput = () => {
    printRoute();
    $("#planFeedback").textContent = "Your name stays on this page.";
  };
  $("#exportPlan").onclick = () => {
    if (!shortlist.size) return;
    printRoute();
    art.toBlob((b) => {
      if (!b) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = "INFINIA-my-flight-plan.png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 15000);
      $("#planFeedback").textContent = "1080 × 1920 PNG · Preview, not an entry ticket.";
    });
  };
  document.fonts.ready.then(() => {
    if (!signal.aborted && route.open) printRoute();
  });
  function printRoute() {
    const c = art.getContext("2d"),
      black = MC.text,
      white = MC.alternate,
      violet = MC.accent;
    const rect = (x, y, w, h, col) => {
      c.fillStyle = col;
      c.fillRect(x, y, w, h);
    };
    function write(str, x, y, sz, color = black, weight = 480, align = "left", limit = 950, mono = false) {
      c.font = `${weight < 500 ? 400 : 500} ${sz}px ${mono ? faceMono : faceSans}`;
      c.textAlign = align;
      c.fillStyle = color;
      c.fillText(str, x, y, limit);
    }
    function cross(x, y, u, col) {
      for (let r = -4; r <= 4; r++) {
        const wide = r === 0 ? 4 : Math.abs(r) < 2 ? 1 : 0;
        rect(x - wide * u, y + r * u, u * (wide * 2 + 1), u, col);
      }
    }
    rect(0, 0, 1080, 1920, white);
    let logo = $("header img");
    if (logo.complete && logo.naturalWidth) {
      c.save();
      c.drawImage(logo, 68, 65, 322, (322 * logo.naturalHeight) / logo.naturalWidth);
      c.restore();
    } else write("INFINIA 3.0", 68, 103, 45);
    write("IEEE SAHRDAYA", 1012, 101, 30, black, 500, "right", 530, true);
    rect(68, 148, 944, 2, MC.plum);
    write("Flight plan.", 57, 314, 152, black, 400);
    write(passenger.value.trim() || "Fellow explorer", 68, 399, 59, violet, 480, "left", 830);
    cross(964, 352, 10, MC.accent);
    const start = 451,
      step = 10;
    function block(x, y, w, h, col) {
      rect(x * step, start + y * step, w * step, h * step, col);
    }
    for (let i = 0; i < 49; i++) {
      block(
        0,
        i,
        108,
        1,
        [MC.space, MC.alternate, MC.surface, MC.plum, blend(MC.plum, MC.violet, 0.32), MC.violet][
          Math.floor(i * 0.12)
        ],
      );
    }
    for (let n = 0; n < 45; n++) {
      let x = Math.floor(random(n * 61) * 108),
        y = Math.floor(random(n * 48 + 32) * 37);
      block(x, y, 1, 1, n % 3 ? MC.text : MC.accent);
    }
    for (let i = -11; i <= 11; i++) {
      let radius = Math.floor(Math.sqrt(128 - i * i));
      block(70 - radius, 17 + i, radius * 2 + 1, 1, MC.text);
    }
    for (let [x, y] of [
      [14, 11],
      [51, 6],
      [89, 9],
      [60, 23],
    ])
      cross(10 * x, start + 10 * y, 5, MC.violet);
    const mountain = [MC.accent, MC.violet, MC.plum, MC.surface, MC.space];
    for (let j = 0; j < 5; j++) {
      for (let x = 0; x < 108; x++) {
        let height =
          12 +
          j * 6 +
          11 * Math.sin(x / 34) +
          5 * Math.sin(x / 8 + j * 1.5) +
          2 * Math.sin(x / 3 + 1.8 * j) +
          random(x + j * 66) * 2;
        if (j === 4) {
          height =
            x < 24
              ? 37 + 1.8 * Math.sin(x * 0.5)
              : x < 47
                ? 35
                : x < 61
                  ? 35 + (x - 47)
                  : 47 + 3 * Math.cos(x * 0.06);
        }
        const k = Math.max(0, Math.min(48, Math.round(height)));
        block(x, k, 1, 50 - k, mountain[j]);
      }
    }
    facade(c, 703, start + 167, 3, true, 1, true);
    spaceman(c, 350, start + 350, 12);
    for (let i = 0; i < 5; i++) block(75 + i * 2, 39 - i, 3, 1, MC.accent);
    block(84, 34, 1, 2, MC.text);
    rect(0, 941, 1080, 94, MC.plum);
    write("PROGRAMME PREVIEW", 68, 1000, 31, MC.accent, 500, "left", 560, true);
    write(
      `${shortlist.size} ${shortlist.size === 1 ? "PICK" : "PICKS"}`,
      1008,
      1000,
      31,
      MC.text,
      500,
      "right",
      300,
      true,
    );
    let cursor = 1107;
    for (let d = 0; d < 2; d++) {
      const chosen = sessions.filter((item) => item.day === d && shortlist.has(item.id));
      write(`DAY 0${d + 1}`, 68, cursor, 35, violet, 600, "left", 150, true);
      if (!chosen.length) write("No picks yet", 268, cursor, 38, MC.muted);
      chosen.forEach((item, k) => {
        const label = item.when.replace("10 AM – 1 PM", "10–1");
        write(item.title, 268, cursor + 64 * k, 41, black, 520, "left", 550);
        write(label, 1012, cursor + 64 * k, 26, MC.muted, 450, "right", 167, true);
      });
      cursor += Math.max(1, chosen.length) * 64 + 75;
    }
    if (!shortlist.size) {
      write("Your adventure", 68, 1520, 71, MC.accent);
      write("starts with a pick.", 68, 1599, 71, MC.accent);
    }
    for (let x = 0; x < 1080; x += 29) rect(x, 1660, 17, 3, MC.muted);
    rect(0, 1664, 1080, 256, MC.space);
    write("ARCADE STAMPS", 68, 1734, 29, violet, 500, "left", 380, true);
    for (const [i, type, label] of [
      [0, "room", "DARK ROOM"],
      [1, "stars", "STAR CATCH"],
    ]) {
      const earned = badges.has(type),
        x = 445 + 292 * i;
      rect(x, 1689, 274, 66, earned ? violet : MC.surface);
      const col = earned ? white : MC.muted;
      cross(x + 32, 1719, 4, col);
      write(label, x + 65, 1731, 28, col, 500, "left", 196, true);
    }
    write("Souvenir only. Not valid for entry.", 68, 1856, 43, black, 510);
    art.setAttribute(
      "aria-label",
      `INFINIA flight plan. ${shortlist.size} ${shortlist.size === 1 ? "activity" : "activities"}. ${badges.size} arcade stamps. Not valid for entry.`,
    );
  }
  (() => {
    const os = $("#os"),
      ctx = $("#desk").getContext("2d");
    $("#enlarge").onclick = () => {
      apply();
      $("#labpreview").textContent = shortlist.has("1-1")
        ? "Workshops saved to your plan."
        : "Choose a track to preview it. Topics and hosts are still to come.";
      os.showModal();
      os.scrollTop = 0;
    };
    $("#quit").onclick = () => os.close();
    $("#saveLab").onclick = () => {
      toggleSession("1-1");
      $("#labpreview").textContent = shortlist.has("1-1")
        ? "Workshops saved to your plan."
        : "Workshops removed from your plan.";
    };
    os.addEventListener("click", (e) => {
      if (
        (e.target === os && e.clientX < os.getBoundingClientRect().left) ||
        (e.target === os && e.clientX > os.getBoundingClientRect().right)
      )
        os.close();
    });
    const ficons = ["▦", "∞", "≋", "◉", "◇", "∿"];
    function friend(i) {
      ctx.clearRect(0, 0, 74, 58);
      spaceman(ctx, 26, 51, 2);
      ctx.fillStyle = MC.accent;
      if (i >= 0) {
        ctx.fillRect(39, 33, 7, 4);
        ctx.fillRect(43, 29, 3, 5);
        ctx.fillStyle = MC.violet;
        ctx.fillRect(43, 13, 10, 4);
        ctx.fillStyle = MC.highlight;
        ctx.fillRect(43, 16, 21, 15);
        ctx.fillStyle = MC.space;
        ctx.font = `bold 11px ${faceMono}`;
        ctx.textAlign = "center";
        ctx.fillText(ficons[i], 53, 27);
      } else {
        ctx.fillRect(39, 29, 5, 8);
        ctx.fillRect(42, 25, 5, 6);
        ctx.fillStyle = MC.pixel;
        ctx.fillRect(48, 18, 3, 3);
      }
      change($("#desk"));
    }
    friend(-1);
    for (let i = 0; i < 6; i++) {
      let b = document.createElement("button");
      b.innerHTML = `<canvas aria-hidden="true" width="32" height="26"></canvas>Track 0${i + 1}`;
      b.setAttribute("aria-pressed", "false");
      $(".files").append(b);
      let x = b.firstChild.getContext("2d");
      const box = (a, y, w, h, c) => {
        x.fillStyle = c;
        x.fillRect(a, y, w, h);
      };
      box(1, 4, 30, 21, MC.space);
      box(2, 2, 12, 6, MC.space);
      box(3, 3, 10, 4, MC.violet);
      box(2, 5, 28, 19, MC.accent);
      box(3, 7, 26, 2, MC.text);
      box(2, 9, 28, 15, MC.plum);
      box(3, 10, 25, 12, MC.plum);
      x.fillStyle = MC.text;
      x.textAlign = "center";
      x.font = `bold 12px ${faceMono}`;
      x.fillText(ficons[i], 16, 20);
      b.onclick = () => {
        friend(i);
        for (const el of $(".files").children) el.setAttribute("aria-pressed", el === b);
        $("#subject").textContent = `Track 0${i + 1}`;
        $("#brief").textContent =
          "The topic and host are still under wraps. Saving adds the whole workshop block to your plan.";
      };
    }
    function change(el) {
      if (!stopped && !reduced.matches)
        el.animate(
          [
            { opacity: 0.4, transform: "translateY(9px)" },
            { opacity: 1, transform: "translateY(0)" },
          ],
          { duration: 310, easing: "ease-out" },
        );
    }
    function choices(sel, action) {
      const all = host.querySelectorAll(sel + " .switch button");
      all.forEach(
        (el, i) =>
          (el.onclick = () => {
            if (el.getAttribute("aria-pressed") === "true") return;
            for (let t of all) t.setAttribute("aria-pressed", t === el);
            action(i);
          }),
      );
    }
    // Eight original pixel miniatures drawn from the festival palette.
    function vignette(canvas, id) {
      const c = canvas.getContext("2d"),
        { space: S, alternate: N, surface: B, plum: P, accent: A, violet: V, highlight: H, text: T, pixel: F } = MC;
      const r = (x, y, w, h, col) => {
        c.fillStyle = col;
        c.fillRect(x, y, w, h);
      };
      const pix = (x, y, s, col) => r(x, y, s, s, col);
      const disk = (x, y, radius, color) => {
        for (let n = -radius; n <= radius; n++) {
          const v = Math.floor(Math.sqrt(radius * radius - n * n));
          r(x - v, y + n, 2 * v + 1, 1, color);
        }
      };
      function monitor(x, y, w, h) {
        r(x + Math.floor(w * 0.4), y + h, 5, 4, V);
        r(x + Math.floor(w * 0.4) - 4, y + h + 3, 13, 2, H);
        r(x, y, w, h, V);
        r(x + 1, y + 1, w - 2, h - 3, H);
        r(x + 3, y + 3, w - 6, h - 7, N);
      }
      c.clearRect(0, 0, 48, 44);
      switch (id) {
        case "0-0": // passes
          r(12, 4, 3, 7, V);
          r(30, 4, 3, 7, V);
          for (let i = 0; i < 6; i++) {
            pix(12 + i, 10 + i, 3, V);
            pix(30 - i, 10 + i, 3, A);
          }
          r(19, 16, 7, 4, H);
          r(6, 20, 33, 19, V);
          r(8, 19, 29, 19, A);
          r(10, 21, 25, 15, H);
          r(19, 20, 7, 2, P);
          r(12, 23, 9, 11, P);
          disk(16, 26, 2, A);
          r(13, 30, 7, 3, V);
          r(23, 25, 10, 2, P);
          r(23, 29, 7, 1, P);
          r(23, 32, 9, 1, P);
          break;
        case "0-1": // integrated circuit
          for (let j = 8; j <= 36; j += 4) {
            r(j, 2, 2, 39, V);
            r(3, j - 1, 41, 2, V);
          }
          pix(6, 5, 34, P);
          pix(8, 7, 30, V);
          pix(10, 9, 26, A);
          pix(12, 11, 22, N);
          for (let j = 0; j < 3; j++) {
            r(15 + j * 3, 17 + j * 2, 3, 2, H);
            r(21 - j * 3, 21 + j * 2, 3, 2, H);
          }
          r(24, 26, 7, 2, V);
          pix(36, 7, 2, F);
          break;
        case "0-2": // headphones
          disk(23, 22, 18, V);
          disk(23, 22, 15, B);
          r(3, 23, 41, 19, B);
          r(5, 21, 5, 12, A);
          r(36, 21, 5, 12, A);
          for (let n of [8, 30]) {
            r(n, 20, 8, 18, V);
            r(n + 1, 18, 6, 18, H);
            r(n + 1, 22, 2, 11, A);
          }
          r(23, 15, 2, 12, V);
          r(23, 14, 8, 3, V);
          disk(21, 27, 3, A);
          break;
        case "0-3": // controller
          r(7, 11, 34, 20, V);
          r(5, 15, 38, 17, A);
          r(3, 21, 42, 13, H);
          for (let n of [3, 33]) {
            r(n, 30, 12, 6, V);
            r(n + 1, 32, 9, 5, A);
          }
          r(16, 29, 16, 7, B);
          r(14, 30, 20, 7, B);
          disk(12, 22, 5, P);
          disk(12, 22, 3, V);
          disk(31, 23, 3, P);
          disk(38, 19, 3, V);
          pix(37, 18, 2, F);
          r(19, 23, 6, 2, P);
          break;
        case "1-0": // driver assist
          r(6, 22, 36, 12, A);
          r(10, 16, 28, 10, V);
          r(14, 11, 20, 8, H);
          r(12, 17, 24, 5, P);
          r(15, 14, 18, 4, P);
          r(8, 32, 6, 6, P);
          r(34, 32, 6, 6, P);
          r(8, 25, 7, 3, T);
          r(33, 25, 7, 3, T);
          r(18, 27, 12, 4, P);
          for (let i = 0; i < 4; i++) {
            r(20 - i * 2, 8 - i * 2, 8 + i * 4, 1, V);
          }
          break;
        case "1-1": // terminal
          monitor(6, 4, 36, 27);
          for (let k = 0; k < 3; k++) {
            r(14 + k * 3, 11 + k * 2, 3, 2, V);
            r(20 - k * 3, 15 + k * 2, 3, 2, V);
          }
          r(24, 20, 7, 2, H);
          r(4, 38, 40, 2, V);
          r(6, 36, 36, 2, H);
          break;
        case "1-2": // expo bot
          r(22, 6, 3, 9, V);
          disk(23, 6, 3, A);
          pix(22, 4, 2, F);
          r(3, 19, 42, 9, V);
          r(7, 13, 34, 20, H);
          r(11, 15, 26, 15, P);
          for (let n of [15, 29]) {
            r(n, 18, 4, 6, A);
            r(n, 18, 4, 2, T);
          }
          r(21, 26, 6, 2, V);
          r(15, 33, 18, 3, V);
          r(10, 36, 28, 4, H);
          break;
        case "1-3": // microphone
          for (let j = 0; j < 19; j++) r(5 + j, 34 - j, 8, 5, j % 4 ? V : A);
          disk(30, 14, 11, P);
          disk(30, 13, 10, A);
          disk(31, 12, 8, H);
          for (let j = 0; j < 10; j++) {
            pix(20 + j, 12 + j, 3, P);
            pix(22 + j, 10 + j, 1, V);
          }
          for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) pix(28 + 3 * j, 6 + 3 * k, 1, V);
          r(5, 38, 3, 3, V);
          break;
      }
    }
    function mountCard(day, n) {
      const s = sessions[day * 4 + n],
        [time, title, copy] = days[day][n],
        card = document.createElement("article");
      card.className = "session";
      card.id = "session-" + s.id;
      card.innerHTML = `<div class="sessionHead"><canvas width="48" height="44" aria-hidden="true"></canvas><div><small>${time.split(" ·")[0]}</small><h3>${title}</h3></div></div><p>${copy}</p><div class="action"><button class="keep" data-id="${s.id}" aria-pressed="false"><svg viewBox="0 0 14 18" width="14" height="18" aria-hidden="true"><path d="M1 1H13V16L7 12L1 16Z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg><span>Save</span></button><span class="pickLabel">Pip’s pick</span></div>`;
      const btn = card.querySelector(".keep");
      btn.setAttribute("aria-label", "Save " + title);
      btn.onclick = () => toggleSession(s.id);
      vignette(card.querySelector("canvas"), s.id);
      return card;
    }
    function date(i) {
      currentDay = i;
      host.dispatchEvent(new Event("daychange"));
      suggestion = null;
      const parent = $("#agenda");
      parent.replaceChildren(...days[i].map((_, n) => mountCard(i, n)));
      apply();
      drawPip();
      $("#advice").textContent = "Ask Pip to suggest a session.";
      $("#planStatus").textContent = "Day 0" + (i + 1) + ", " + parent.children.length + " sessions.";
      if (!stopped && !reduced.matches)
        Array.from(parent.children).forEach((el, n) =>
          el.animate(
            [
              { clipPath: "inset(0 0 15% 0)", opacity: 0.76 },
              { clipPath: "inset(0)", opacity: 1 },
            ],
            { duration: 255, delay: n * 40, fill: "backwards", easing: "ease-out" },
          ),
        );
    }
    choices("#days", date);
    date(0);
    $("#pick").onclick = () => {
      let available = sessions.filter((s) => s.day === currentDay && !shortlist.has(s.id));
      const voice = $("#advice");
      if (!available.length) {
        voice.textContent = "You’ve saved every session for this day.";
        $("#planStatus").textContent = voice.textContent;
        drawPip("saved");
        return;
      }
      const order = [1, 2, 0, 3];
      const candidates = available.filter((item) => item.id !== suggestion);
      if (candidates.length) available = candidates;
      let chosen;
      for (let i = 0; i < 4 && !chosen; i++) {
        const index = order[pickSequence[currentDay]++ % 4];
        chosen = available.find((s) => s.id === currentDay + "-" + index);
      }
      suggestion = chosen.id;
      for (const el of host.querySelectorAll(".session"))
        el.classList.toggle("recommend", el.id === "session-" + suggestion);
      drawPip("look");
      voice.textContent = "Try “" + chosen.title + "”.";
      $("#planStatus").textContent = voice.textContent;
      const target = $("#session-" + suggestion);
      if ($("#pick").matches(":focus-visible")) target.querySelector(".keep").focus({ preventScroll: true });
      if (target.getBoundingClientRect().bottom > innerHeight || target.getBoundingClientRect().top < 0)
        travelTo(target, true);
    };
    const board = $("#board"),
      room = $("#room"),
      msg = $("#moved");
    let grid = [],
      moves = 0;
    function flip(i) {
      for (let a of [i, i - 3, i + 3, ...(i % 3 !== 2 ? [i + 1] : []), ...(i % 3 ? [i - 1] : [])])
        if (a >= 0 && a < 9) grid[a] = !grid[a];
    }
    function lights() {
      let allLit = grid.every(Boolean);
      [...board.children].forEach((el, i) => {
        el.setAttribute("aria-pressed", String(grid[i]));
        el.textContent = grid[i] ? "✦" : "·";
        el.disabled = allLit;
      });
      msg.textContent = allLit
        ? `Room lit in ${moves} moves!`
        : `${grid.filter(Boolean).length} / 9 lit  ·  ${moves} moves`;
      if (allLit) {
        stamp("room");
        $("#resetboard").textContent = "Play again";
        $("#resetboard").focus();
        change(msg);
      }
    }
    for (let i = 0; i < 9; i++) {
      let b = document.createElement("button");
      b.setAttribute("aria-label", `Light ${1 + i}`);
      b.onclick = () => {
        moves++;
        flip(i);
        lights();
      };
      board.append(b);
    }
    function loadPuzzle() {
      moves = 0;
      grid = Array(9).fill(true);
      [1, 4, 6].forEach(flip);
      $("#resetboard").textContent = "Reset puzzle";
      lights();
    }
    $("#resetboard").onclick = loadPuzzle;
    $("#labnight").onclick = () => {
      loadPuzzle();
      room.showModal();
    };
    $("#leaveboard").onclick = () => room.close();
    let mode = 0,
      lit = 0;
    const live = $("#show"),
      show = live.getContext("2d"),
      bill = $("#headline"),
      stageColors = [
        [MC.violet, MC.plum, MC.highlight],
        [MC.highlight, blend(MC.violet, MC.surface, 0.48), MC.accent],
        [MC.accent, MC.surface, MC.violet],
      ];
    function stage(t) {
      let c = show,
        [v, d, w] = stageColors[lit],
        pulse = t * 0.00125;
      let rect = (x, y, b, h, col) => {
        c.fillStyle = col;
        c.fillRect(Math.floor(x), Math.floor(y), b, h);
      };
      c.clearRect(0, 0, 360, 124);
      for (let i = 0; i < 96; i++)
        rect(random(i) * 360, 3 + random(i + 331) * 94, 1, 1, random(i) > 0.87 ? w : v + "88");
      for (let k = -1; k < 2; k += 2) {
        for (let j = 0; j < 2; j++) {
          let x = 180 + k * (65 + j * 22),
            u = x - k * 43 + Math.sin(pulse + j * 1.7 + k) * 41;
          for (let y = 0; y < 98; y += 2) {
            let mid = x + (u - x) * (1 - y / 98),
              sz = 2 + Math.floor((98 - y) * 0.23);
            c.globalAlpha = (0.19 * y) / 98;
            rect(mid - sz, y, sz * 2, 2, j ? v : w);
          }
          c.globalAlpha = 1;
          rect(x - 2, 92, 5, 4, w);
        }
        for (let j = 0; j < 16; j++) {
          let x = 180 + k * (113 + j * 5),
            h = Math.floor(2 + random(j + 30) * 6 + 3 * Math.sin(j * 0.93 + pulse * 2));
          for (let l = 0; l < h; l++) rect(x, 91 - l * 3, 3, 2, l === h - 1 ? v : d);
        }
      }
      for (let i = 0; i < 360; i += 5) {
        rect(i, 96, 5, 7, d);
        rect(i, 103, 5, 3, v);
      }
      for (let k of [-1, 1]) {
        for (let j = 0; j < 2; j++) {
          let x = 180 + k * 55 - 8,
            y = 59 + j * 18;
          rect(x, y, 17, 18, MC.space);
          rect(x + 1, y + 1, 15, 16, d);
          rect(x + 2, y + 2, 13, 14, MC.surface);
          let r = 5 + Math.round(Math.sin(pulse * 4 + j) * 0.55);
          for (let l = -r; l <= r; l++) {
            let z = Math.floor(Math.sqrt(r * r - l * l));
            rect(x + 8 - z, y + 8 + l, z * 2 + 1, 1, v);
          }
          rect(x + 6, y + 6, 5, 5, MC.space);
        }
      }
      let x = 180;
      rect(x - 40, 27, 80, 43, d);
      rect(x - 39, 28, 78, 41, v);
      rect(x - 37, 30, 74, 37, MC.alternate);
      if (!mode) {
        for (let i = 0; i < 23; i++) {
          let h = Math.round(3 + Math.abs(Math.sin(i / 3 + pulse)) * Math.abs(12 * Math.sin(pulse * 1.5 + i)));
          rect(146 + 3 * i, 49 - h, 2, h * 2, i % 3 ? v : w);
        }
      } else {
        for (let i = 0; i < 5; i++) {
          let z = Math.floor(9 + 28 * random(i + 6));
          rect(151, 35 + i * 6, z, 2, i % 2 ? v : w);
        }
        for (let i = 0; i < 6; i++) rect(199 + Math.sin(i * 1.5 + pulse) * 8, 35 + i * 4, 3, 3, v);
      }
      let jump = Math.max(0, Math.sin(pulse * 2)) * 3;
      spaceman(c, 175, 94 - Math.round(jump), 2, 1);
      if (mode) {
        rect(186, 82, 15, 14, d);
        rect(184, 80, 19, 3, w);
        rect(186, 75, 1, 5, v);
      } else {
        rect(187, 74, 1, 22, v);
        rect(184, 72, 6, 2, w);
        rect(184, 94, 7, 2, w);
      }
      for (let i = 0; i < 38; i++) {
        let x = i * 10 - 8,
          y = 100 + Math.round(Math.sin(pulse * 2 + i) * 2 + 7 * random(i));
        rect(x - 4, y + 4, 10, 25, MC.space);
        rect(x - 2, y, 6, 5, MC.space);
        if (i % 3 === 1) rect(x - 4, y - 5, 2, 10, MC.surface);
      }
      rect(0, 111, 360, 13, MC.space);
    }
    let view = false,
      straf = 0,
      latest = 0;
    function beat(now = 0) {
      unschedule(straf);
      if (!view || document.hidden) return;
      if (now - latest > 70 || !now) {
        stage(now);
        latest = now;
      }
      if (!stopped && !reduced.matches) straf = schedule(beat);
    }
    track(
      new IntersectionObserver(([e]) => {
        view = e.isIntersecting;
        beat();
      }),
    ).observe(live);
    $("#lights").onclick = () => {
      lit = (lit + 1) % 3;
      stage(0);
    };
    choices("#live", (i) => {
      mode = i;
      bill.textContent = i ? "How do cars see?" : "Check one, two.";
      $("#announce").textContent = i
        ? "Proposed talks: computer vision, intelligent systems and driver assistance. Speaker names to follow."
        : "Student jams and a closing cultural show are planned. No artist names announced yet.";
      change(bill);
      stage(0);
    });
    $("#announce").textContent =
      "Student jams and a closing cultural show are planned. No artist names announced yet.";
    const field = $("#game"),
      cab = $(".cab"),
      play = $("#startgame"),
      prompt = $("#hint"),
      lane = $(".lanes"),
      game = field.getContext("2d"),
      win = $("#nova");
    let score = 0,
      feet = 2,
      target = 1,
      drop = 0,
      f = 0,
      phase = "ready",
      lastG = 0,
      direction = 1;
    if (badges.has("stars")) win.hidden = false;
    function drawGame() {
      let c = game;
      let r = (x, y, w, h, v) => {
        c.fillStyle = v;
        c.fillRect(x, y, w, h);
      };
      r(0, 0, 240, 150, MC.space);
      for (let i = 0; i < 5; i++) {
        r(i * 48, 0, 47, 150, i % 2 ? MC.alternate : MC.surface);
        r(i * 48, 133, 47, 17, i === feet ? MC.violet : MC.plum);
        r(i * 48, 133, 47, 2, i === feet ? MC.accent : MC.violet);
      }
      for (let i = 1; i < 58; i++) {
        let z = random(i * 4);
        r(
          Math.floor(random(i) * 240),
          Math.floor(random(i * 3) * 126),
          z > 0.88 ? 2 : 1,
          z > 0.88 ? 2 : 1,
          MC.violet + "88",
        );
      }
      const star = (x, y, col) => {
        for (let j = -5; j <= 5; j++) {
          let k = !j ? 5 : Math.abs(j) < 2 ? 2 : Math.abs(j) < 3 ? 1 : 0;
          r(x - k, y + j, k * 2 + 1, 1, col);
        }
        r(x - 1, y - 1, 3, 3, MC.text);
      };
      if (phase === "won") {
        for (let i = 0; i < 6; i++) star(20 + i * 40, (35 - 12 * Math.sin((Math.PI * i) / 5)) | 0, MC.accent);
      } else star(24 + 48 * target, 15 + Math.floor(105 * drop), MC.accent);
      spaceman(c, 24 + feet * 48, 133, 2, direction);
      for (let k = 0; k < 5; k++) r(22 + k * 48, 141, 5, 2, k === feet ? MC.accent : MC.muted);
    }
    function tick(t) {
      if (phase !== "running" || stopped || reduced.matches) return;
      if (lastG) drop += Math.min(t - lastG, 70) / (2300 - 120 * score);
      lastG = t;
      if (drop > 0.78 && feet === target) hit();
      else if (drop >= 1) next(false);
      drawGame();
      if (phase === "running") f = schedule(tick);
    }
    function next(caught) {
      const prev = target;
      do {
        target = Math.floor(Math.random() * 5);
      } while (target === prev || target === feet);
      drop = 0;
      lastG = 0;
      prompt.textContent = (caught ? "Nice catch! " : "") + "Star in lane " + (target + 1) + " of 5.";
    }
    function hit() {
      score++;
      $("#score").textContent = score + " / 6";
      if (score === 6) {
        phase = "won";
        stamp("stars");
        win.hidden = false;
        win.click();
        prompt.innerHTML = 'Aurora sky unlocked. <a href="#post">Make your postcard</a>';
        play.textContent = "Play again";
        unschedule(f);
      } else next(true);
      drawGame();
    }
    function move(i) {
      if (phase !== "running") return;
      direction = i < feet ? -1 : 1;
      feet = Math.max(0, Math.min(4, i));
      if (feet === target && (reduced.matches || stopped || drop > 0.78)) hit();
      drawGame();
    }
    function stopPlay() {
      if (phase === "running") {
        phase = "paused";
        play.textContent = "Resume";
        prompt.textContent = "Game paused.";
        unschedule(f);
      }
    }
    play.onclick = () => {
      if (phase === "running") return stopPlay();
      if (phase !== "paused") {
        score = 0;
        feet = 2;
        $("#score").textContent = "0 / 6";
        next(false);
      }
      phase = "running";
      lastG = 0;
      play.textContent = "Pause";
      prompt.textContent = "Star in lane " + (target + 1) + " of 5.";
      drawGame();
      if (!stopped && !reduced.matches) f = schedule(tick);
    };
    $("#minus").onclick = () => move(feet - 1);
    $("#plus").onclick = () => move(feet + 1);
    for (let i = 0; i < 5; i++) {
      let b = document.createElement("button");
      b.setAttribute("aria-label", "Lane " + (i + 1));
      b.onclick = () => move(i);
      lane.append(b);
    }
    cab.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        move(feet + (e.key === "ArrowLeft" ? -1 : 1));
      }
      if (e.key === "Escape") stopPlay();
    });
    track(
      new IntersectionObserver(([e]) => {
        if (!e.isIntersecting) stopPlay();
      }),
    ).observe(cab);
    function still() {
      stopPlay();
      beat();
    }
    listen(document, "visibilitychange", still);
    listen(reduced, "change", still);
    $("#motion").addEventListener("click", still);
    drawGame();
  })();

  // Interactive skies and collectibles
  /* A static sky beneath a small, event-driven layer of movable pixels. */
  (() => {
    const hero = $("#start"),
      skyArt = $("#cosmos"),
      dust = $("#dust"),
      ctx = skyArt.getContext("2d"),
      dc = dust.getContext("2d");
    const fine = matchMedia("(hover:hover) and (pointer:fine)");
    let parts = [],
      hx = -900,
      hy = -900,
      tickId = 0,
      shown = true;
    const quiet = () => stopped || reduced.matches;
    function drawSky() {
      let w = (skyArt.width = dust.width = hero.clientWidth),
        h = (skyArt.height = dust.height = hero.clientHeight);
      parts = [];
      const small = w < 760;
      for (let i = 1; i < (small ? 84 : 275); i++) {
        let x = Math.floor(random(i * 9.1) * w),
          y = Math.floor(random(i * 22.31) * h * 0.88);
        let central = Math.abs(x - w / 2) < w * (small ? 0.47 : 0.35) && y > h * 0.26 && y < h * 0.66;
        let r = i % 19 === 0 ? 3 : i % 5 === 0 ? 2 : 1;
        ctx.fillStyle = alpha(i % 7 ? MC.accent : MC.text, central ? 0.1 : 0.16 + random(i + 93) * 0.56);
        ctx.fillRect(x, y, central ? 1 : r, central ? 1 : r);
      }
      // Render the planet as a pixel sphere, then draw the near arc of the rings over it.
      function planet(cx, cy, size, angle) {
        let step = Math.max(2, Math.round(size / 22)),
          radius = Math.round(size / step);
        let pal = [
          MC.alternate,
          MC.surface,
          MC.plum,
          blend(MC.plum, MC.violet, 0.36),
          blend(MC.plum, MC.violet, 0.68),
          MC.violet,
          MC.accent,
          MC.highlight,
        ];
        for (let j = -radius * 2; j <= radius * 2; j++)
          for (let i = -radius * 2; i <= radius * 2; i++) {
            let x = i / radius,
              y = j / radius,
              xx = x * Math.cos(angle) - y * Math.sin(angle),
              yy = y * Math.cos(angle) + x * Math.sin(angle);
            let R = Math.hypot(x, y),
              ring = Math.hypot(xx, yy * 4.9),
              noise = random(i * 383 + j * 11),
              level = -1;
            if (R <= 1) {
              let z = Math.sqrt(1 - R * R),
                light = -x * 0.63 - y * 0.56 + z * 0.31;
              let band = yy + 0.16 * z + 0.03 * Math.sin(8 * xx + yy * 4);
              let density = 0.38 * Math.cos(band * 14) + 0.21 * Math.sin(band * 48) + 0.15 * Math.cos(band * 24);
              level = Math.floor(2.85 + 3 * light + density + (noise - 0.5) * 1.2);
              if (R > 0.94) level = light > 0.24 ? 7 : Math.max(2, level);
              if (yy > 0.04 && yy < 0.18 && xx > -0.6) level -= 1;
            }
            if ((R > 1 || yy > 0) && ring > 1.19 && ring < 1.92) {
              if (ring < 1.55) level = noise > 0.26 ? 5 : 4;
              if (ring > 1.6 && ring < 1.73) level = 6;
              if (ring > 1.8 && noise > 0.6) level = 3;
            }
            if (level >= 0) {
              let color = pal[Math.min(7, level)],
                X = Math.round(cx) + i * step,
                Y = Math.round(cy) + j * step;
              if (R > 1.12 && noise > 0.73 && !small) parts.push({ x: X, y: Y, color, size: step, dx: 0, dy: 0 });
              else {
                ctx.fillStyle = color;
                ctx.fillRect(X, Y, step, step);
              }
            }
          }
      }
      if (h > 590)
        planet(
          small ? w * 0.76 : w * 0.862,
          small ? h * 0.215 : h * 0.237,
          small ? Math.min(0.076 * w, h * 0.043) : Math.min(w * 0.042, h * 0.064),
          0.36,
        );
      // Broken dithered arcs above the ridges, strongest near the edges.
      for (let side = 0; side < 2; side++)
        for (let i = 0; i < (small ? 180 : 1050); i++) {
          let n = i + side * 1649,
            x = random(n * 11 + 1),
            phase = random(n * 11 + 2);
          let X = Math.round((w * (side ? 1 - x * 0.39 : x * 0.39)) / 4) * 4;
          let Y =
            Math.round(
              ((0.59 +
                0.23 * x +
                0.045 * Math.sin(x * 8 + side * 5) +
                (phase - 0.5) * (0.06 + 0.22 * random(n * 11 + 3))) *
                h) /
                4,
            ) * 4;
          if (Math.abs(X - w / 2) < w * 0.2 && Y < h * 0.73) continue;
          let size = n % 4 ? 2 : 4,
            color = alpha(n % 193 ? MC.violet : MC.pixel, (0.15 + 0.65 * random(n * 11 + 4)) * (1 - x * 0.86));
          if (!small && n % 3 === 1) parts.push({ x: X, y: Y, color, size, dx: 0, dy: 0 });
          else {
            ctx.fillStyle = color;
            ctx.fillRect(X, Y, size, size);
          }
        }
      for (const [a, b, u] of small
        ? [
            [0.16, 0.265, 2],
            [0.38, 0.2, 1],
            [0.7, 0.655, 1],
          ]
        : [
            [0.125, 0.39, 2],
            [0.245, 0.21, 1],
            [0.727, 0.157, 1],
            [0.916, 0.476, 2],
            [0.35, 0.68, 1],
            [0.062, 0.19, 1],
          ]) {
        for (let i = -3; i <= 3; i++)
          for (let j = -3; j <= 3; j++) {
            if (i * j && Math.abs(i) + Math.abs(j) > 2) continue;
            parts.push({
              x: Math.round(w * a) + i * u,
              y: Math.round(h * b) + j * u,
              color: i || j ? MC.accent : MC.pixel,
              size: u,
              dx: 0,
              dy: 0,
            });
          }
      }
      draw();
    }
    function draw() {
      unschedule(tickId);
      tickId = 0;
      dc.clearRect(0, 0, dust.width, dust.height);
      let moving = false;
      for (let p of parts) {
        let x = p.x - hx,
          y = p.y - hy,
          d = Math.hypot(x, y),
          strength = Math.max(0, 1 - d / 99) ** 2;
        let tx = (31 * strength * x) / (d || 1),
          ty = (31 * strength * y) / (d || 1);
        p.dx += (tx - p.dx) * 0.155;
        p.dy += (ty - p.dy) * 0.155;
        if (quiet() || !fine.matches) {
          p.dx = p.dy = 0;
        } else if (Math.abs(tx - p.dx) + Math.abs(ty - p.dy) > 0.1) moving = true;
        dc.fillStyle = strength > 0.48 ? MC.highlight : p.color;
        dc.fillRect(Math.round(p.x + p.dx), Math.round(p.y + p.dy), p.size, p.size);
      }
      if (shown && moving && !document.hidden) tickId = schedule(draw);
    }
    function clear() {
      hx = hy = -900;
      draw();
    }
    hero.addEventListener("pointermove", (e) => {
      if (quiet() || !fine.matches || e.pointerType !== "mouse") return;
      hx = e.clientX;
      hy = e.clientY - hero.getBoundingClientRect().top;
      if (!tickId) tickId = schedule(draw);
    });
    hero.addEventListener("pointerleave", clear);
    track(
      new IntersectionObserver(([v]) => {
        shown = v.isIntersecting;
        clear();
      }),
    ).observe(hero);
    listen(window, "resize", drawSky);
    drawSky();
    for (const button of host.querySelectorAll(".go,#routeBtn,#download")) {
      button.addEventListener("pointermove", (e) => {
        if (quiet() || !fine.matches || e.pointerType !== "mouse") return;
        const r = button.getBoundingClientRect();
        button.style.translate =
          (e.clientX - r.x - r.width / 2) * 0.055 + "px " + (e.clientY - r.y - r.height / 2) * 0.14 + "px";
      });
      button.addEventListener("pointerleave", () => (button.style.translate = ""));
    }
    // Each hidden star is a regular keyboard and touch control.
    let finds = new Set();
    try {
      finds = new Set(JSON.parse(localStorage.getItem("infinia-sky-3") || "[]").filter((n) => [0, 1, 2].includes(n)));
    } catch {}
    const tips = ["near the astronaut", "above the campus", "in the closing sky"];
    const status = document.createElement("span");
    status.className = "starMessage";
    status.setAttribute("role", "status");
    hero.after(status);
    const bonus = document.createElement("button");
    bonus.textContent = "Orbit";
    bonus.id = "orbit";
    bonus.setAttribute("aria-pressed", "false");
    bonus.hidden = finds.size !== 3;
    $(".buttons").append(bonus);
    bonus.onclick = () => {
      sky = 4;
      for (let t of $(".buttons").children) t.setAttribute("aria-pressed", t === bonus);
      printCard();
    };
    ["#start", "#arrival", "#end"].forEach((selector, i) => {
      const button = document.createElement("button");
      button.className = "secret";
      button.innerHTML = '<span aria-hidden="true"></span>';
      const update = () => {
        button.setAttribute(
          "aria-label",
          (finds.has(i) ? "Star collected " : "Collect hidden star ") + tips[i] + ". " + finds.size + " of 3 found.",
        );
        button.setAttribute("aria-pressed", finds.has(i));
        button.title = button.getAttribute("aria-label");
      };
      $(selector).append(button);
      update();
      let notice;
      button.onclick = () => {
        finds.add(i);
        try {
          localStorage.setItem("infinia-sky-3", JSON.stringify([...finds]));
        } catch {}
        if (!i && !quiet()) {
          face = 1;
          flight = performance.now();
        }
        if (i === 2 && !quiet()) {
          const endSky = $("#night"),
            c = endSky.getContext("2d"),
            u = endSky.width > 700 ? 3 : 2;
          const x = Math.round(endSky.width * 0.72),
            step = Math.max(4, Math.round(endSky.width / 140));
          const top = Math.floor(endSky.height * 0.66),
            y = top + Math.round((0.72 * (endSky.height - top)) / step) * step;
          c.fillStyle = MC.text;
          c.fillRect(x - 10 * u, y - 12 * u, 2 * u, 4 * u);
          c.fillRect(x - 9 * u, y - 9 * u, 4 * u, 2 * u);
          c.fillStyle = MC.accent;
          c.fillRect(x - 10 * u, y - 10 * u, 2 * u, u);
          c.fillStyle = MC.pixel;
          c.fillRect(x - 10 * u, y - 15 * u, 2 * u, 2 * u);
          after(scenes, 1750);
        }
        if (finds.size === 3) bonus.hidden = false;
        const words = finds.size === 3 ? "Orbit postcard unlocked" : finds.size + " / 3 stars";
        status.textContent = words;
        button.dataset.note = words;
        clearTimeout(notice);
        notice = after(() => delete button.dataset.note, 2400);
        host.querySelectorAll(".secret").forEach((b, j) => {
          b.setAttribute("aria-pressed", finds.has(j));
          b.title =
            (finds.has(j) ? "Star collected " : "Collect hidden star ") +
            tips[j] +
            ". " +
            finds.size +
            " of 3 found.";
          b.setAttribute("aria-label", b.title);
        });
      };
    });
    function resetMotion() {
      clear();
      host.querySelectorAll(".go,#routeBtn,#download").forEach((b) => (b.style.translate = ""));
      if (quiet()) {
        cancel();
        host
          .getAnimations({ subtree: true })
          .filter((a) => a.playState === "running" && Number.isFinite(a.effect?.getTiming().iterations))
          .forEach((a) => a.finish());
      }
      $("#replay").disabled = stopped;
    }
    listen(reduced, "change", resetMotion);
    $("#motion").addEventListener("click", resetMotion);
  })();

  /* Low-resolution pixel scenes. Only repaint visible skies as the visitor scrolls. */
  (() => {
    const scenes = [...host.querySelectorAll(".crossing")];
    const { space: N, alternate: B, surface: S, plum: P, violet: V, accent: L, highlight: H, pixel: R, text: W } = MC;
    const skies = new Map(),
      visible = new Set();
    const tint = (a, b, x) => blend(a, b, Math.max(0, Math.min(x, 1)));
    function make(el) {
      const k = el.dataset.scene,
        wide = el.clientWidth,
        high = el.clientHeight;
      const size = Math.max(2, Math.min(4, Math.round(high / 43)));
      const w = (el.width = Math.round(wide / size)),
        h = (el.height = Math.round(high / size));
      const plane = document.createElement("canvas");
      plane.width = w;
      plane.height = h;
      const c = plane.getContext("2d"),
        ctx = el.getContext("2d");
      let seed = 200 + k.charCodeAt(1);
      function rand() {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      }
      const dot = (x, y, col, a = 1, b = 1) => {
        c.fillStyle = col;
        c.fillRect(Math.round(x), Math.round(y), a, b);
      };
      const dusk = k === "dusk",
        minimal = dusk || k === "sky";
      const [from, to] = el.dataset.colors.split(" ").map((name) => MC[name]);
      const flip = k === "sky",
        sign = flip ? -1 : 1;
      const wave = (t) => 0.51 - 0.15 * Math.sin(t * 6 + 1) + 0.06 * Math.sin(12 * t);
      const lift = Array.from({ length: 17 }, (_, i) => tint(from, to, i / 16));
      for (let x = 0; x < w; x++) {
        let y0 = (wave(x / w) - 0.5) * h * 0.74;
        for (let y = 0; y < h; y++) {
          let t = y / h,
            fade = Math.sin(t * Math.PI),
            z = t - (y0 * fade) / h;
          let amount = Math.min(16, Math.max(0, Math.round(16 * (z + (rand() - 0.5) * 0.28 * fade))));
          dot(x, y, lift[amount]);
        }
      }
      if (!minimal) {
        // Stepped banks of stardust across the outer edges, dissolving into open sky.
        for (let edge = 0; edge < 2; edge++) {
          const left = edge === 0,
            reach = Math.floor(w * (edge === +flip ? 0.29 : 0.21));
          const center = h * (edge === +flip ? 0.62 : 0.41);
          let drift = 0;
          for (let j = 0; j < reach; j++) {
            const x = left ? j : w - 1 - j,
              t = j / reach,
              band = (1 - t) ** 1.4;
            drift = drift * 0.84 + rand() * 1.5 - 0.75;
            const mid = center - h * 0.105 * Math.sin(4 * t + edge * 2) + drift;
            for (let y = 1; y < h - 1; y++) {
              const d = Math.abs(y - mid) / (h * 0.34);
              const strength = (1 - d) * Math.sqrt(band);
              if (strength <= 0) continue;
              const p = strength + (0.5 - rand()) * 0.32;
              if (p > 0.28) dot(x, y, p > 0.9 ? tint(P, V, 0.19) : p > 0.7 ? P : p > 0.5 ? S : tint(B, S, 0.5));
              else if (rand() < strength * 0.3) dot(x, y, P);
            }
          }
        }
      }
      function glint(x, y, col, r) {
        dot(x - r, y, col, 2 * r + 1, 1);
        dot(x, y - r, col, 1, 2 * r + 1);
        if (r > 2) dot(x - 1, y - 1, col, 3, 3);
        dot(x, y, H);
      }
      for (let i = 0; i < w * (minimal ? 0.12 : 0.42); i++) {
        let x = rand() * w,
          y = rand() * h,
          a = Math.sin((y / h) * Math.PI) ** 2;
        dot(x, y, tint(y < h / 2 ? from : to, L, a * (0.12 + rand() * 0.53)));
      }
      if (!minimal) {
        for (const [x, y, r, col] of [
          [0.13, 0.35, 2, L],
          [0.35, 0.77, 1, V],
          [0.48, 0.24, 1, P],
          [0.81, 0.68, 2, V],
          [0.89, 0.32, 1, L],
          [0.22, 0.64, 1, H],
        ]) {
          glint(w * (flip ? 1 - x : x), h * y, col, r);
        }
      }
      const point = (t) => [
        Math.round(w * (flip ? 1 - t : t)),
        Math.round(h * (0.5 + 0.21 * Math.sin(t * 7.8 - 0.82))),
      ];
      let previous = -1;
      function draw(progress) {
        if (minimal) {
          if (previous < 0) ctx.drawImage(plane, 0, 0);
          previous = 0;
          return;
        }
        const pos = 0.545 + progress * 0.16;
        const [x, y] = point(pos);
        if (previous === x) return;
        previous = x;
        ctx.drawImage(plane, 0, 0);
        for (let j = 0; j < w * pos - 14; j++) {
          let t = j / w;
          if (t < 0.22 || j % 6 > 1) continue;
          const [a, b] = point(t);
          ctx.fillStyle = tint(P, V, (t - 0.22) * 2);
          ctx.fillRect(a, b, 1, 1);
        }
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(sign, 1);
        const r = (a, b, c, d, e) => {
          ctx.fillStyle = e;
          ctx.fillRect(a, b, c, d);
        };
        const spark = (a, b, col) => {
          r(a - 2, b, 5, 1, col);
          r(a, b - 2, 1, 5, col);
          r(a, b, 1, 1, W);
        };
        r(-11, -6, 22, 14, P);
        r(-10, -7, 20, 14, V);
        r(-10, -6, 20, 12, L);
        for (let j = 0; j < 10; j++) {
          const dy = Math.floor(j * 0.7);
          r(-10 + j, 5 - dy, 1, 1, V);
          r(9 - j, 5 - dy, 1, 1, V);
          r(-10 + j, -7, 1, 1 + dy, H);
          r(9 - j, -7, 1, 1 + dy, H);
          r(-10 + j, -6 + dy, 1, 1, P);
          r(9 - j, -6 + dy, 1, 1, P);
        }
        r(-2, -1, 4, 3, P);
        r(-1, -2, 2, 5, P);
        r(-1, -1, 2, 3, R);
        r(-17, -4, 5, 1, V);
        r(-22, 0, 8, 1, L);
        r(-18, 4, 5, 1, P);
        spark(14, -7, V);
        ctx.restore();
      }
      skies.set(el, draw);
      draw(0.5);
    }
    let frameId = 0;
    function render() {
      frameId = 0;
      for (const el of visible) {
        const bounds = el.getBoundingClientRect();
        const t = Math.max(0, Math.min(1, (innerHeight - bounds.top) / (innerHeight + bounds.height)));
        skies.get(el)?.(stopped || reduced.matches ? 0.5 : t * t * (3 - 2 * t));
      }
    }
    function nextFrame() {
      if (!frameId && visible.size) frameId = schedule(render);
    }
    const observer = track(
      new IntersectionObserver((entries) => {
        for (const e of entries) e.isIntersecting ? visible.add(e.target) : visible.delete(e.target);
        nextFrame();
      }),
    );
    const resizeSky = track(
      new ResizeObserver((entries) => {
        for (const e of entries) make(e.target);
        nextFrame();
      }),
    );
    scenes.forEach((el) => {
      resizeSky.observe(el);
      observer.observe(el);
    });
    listen(window, "scroll", nextFrame, { passive: true });
    listen(reduced, "change", nextFrame);
    $("#motion").addEventListener("click", nextFrame);
  })();

  effects({
    host,
    signal,
    schedule,
    listen,
    reduced,
    paused: () => stopped,
    getDay: () => currentDay,
    MC,
    panorama,
    art,
    route,
    $,
  });
  signal.addEventListener("abort", cancel, { once: true });
  host.classList.add("enhanced");
}
