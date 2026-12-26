import type { QRCode } from "qrcode";

type Kind = "ticket" | "payment";
const palettes = {
  ticket: { start: [49, 13, 99], end: [139, 28, 122], star: [131, 37, 175] },
  payment: { start: [34, 16, 111], end: [0, 100, 128], star: [0, 94, 146] },
};

/** Rounded finder rings and rounded pupils. Keep all widths in module units:
 * each centre line still has the standard 1:1:3:1:1 finder pattern. */
function finder(x: number, y: number) {
  const dx = Math.abs(x - 3.5),
    dy = Math.abs(y - 3.5);
  const d = Math.max(dx - 2.0, 0) ** 2 + Math.max(dy - 2.0, 0) ** 2;
  if (d <= 1.5 ** 2 && d >= 0.5 ** 2) return 1;
  return Math.max(dx - 0.75, 0) ** 2 + Math.max(dy - 0.75, 0) ** 2 <= 0.75 ** 2
    ? 2
    : 0;
}

/** Render the encoder's matrix once for browser, download, mail and print.
 * Connect neighbouring dots into capsules. No overlay or deleted data modules. */
export function infiniaPixels(code: QRCode, kind: Kind = "ticket") {
  const { modules } = code;
  const n = modules.size;
  const scale = 12;
  const width = (n + 8) * scale;
  const pixels = new Uint8Array(width * width * 4).fill(255);
  const { start, end, star } = palettes[kind];
  const ink = [18, 11, 46];
  const dark = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < n && y < n && !!modules.get(y, x);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const eye = (x < 7 && (y < 7 || y >= n - 7)) || (y < 7 && x >= n - 7);
      if (!eye && !dark(x, y)) continue;
      const dx = x >= n - 7 ? x - n + 7 : x;
      const dy = y >= n - 7 ? y - n + 7 : y;
      const t = (x + 2 * y) / (3 * n);
      const tone = start.map((c, i) => Math.round(c + (end[i]! - c) * t));
      const left = dark(x - 1, y),
        right = dark(x + 1, y);
      const top = dark(x, y - 1),
        bottom = dark(x, y + 1);
      for (let row = 0; row < scale; row++) {
        for (let col = 0; col < scale; col++) {
          const u = (col + 0.5) / scale,
            v = (row + 0.5) / scale;
          let color = tone;
          if (eye) {
            const mark = finder(dx + u, dy + v);
            if (!mark) continue;
            color = mark === 1 ? ink : star;
          } else if (!modules.isReserved(y, x)) {
            // Leave alignment and timing patterns solid, even on small screens.
            const a = u - 0.5,
              b = v - 0.5;
            const horizontal = (a < 0 ? left : right) && Math.abs(b) < 0.5;
            const vertical = (b < 0 ? top : bottom) && Math.abs(a) < 0.5;
            if (
              !horizontal &&
              !vertical &&
              !(
                (a < 0 ? left : right) &&
                (b < 0 ? top : bottom) &&
                dark(x + Math.sign(a), y + Math.sign(b))
              ) &&
              a * a + b * b > 0.49 ** 2
            )
              continue;
          }
          const i =
            4 * (((y + 4) * scale + row) * width + (x + 4) * scale + col);
          pixels[i] = color[0]!;
          pixels[i + 1] = color[1]!;
          pixels[i + 2] = color[2]!;
        }
      }
    }
  }
  return { pixels, width };
}
export function infiniaQrUrl(code: QRCode) {
  const { pixels, width } = infiniaPixels(code, "payment");
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = width;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Canvas unavailable");
  const image = ctx.createImageData(width, width);
  image.data.set(pixels);
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
}
