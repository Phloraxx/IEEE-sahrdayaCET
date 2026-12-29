// The sky is painted once. The live layer adds the aurora, Pip and the sparks.
function nightSky() {
  const sky = document.createElement("canvas");
  sky.width = 240;
  sky.height = 150;
  const c = sky.getContext("2d");
  const grad = c.createLinearGradient(0, 0, 0, 134);
  grad.addColorStop(0, "#0c0a21");
  grad.addColorStop(0.42, "#332065");
  grad.addColorStop(0.78, "#ab64b2");
  grad.addColorStop(1, "#ffd1ac");
  c.fillStyle = grad;
  c.fillRect(0, 0, 240, 150);
  let seed = 43;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 150; n++) {
    c.fillStyle = ["#e5daff", "#9679de", "#bd9efb", "#6f56a5"][n % 4];
    c.fillRect(Math.floor(rnd() * 240), Math.floor(rnd() * 96), 1, 1);
  }
  // A stepped crescent with a lilac halo.
  const halo = c.createRadialGradient(200, 32, 4, 200, 32, 27);
  halo.addColorStop(0, "#ffcefd73");
  halo.addColorStop(1, "#cd80ff00");
  c.fillStyle = halo;
  c.fillRect(170, 2, 60, 60);
  for (let y = -11; y <= 11; y++)
    for (let x = -11; x <= 11; x++) {
      const d = x * x + y * y;
      if (d < 118 && (x - 5) ** 2 + (y + 4) ** 2 > 93) {
        c.fillStyle = d > 93 ? "#c9a9fc" : "#fff0fa";
        c.fillRect(200 + x, 32 + y, 1, 1);
      }
    }
  for (let i = 0; i < 28; i++) {
    c.fillStyle = i % 3 ? "#f9aaff44" : "#ffddd952";
    c.fillRect(
      Math.floor(rnd() * 240),
      Math.floor(58 + rnd() * 55),
      Math.floor(4 + rnd() * 23),
      1,
    );
  }
  return sky;
}
function mountains() {
  const layer = document.createElement("canvas");
  layer.width = 240;
  layer.height = 150;
  const c = layer.getContext("2d");
  ["#8456ab", "#553478", "#2f2058", "#171431"].forEach((color, n) => {
    for (let x = 0; x < 240; x += 2) {
      const a = x + 19 * n;
      const y = Math.round(
        80 +
          12 * n +
          22 * Math.sin((x * Math.PI) / 240) +
          8 * Math.sin(a * 0.09) +
          3 * Math.sin(a * 0.31) +
          2 * Math.cos(a * 0.49),
      );
      c.fillStyle = color;
      c.fillRect(x, y, 2, 150 - y);
      if (n === 0) {
        c.fillStyle = "#d2a0e6";
        c.fillRect(x, y, 2, 2 + Math.round(2 + 2 * Math.cos(a * 0.29)));
      }
      if (n === 3 && x % 6 === 0) {
        const h = Math.floor(4 + 4 * (1 + Math.sin(x * 1.97)));
        for (let k = 0; k < h; k++) {
          const w = Math.floor(k / 4);
          c.fillRect(x - w, y - h + k, 2 * w + 1, 3);
        }
      }
    }
  });
  return layer;
}
const gold = "#ffd37c",
  center = (i) => 24 + 48 * i;
