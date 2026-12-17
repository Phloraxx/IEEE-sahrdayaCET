// Sahrdaya's front elevation. The stair landing is the shared horizon for
// both the moving campus and the two printed souvenirs (one grid unit = 1px).
export function campus(c, x, y, scale, night, lit = 1) {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  const r = (x, y, w, h, f) => {
    c.fillStyle = f;
    c.fillRect(x, y, w, h);
  };
  const [wall, rim, side, tile, slope, roof, shadow, glass, gold, ink] = night
    ? [
        "#b097d4",
        "#f0d6ed",
        "#775d9c",
        "#995686",
        "#763f72",
        "#482458",
        "#47346c",
        "#1e183d",
        "#ffce9f",
        "#130f29",
      ]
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
  // Keep the foreground continuous all the way to the canvas edges. The
  // exports have different crops, but all share this same vanishing point.
  const left = -Math.ceil(x / scale),
    width = Math.ceil(c.canvas.width / scale) + 2;
  const path = night ? "#574076" : "#a15d89";
  const turf = night ? "#302448" : "#543361";
  const light = night ? "#9c719e" : "#e19a96";
  r(left, 61, width, 78, ink);
  for (let i = left; i < left + width; i++) {
    const h = 7 + Math.floor(3 * Math.sin(i / 7) + 4 * ran(i + 9));
    r(i, 62 - h, 1, h + 3, turf);
  }
  r(-100, 29, 200, 34, ink);
  r(-99, 30, 198, 24, wall);
  for (const s of [-1, 1]) {
    c.save();
    c.scale(s, 1);
    // Hipped roof and the two set-back returns at the ends of the building.
    for (let j = 0; j < 23; j++) {
      const w = 74 + Math.round(j * 1.35);
      r(0, 6 + j, w, 1, j === 0 ? rim : tile);
      if (j > 0) r(74 - Math.floor(j / 3), 6 + j, w - 74 + Math.floor(j / 3), 1, slope);
      if (j % 3 === 2) r(1, 6 + j, w - 10, 1, slope);
    }
    for (let i = 0; i < 74; i += 4) {
      r(i, 9 + Math.floor(ran(i) * 5), 1, 12, slope);
      if (i % 12 === 0) r(i, 7, 3, 1, rim);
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
  // Projecting front portico, fluted piers and narrow open balcony.
  r(-17, 23, 34, 32, shadow);
  r(-16, 24, 32, 29, wall);
  r(-14, 23, 28, 31, side);
  r(-12, 22, 24, 32, side);
  r(-11, 21, 22, 32, wall);
  for (let j = 0; j < 12; j++) r(-j - 1, 10 + j, j * 2 + 2, 1, j == 11 ? rim : slope);
  r(-1, 15, 2, 6, rim);
  r(-4, 18, 8, 2, rim);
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
  r(-17, 53, 34, 1, rim);
  for (let i = -11; i <= 11; i += 2) r(i, 30, 1, 3, rim);
  r(-12, 30, 24, 1, rim);
  r(-7, 56, 14, 8, glass);
  r(-4, 56, 8, 8, gold);
  r(-1, 56, 2, 8, shadow);
  // Recessed end bays, shade from the arcade and the central stone steps.
  for (const s of [-1, 1]) {
    c.save();
    c.scale(s, 1);
    for (let j = 0; j < 6; j++) {
      r(72 + j * 5, 32 - j, 5, 30, side);
      r(72 + j * 5, 31 - j, 5, 2, rim);
      r(72 + j * 5, 54 - j, 5, 9 + j, ink);
      r(72 + j * 5, 53 - j, 5, 2, rim);
      r(72 + j * 5, 51 - j, 5, 2, shadow);
    }
    for (const j of [1, 3, 5]) {
      let u = 72 + j * 5;
      r(u, 55 - j, 2, 9 + j, wall);
      for (let f = 0; f < 2; f++) {
        const b = 35 - j + 9 * f;
        r(u - 1, b - 1, 6, 8, wall);
        r(u, b, 4, 6, glass);
        r(u, b + 1, 4, 3, ran(s * (u + f)) < lit * 0.55 ? gold : shadow);
        r(u + 2, b, 1, 5, side);
      }
    }
    for (let i = 0; i < 4; i++) {
      r(0, 63 + i * 2, 74 + i * 2, 2, shadow);
      r(0, 63 + i * 2, 74 + i * 2, 1, side);
      r(0, 63 + i * 2, 14 + i * 2, 1, rim);
    }
    c.restore();
  }
  r(left, 71, width, 58, turf);
  for (let i = 0; i < 430; i++) {
    const u = Math.floor(ran(i + 73) * width) + left,
      v = 72 + Math.floor(ran(3 * i) * 55);
    r(u, v, 1 + Math.round(ran(i) * 3), 1, i % 7 === 0 ? shadow : ink);
  }
  for (let j = 0; j < 59; j++) {
    const w = 17 + Math.floor(j * 0.92);
    r(-w - 2, 71 + j, 2 * w + 4, 1, side);
    r(-w, 71 + j, 2 * w, 1, path);
    if ([1, 4, 8, 14, 23, 36, 53].includes(j)) r(-w, 71 + j, 2 * w, 1, shadow);
    for (const s of [-1, 1]) r(s * Math.floor(w / 2), 71 + j, 1, 1, shadow);
    if (j < 18 && j % 2 === 0) r(-4, 71 + j, 9, 1, light);
  }
  for (const s of [-1, 1]) {
    c.save();
    c.scale(s, 1);
    // Trees along the colonnade, paired courtyard lamps and clipped hedges.
    for (const u of [29, 56, 76, 100, 128, 153, 177]) {
      const h = 13 + Math.floor(ran(u) * 10) + (u > 97 ? 14 : 0);
      r(u, 68 - h, 2, h + 6, ink);
      for (let j = 0; j < h; j++) {
        const w = Math.floor(1 + Math.sin((j * 2.65) / h) * (h * 0.28) + ran(j + u) * 1.5);
        r(u - w, 69 - h + j, w * 2 + 1, 1, ink);
        r(u - w, 69 - h + j, w, 1, turf);
        if (j % 3 === 0) r(u - w, 69 - h + j, 2, 1, shadow);
      }
    }
    for (let i = 0; i < 86; i++) {
      const u = 24 + i,
        h = 2 + Math.round(ran(i) * 3);
      r(u, 76 - h, 1, h, ink);
      r(u, 75 - h, 1, 1, shadow);
      if (i % 8 === 0) r(u, 73 - h, 1, 1, light);
    }
    for (const [u, v] of [
      [23, 74],
      [44, 93],
      [80, 115],
    ]) {
      const h = Math.round((v - 43) / 2);
      r(u, v - h, 2, h, ink);
      r(u - 1, v - 2, 4, 2, ink);
      r(u - 2, v - h, 6, 6, ink);
      r(u - 3, v - h, 8, 1, ink);
      r(u - 1, v - h - 2, 4, 2, ink);
      r(u - 1, v - h + 1, 4, 4, lit > 0.34 ? gold : wall);
      r(u, v - h + 1, 2, 3, rim);
    }
    c.restore();
  }
  c.restore();
}
