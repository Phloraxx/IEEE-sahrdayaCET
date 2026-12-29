// Original 450 × 300 pixel print. Paint once per sky, then sign at 4× resolution.
const skies = [
  ["#262459", "#855c9b", "#fc9c92", "#ffe4ab", "#fff8cd", "#592960"],
  ["#100e30", "#4b327e", "#c977aa", "#ffcb97", "#ffe6bc", "#522454"],
  ["#04091e", "#1b2867", "#6a68c8", "#f9bde8", "#fff7d9", "#282457"],
  ["#050d2b", "#194975", "#5974b8", "#feafdf", "#94ffe7", "#24234f"],
  ["#0c0821", "#492679", "#a260cc", "#ffada9", "#ffd5ed", "#3e205c"],
];
const paper = "#fff3de",
  shadow = "#09091e";
const rand = (i) => Math.abs(Math.sin(i * 39.1 + 7) * 4291) % 1;
function rect(c, x, y, w, h, color) {
  c.fillStyle = color;
  c.fillRect(Math.round(x), Math.round(y), w, h);
}
function glow(c, x, y, r, color) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, color.slice(0, 7) + "00");
  rect(c, x - r, y - r, r * 2, r * 2, g);
}
function glint(c, x, y, r) {
  glow(c, x, y, 4 * r, "#ffe3cc68");
  rect(c, x - r, y, 2 * r + 1, 1, paper);
  rect(c, x, y - r, 1, 2 * r + 1, paper);
}
function heavens(c, sky) {
  const [top, mid, rose, gold, shine] = skies[sky];
  const g = c.createLinearGradient(0, 0, 0, 180);
  [top, mid, rose, gold].forEach((color, i) =>
    g.addColorStop([0, 0.51, 0.82, 1][i], color),
  );
  rect(c, 0, 0, 450, 300, g);
  if (sky === 3) {
    for (let x = 0; x < 450; x++) {
      const wave =
        85 +
        25 * Math.sin(x / 47) +
        10 * Math.cos(x / 17) +
        4 * Math.sin(x / 9);
      const curtain = c.createLinearGradient(0, wave - 80, 0, wave + 22);
      curtain.addColorStop(0, "#00ffe900");
      curtain.addColorStop(0.63, "#38e5df77");
      curtain.addColorStop(0.78, "#85ffbc");
      curtain.addColorStop(1, "#68acff00");
      c.globalAlpha = 0.52 + rand(x) * 0.42;
      rect(c, x, 0, 1, 170, curtain);
    }
  }
  for (let i = 0; i < 850; i++) {
    const y = rand(i + 888) * 143;
    c.globalAlpha = (1 - y / 148) * rand(i + 160) * 0.95;
    rect(c, rand(i) * 450, y, 1, 1, paper);
  }
  c.globalAlpha = 1;
  for (const [x, y] of [
    [39, 83],
    [146, 45],
    [378, 90],
    [97, 118],
    [207, 71],
    [411, 37],
    [238, 28],
  ])
    glint(c, x, y, 2);
  // A meteor and its tapered trail.
  for (let i = 0; i < 77; i++) {
    c.globalAlpha = (1 - i / 77) ** 2;
    rect(c, 113 + i, 83 - i * 0.53, 2, 1, paper);
  }
  c.globalAlpha = 1;
  glint(c, 113, 83, 3);
  const x = 282,
    y = [139, 91, 81, 67, 96][sky],
    r = [26, 42, 23, 0, 38][sky];
  glow(c, x, y, 113, shine + "56");
  glow(c, x, y, r + 22, shine + "83");
  if (sky === 3) {
    for (let i = 0; i < 6; i++)
      glint(c, 192 + i * 23, 49 + Math.sin(i * 1.4) * 8, 3);
  }
  // Lit limb, striated atmosphere and a tilted ring crossing the near face.
  for (let j = -r; j <= r && r; j++) {
    const w = Math.floor(Math.sqrt(r * r - j * j));
    for (let i = -w; i <= w; i++) {
      if (sky === 2 && (i - 8) ** 2 + (j + 8) ** 2 < r * r) continue;
      const d = Math.hypot(i, j);
      let color = shine;
      if (sky === 1) {
        const latitude = j + i * 0.35 + i * i * 0.002;
        const bands =
          Math.sin(latitude * 0.45) + 0.4 * Math.cos(latitude * 1.4);
        color =
          d > r - 1.4
            ? paper
            : latitude < -12
              ? "#ffdeae"
              : latitude < -2 + bands * 3
                ? "#ffb89f"
                : latitude < 12 + bands * 3
                  ? "#eb8b9d"
                  : latitude < 26 + bands
                    ? "#be649c"
                    : "#86519c";
      } else if (sky === 4)
        color = d > r - 2 ? shine : d > r - 4 ? "#dc87e1" : "#21113f";
      rect(c, x + i, y + j, 1, 1, color);
    }
  }
  if (sky === 1 || sky === 4) {
    for (const radius of [68, 69, 71, 72, 73, 74, 75, 79])
      for (let a = 0; a < Math.PI * 2; a += 0.009) {
        const u = radius * Math.cos(a),
          v = radius * 0.145 * Math.sin(a);
        if (v < 0 && u * u + v * v < r * r) continue;
        rect(
          c,
          x + 0.94 * u + 0.342 * v,
          y - 0.342 * u + 0.94 * v,
          1,
          1,
          radius === 79 || radius < 70 ? "#f59ccc" : paper,
        );
      }
    glint(c, x - 58, y + 27, 4);
    glint(c, x + 52, y - 25, 3);
  }
  for (let i = 0; i < 46; i++) {
    const x = rand(i) * 460 - 18,
      y = 114 + rand(i + 43) * 51;
    for (let j = 0; j < 6; j++) {
      c.globalAlpha = rand(i + j) * 0.34;
      rect(
        c,
        x + rand(i * j) * 23,
        y + rand(j) * 4,
        4 + Math.floor(rand(j) * 33),
        1,
        gold,
      );
    }
  }
  c.globalAlpha = 1;
}
function pine(c, x, y, h, color) {
  rect(c, x, y - h, 1, h, color);
  for (let j = 2; j < h * 0.93; j++) {
    const branch = Math.round(j * (0.064 + 0.113 * rand(j + x)));
    rect(c, x - branch, y - h + j, 1 + branch * 2, 1, color);
  }
}
function valley(c, sky) {
  const [, mid, rose, gold, shine, ridge] = skies[sky];
  const horizon = 180;
  // Successive ridges recede into the central pass.
  for (let layer = 0; layer < 4; layer++) {
    const color = [ridge + "52", ridge + "8a", mid, shadow + "be"][layer];
    for (let x = 0; x < 450; x++) {
      const offset = x + 73 * layer;
      const slope = Math.abs((x - 253) / 230);
      const rough =
        7 * Math.sin(offset / 17) +
        5 * Math.cos(offset / 8) +
        2 * Math.sin(offset / 2.7) +
        2 * rand(offset);
      const y = Math.min(
        180,
        Math.round(165 + layer * 12 - slope * (51 + 5 * layer) + rough),
      );
      rect(c, x, y, 1, 180 - y, color);
      if (layer === 3 && y < 177 && x % 2 === 0)
        pine(c, x, y + 2, 3 + Math.round(11 * rand(x)), shadow);
    }
  }
  // Mirror the actual sky, breaking the reflection into horizontal ripples.
  for (let i = 0; i < 120; i++) {
    const dx = Math.round((rand(i + 29) - 0.5) * (3 + i * 0.27));
    c.drawImage(
      c.canvas,
      0,
      horizon - 1 - Math.floor(i * 1.24),
      450,
      1,
      dx,
      horizon + i,
      450,
      1,
    );
  }
  const depth = c.createLinearGradient(0, 180, 0, 277);
  depth.addColorStop(0, rose + "40");
  depth.addColorStop(1, shadow + "cd");
  rect(c, 0, 180, 450, 120, depth);
  for (let i = 0; i < 530; i++) {
    const y = rand(i + 45) * 99;
    c.globalAlpha = rand(i) * 0.5;
    rect(
      c,
      rand(2 * i) * 450,
      180 + y,
      Math.floor(rand(i + 3) * 16) + 1,
      1,
      i % 3 === 0 ? gold : mid,
    );
  }
  for (let i = 0; i < 117; i++) {
    const y = rand(i + 99) * 77;
    c.globalAlpha = rand(i) * 0.9;
    rect(
      c,
      279 + (rand(i) - 0.5) * (22 + 0.7 * y),
      180 + y,
      Math.floor(rand(i + 4) * 11) + 1,
      1,
      shine,
    );
  }
  c.globalAlpha = 1;
  // A few lights on the far shore.
  for (let i = 1; i < 26; i++) {
    const x = 148 + rand(i) * 66,
      y = 178 - rand(i + 14) * 3;
    glow(c, x, y, 4, "#ffa96372");
    rect(c, x, y, 1, 1, paper);
  }
}
function scenery(sky, spaceman) {
  const art = document.createElement("canvas");
  art.width = 450;
  art.height = 300;
  const c = art.getContext("2d");
  heavens(c, sky);
  valley(c, sky);
  const [, mid, rose, , shine, ridge] = skies[sky];
  for (let x = 0; x < 450; x++) {
    const right = x > 245;
    const y = Math.floor(
      right
        ? Math.min(253, 222 + (368 - x) * 0.41 + Math.sin(x / 11) * 4)
        : Math.min(256, 167 + x * 0.43 + 5 * Math.sin(x / 16)),
    );
    rect(c, x, y, 1, 300 - y, shadow);
    if (x % 3 === 0 && (x < 97 || x > 338))
      pine(
        c,
        x,
        y + 5,
        Math.round(
          (0.32 + rand(x) * 0.68) * (right ? x - 319 : 114 - x) * 0.72,
        ),
        shadow,
      );
  }
  for (const [x, y, h] of [
    [21, 198, 121],
    [47, 209, 83],
    [63, 201, 51],
    [426, 203, 97],
    [393, 207, 62],
    [440, 209, 135],
  ])
    pine(c, x, y, h, shadow);
  // Pip's ledge, wildflowers and fireflies.
  for (let x = 0; x <= 192; x++) {
    const y = Math.min(
      216,
      Math.round(207 + 8 * Math.sin((x - 34) / 75) + rand(x) * 2),
    );
    rect(c, x, y, 1, 280 - y, shadow);
    rect(c, x, y, 1, Math.floor(rand(x) * 3) + 1, x < 127 ? mid : rose);
    if (x > 177) rect(c, x, y + 2, 1, Math.floor((193 - x) * 1.3), ridge);
    if (x < 133) {
      const h = Math.floor(rand(x + 5) * 11);
      rect(c, x, y - h, 1, h, ridge);
      if (x % 4 === 0) rect(c, x, y - h, 2, 2, rose);
    }
  }
  for (let i = 0; i < 55; i++) {
    const x = i % 2 ? rand(i) * 133 : 354 + rand(i) * 88,
      y = 181 + rand(i + 239) * 62;
    glow(c, x, y, 4, shine + "48");
    rect(c, x, y, 1, 1, shine);
  }
  spaceman(c, 155, 216, 2, 1);
  const fade = c.createLinearGradient(0, 228, 0, 260);
  fade.addColorStop(0, shadow + "00");
  fade.addColorStop(1, shadow);
  rect(c, 0, 228, 450, 72, fade);
  return art;
}
export function postcard({ $, spaceman, quiet, signal, listen }) {
  const card = $("#card"),
    c = card.getContext("2d"),
    sign = $("#sign"),
    feedback = $("#cardFeedback"),
    logo = $(".festivalMark");
  const artwork = document.createElement("canvas");
  artwork.width = 1800;
  artwork.height = 1200;
  const a = artwork.getContext("2d");
  a.scale(4, 4);
  let sky = 1,
    currentFile,
    revision = 0,
    shareMode = "open",
    renderTimer;
  signal.addEventListener("abort", () => clearTimeout(renderTimer), {
    once: true,
  });
  const share = $("#sharePost");
  function prepareFile() {
    currentFile = undefined;
    const version = ++revision;
    share.disabled = true;
    clearTimeout(renderTimer);
    renderTimer = setTimeout(
      () =>
        card.toBlob((blob) => {
          if (!blob || signal.aborted || version !== revision) return;
          currentFile = new File([blob], "INFINIA-3-postcard.png", {
            type: "image/png",
          });
          const native =
            navigator.share && navigator.canShare?.({ files: [currentFile] });
          const copy =
            !!navigator.clipboard?.write &&
            typeof ClipboardItem !== "undefined" &&
            (ClipboardItem.supports?.("image/png") ?? true);
          shareMode = native ? "native" : copy ? "copy" : "open";
          share.textContent = native
            ? "Share"
            : copy
              ? "Copy image"
              : "Open image";
          share.hidden = share.disabled = false;
        }, "image/png"),
      90,
    );
  }
  function paint() {
    const scene = scenery(sky, spaceman);
    rect(a, 0, 0, 450, 300, paper);
    a.save();
    a.beginPath();
    a.rect(5, 5, 440, 290);
    a.clip();
    a.imageSmoothingEnabled = false;
    a.drawImage(scene, 0, 0);
    a.restore();
    if (logo.complete && logo.naturalWidth) {
      a.drawImage(
        logo,
        24,
        263,
        90,
        (90 * logo.naturalHeight) / logo.naturalWidth,
      );
    } else {
      a.font = "bold 12px sans-serif";
      a.fillStyle = paper;
      a.fillText("INFINIA 3.0", 24, 274, 90);
    }
    write();
  }
  function write() {
    const name = sign.value.trim();
    const label = $(".buttons [aria-pressed=true]").textContent;
    card.setAttribute(
      "aria-label",
      `INFINIA 3.0. ${label} sky over a mountain lake. Pip watches from a cliff.${name ? " Signed by " + name + "." : ""}`,
    );
    c.drawImage(artwork, 0, 0);
    if (!name) return prepareFile();
    c.save();
    c.scale(4, 4);
    c.fillStyle = paper;
    c.textAlign = "right";
    c.font = "26px Caveat, cursive";
    c.fillText(name, 425, 276, 280);
    c.restore();
    prepareFile();
  }
  const fonts = Promise.allSettled([
    document.fonts.load("26px Caveat"),
    logo.decode(),
  ]);
  paint();
  fonts.then(() => {
    if (!signal.aborted) paint();
  });
  listen(sign, "input", () => {
    feedback.textContent = "";
    write();
  });
  const buttons = $(".buttons");
  listen(buttons, "click", (e) => {
    const button = e.target.closest("button");
    if (!button || button.hidden) return;
    const next = [...buttons.children].indexOf(button);
    if (next === sky) return;
    sky = next;
    for (const b of buttons.children)
      b.setAttribute("aria-pressed", b === button);
    feedback.textContent = "";
    paint();
    if (!quiet())
      card.animate(
        [
          { opacity: 0.65, translate: "0 6px" },
          { opacity: 1, translate: "0 0" },
        ],
        { duration: 310, easing: "ease-out" },
      );
  });
  async function exportCard(sharing) {
    try {
      // Native share and clipboard must start in the click's activation window.
      if (sharing) {
        const file = currentFile;
        if (!file) return;
        feedback.textContent = "";
        if (shareMode === "native") {
          await navigator.share({ files: [file] });
        } else if (shareMode === "copy") {
          await navigator.clipboard.write([
            new ClipboardItem({ "image/png": file }),
          ]);
          if (file === currentFile) feedback.textContent = "Image copied";
        } else {
          const url = URL.createObjectURL(file);
          window.open(url, "_blank", "noopener,noreferrer");
          setTimeout(() => URL.revokeObjectURL(url), 60000);
          feedback.textContent = "Save the image from the new tab.";
        }
        return;
      }
      await fonts;
      if (signal.aborted) return;
      const blob = await new Promise((resolve) =>
        card.toBlob(resolve, "image/png"),
      );
      if (!blob || signal.aborted) return;
      const filename = "INFINIA-3-postcard.png";
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 15000);
      feedback.textContent = "1800 × 1200 PNG";
    } catch (error) {
      if (error.name !== "AbortError")
        feedback.textContent = sharing
          ? "Unable to share. Save the postcard instead."
          : "Unable to create the PNG. Please try again.";
    }
  }
  listen($("#download"), "click", () => exportCard(false));
  listen(share, "click", () => exportCard(true));
}