export function starCatch({
  $,
  quiet,
  spaceman,
  stamp,
  unlocked,
  schedule,
  unschedule,
  track,
  listen,
  reduced,
  beat,
}) {
  const cab = $(".cab"),
    field = $("#game"),
    c = field.getContext("2d"),
    play = $("#startgame"),
    reader = $("#hint"),
    lanes = $(".lanes"),
    prize = $("#prize");
  const sky = nightSky(),
    land = mountains();
  const gems = Array.from({ length: 6 }, () => {
    const g = document.createElement("i");
    $("#gems").append(g);
    return g;
  });
  let phase = "ready",
    feet = 2,
    target = 1,
    score = 0,
    drop = 0,
    direction = 1;
  let frame = 0,
    last = 0,
    time = 0,
    visible = false,
    burst = -1000,
    caughtAt = 0,
    launch = -1000,
    from = center(feet),
    x = from;
  if (unlocked) $("#nova").hidden = false;
  const pixel = (x, y, w, h, col) => {
    c.fillStyle = col;
    c.fillRect(Math.round(x), Math.round(y), w, h);
  };
  function star(x, y, big) {
    const r = big ? 8 : 2;
    for (let j = -r; j <= r; j++) {
      const w = Math.floor(r / (1 + Math.abs(j) ** 1.45));
      pixel(x - w, y + j, w * 2 + 1, 1, big ? gold : "#fedaff");
      if (big && Math.abs(j) < 5) {
        const k = Math.round(w * 0.45);
        pixel(x - k, y + j, k * 2 + 1, 1, "#fffbe4");
      }
    }
  }
  function draw() {
    const t = quiet() ? 0 : time;
    c.drawImage(sky, 0, 0);
    // Each collected star brings more of the postcard sky into view.
    c.save();
    c.globalCompositeOperation = "screen";
    for (let i = 0; i < 240; i += 3) {
      const y = Math.floor(
        53 +
          12 * Math.cos(i * 0.042 + t * 0.001) +
          7 * Math.sin(i * 0.093 + t * 0.0008),
      );
      const h = Math.round(14 + 8 * Math.sin(i * 0.13) + score * 4);
      c.globalAlpha =
        (0.03 + score * 0.014) * (0.75 + 0.24 * Math.sin(i * 0.41 + t * 0.003));
      for (let n = 0; n < 4; n++)
        pixel(
          i,
          y - h + n * h * 0.25,
          3,
          h - n * h * 0.21,
          n < 2 ? "#79b1ff" : "#68ffd9",
        );
    }
    c.restore();
    c.drawImage(land, 0, 0);
    for (let i = 0; i < 9; i++) {
      const a = Math.sin(t * 0.003 + i * 91);
      if (a > 0) {
        c.globalAlpha = a;
        star((i * 67 + 9) % 237, (i * 31 + 14) % 74, false);
      }
    }
    c.globalAlpha = 1;
    pixel(0, 135, 240, 15, "#0d0a1e");
    for (let i = 0; i < 5; i++) {
      const active = i === feet;
      const lit = phase === "running" && i === target;
      const l = i * 48;
      if (lit) {
        for (let n = 0; n < 10; n++) {
          c.globalAlpha = 0.012 * n;
          pixel(l + 1, 54 + n * 8, 46, 8, gold);
        }
        c.globalAlpha = 1;
      }
      pixel(l + 1, 134, 46, 11, active ? "#6950b2" : "#34265d");
      pixel(l + 1, 133, 46, 2, lit ? gold : active ? "#f2deff" : "#9374cd");
      pixel(l + 4, 145, 40, 3, active ? "#402e77" : "#211939");
      pixel(l + 20, 139, 8, 2, lit ? gold : active ? "#e1c7ff" : "#68529c");
    }
    if (phase === "won") {
      for (let i = 0; i < 6; i++)
        star(
          25 + i * 38,
          48 - 21 * Math.sin((Math.PI * i) / 5) + Math.sin(t * 0.005 + i) * 2,
          true,
        );
    } else {
      const sx = center(target),
        sy = phase === "ready" ? 44 + 4 * Math.sin(t * 0.003) : 12 + drop * 112;
      for (let k = 0; k < 11; k++) {
        c.globalAlpha = 0.8 - k * 0.068;
        pixel(
          sx + Math.sin(k * 17 + t * 0.004) * 3,
          sy - 7 - k * 3,
          1,
          3,
          k % 2 ? gold : "#ffc2e5",
        );
      }
      c.globalAlpha = 1;
      const glow = c.createRadialGradient(sx, sy, 2, sx, sy, 20);
      glow.addColorStop(0, "#ffc75fc4");
      glow.addColorStop(1, "#ff9c5a00");
      pixel(sx - 20, sy - 20, 40, 40, glow);
      star(sx, sy, true);
    }
    const hop = quiet() ? 1 : Math.min(1, (time - launch) / 215);
    x = from + (center(feet) - from) * (1 - (1 - hop) ** 3);
    const rise = Math.sin(hop * Math.PI) * 10;
    const py =
      133 -
      Math.round(
        rise +
          (phase === "won" || phase === "ready"
            ? 2 + 2 * Math.cos(t * 0.004)
            : 0),
      );
    if (rise > 1) {
      pixel(x - 6, py, 4, 4, gold);
      pixel(x + 2, py, 4, 4, gold);
      pixel(x - 5, py + 4, 2, 2, "#f988ae");
      pixel(x + 3, py + 4, 2, 2, "#f988ae");
    }
    spaceman(c, Math.round(x), py, 2, direction);
    const age = (time - burst) / 530;
    if (!quiet() && age < 1) {
      c.globalAlpha = 1 - age * age;
      for (let i = 0; i < 18; i++) {
        const a = i * 2.4,
          r = (i % 2 ? 31 : 44) * Math.sqrt(age);
        pixel(
          caughtAt + r * Math.cos(a),
          98 + r * Math.sin(a) + age * age * 13,
          2,
          2,
          [gold, "#cafffd", "#ff9dff"][i % 3],
        );
      }
      c.globalAlpha = 1;
    }
  }
  function announce() {
    reader.textContent = `${score} of 6 caught. Pip in lane ${feet + 1}. Star in lane ${target + 1}.`;
  }
  function next() {
    const options = [0, 1, 2, 3, 4].filter((i) => i !== target && i !== feet);
    target = options[Math.floor(Math.random() * options.length)];
    drop = 0;
    announce();
  }
  function catchStar() {
    burst = time;
    caughtAt = center(target);
    gems[score++].classList.add("lit");
    if (score < 6) {
      next();
      return;
    }
    phase = "won";
    $("#gameGuide").hidden = true;
    stamp("stars");
    $("#nova").hidden = false;
    $("#nova").click();
    reader.textContent = "Six stars caught. Aurora postcard unlocked.";
    play.textContent = "Play again";
    prize.hidden = false;
  }
  function frameStep(now) {
    frame = 0;
    if (!visible || quiet() || document.hidden || phase === "paused") return;
    const dt = last ? Math.max(0, Math.min(now - last, 65)) : 0;
    if (phase === "running" || !last || now - last >= 40) {
      last = now;
      time += dt;
      if (phase === "running") {
        drop += dt / (1970 - score * 142);
        if (feet === target && drop >= 0.76) catchStar();
        else if (drop >= 1) next();
      }
      draw();
    }
    frame = schedule(frameStep);
  }
  function refresh() {
    unschedule(frame);
    last = 0;
    draw();
    if (visible && !quiet() && !document.hidden && phase !== "paused")
      frame = schedule(frameStep);
  }
  function pause() {
    if (phase !== "running") return;
    phase = "paused";
    play.textContent = "Resume";
    reader.textContent = "Paused";
    refresh();
  }
  function start() {
    if (phase === "running") return pause();
    if (phase !== "paused") {
      gems.forEach((g) => g.classList.remove("lit"));
      score = 0;
      feet = 2;
      from = x = center(feet);
      launch = burst = -1000;
      // A tap on the preview star should play that same lane.
      if (phase === "ready") drop = 0;
      else next();
      prize.hidden = true;
    }
    phase = "running";
    $("#gameGuide").hidden = false;
    play.textContent = "Pause";
    announce();
    refresh();
  }
  function move(i) {
    if (phase === "ready") start();
    if (phase !== "running" || i < 0 || i > 4 || i === feet) return;
    from = x;
    launch = time;
    direction = i < feet ? -1 : 1;
    feet = i;
    if (feet === target && (quiet() || drop >= 0.76)) catchStar();
    else announce();
    draw();
  }
  play.onclick = start;
  $("#minus").onclick = () => move(feet - 1);
  $("#plus").onclick = () => move(feet + 1);
  for (let i = 0; i < 5; i++) {
    const b = document.createElement("button");
    b.setAttribute("aria-label", `Lane ${i + 1}`);
    b.onclick = () => move(i);
    lanes.append(b);
  }
  // Keep vertical swipes native; take over only a clearly horizontal drag.
  let drag = null;
  listen(lanes, "pointerdown", (e) => {
    if (e.isPrimary && e.button === 0)
      drag = { id: e.pointerId, start: e.clientX, y: e.clientY, active: false };
  });
  listen(lanes, "pointermove", (e) => {
    if (drag?.id !== e.pointerId || !e.buttons) return;
    if (!drag.active) {
      const dx = Math.abs(e.clientX - drag.start);
      if (dx < 9 || dx <= Math.abs(e.clientY - drag.y)) return;
      lanes.setPointerCapture(e.pointerId);
      drag.active = true;
    }
    const box = lanes.getBoundingClientRect();
    move(
      Math.min(
        4,
        Math.max(0, Math.floor(((e.clientX - box.left) * 5) / box.width)),
      ),
    );
  });
  for (const type of ["pointercancel", "pointerup", "lostpointercapture"])
    listen(lanes, type, (e) => {
      // Touch implicitly captures the button. Its release bubbles here when
      // the gesture moves to the parent; only the parent's release ends it.
      if (type === "lostpointercapture" && e.target !== lanes) return;
      if (drag?.id === e.pointerId) drag = null;
    });
  listen(cab, "keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      move(feet + (e.key === "ArrowLeft" ? -1 : 1));
    }
    if (e.key === "Escape") pause();
  });
  track(
    new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (!visible) pause();
      refresh();
    }),
  ).observe(field);
  function still() {
    pause();
    refresh();
    beat();
  }
  listen(document, "visibilitychange", still);
  listen(reduced, "change", still);
  listen($("#motion"), "click", still);
  draw();
}
