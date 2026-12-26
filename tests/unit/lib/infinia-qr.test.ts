import QRCode from "qrcode";
import { describe, expect, it } from "vitest";
import { infiniaPixels } from "@/lib/infinia-qr";

describe("INFINIA codes", () => {
  it.each(["payment", "ticket"] as const)(
    "preserves the quiet zone and every %s module",
    (kind) => {
      const code = QRCode.create(
        kind === "ticket"
          ? "https://example.org/ticket/TKT-123"
          : "upi://pay?pa=school@invalid&am=1499.45&cu=INR",
      );
      const { pixels, width } = infiniaPixels(code, kind);
      const n = code.modules.size;
      const step = width / (n + 8);
      expect(Number.isInteger(step)).toBe(true);
      for (let y = 0; y < width; y++) {
        for (let x = 0; x < width; x++) {
          if (Math.min(x, y, width - 1 - x, width - 1 - y) >= 4 * step)
            continue;
          const i = (y * width + x) * 4;
          if (
            pixels[i] !== 255 ||
            pixels[i + 1] !== 255 ||
            pixels[i + 2] !== 255
          )
            throw Error("Quiet zone violated");
        }
      }
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const offset = 4 * ((y + 4.5) * step * width + (x + 4.5) * step);
          const [r = 0, g = 0, b = 0, a = 0] = pixels.slice(offset, offset + 4);
          expect(a).toBe(255);
          expect(0.299 * r + 0.587 * g + 0.114 * b < 105).toBe(
            Boolean(code.modules.get(y, x)),
          );
        }
    },
  );
});
