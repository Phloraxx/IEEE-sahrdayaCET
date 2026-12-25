import type { QRCode } from "qrcode";

// Identical pixel art for checkout, the admission PNG, downloads and print.
// Never punch out data for a logo. Each module is a solid square with a
// four-module light border. The three locator squares use a darker violet.
export function infiniaPixels({ modules }: QRCode) {
  const n = modules.size;
  const size = n + 8;
  const pixels = new Uint8ClampedArray(size * size * 4);
  const paper = [252, 249, 255, 255];
  const violet = [65, 28, 116, 255];
  const iris = [86, 42, 145, 255];
  for (let y = -4; y < n + 4; y++) {
    const t = (y + 4) / size;
    const ink = [18 + t * 24, 10 + t * 8, 40 + t * 35, 255];
    for (let x = -4; x < n + 4; x++) {
      let color = paper;
      if (x >= 0 && x < n && y >= 0 && y < n && modules.get(y, x)) {
        const dx = Math.min(x, n - 1 - x);
        const dy = Math.min(y, n - 1 - y);
        const locator = dx < 7 && dy < 7 && (x < 7 || y < 7);
        color = !locator ? ink : dx === 3 || dy === 3 ? iris : violet;
      }
      pixels.set(color, ((y + 4) * size + x + 4) * 4);
    }
  }
  return { pixels, size, width: size * Math.ceil(512 / size) };
}

export function infiniaQrUrl(code: QRCode) {
  const { pixels, size, width } = infiniaPixels(code);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = width;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("QR canvas unavailable");
  ctx.putImageData(new ImageData(pixels, size, size), 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, 0, 0, size, size, 0, 0, width, width);
  return canvas.toDataURL("image/png");
}
