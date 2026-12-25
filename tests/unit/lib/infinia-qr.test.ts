import { expect, it } from "vitest";
import QRCode from "qrcode";
import jsQR from "jsqr";
import sharp from "sharp";
import { infiniaPixels } from "@/lib/infinia-qr";

it.each([
  "upi://pay?pa=demo%40invalid&pn=INFINIA&am=1400.01&cu=INR&tr=demo123&tn=INFINIA%203.0",
  "https://example.test/ticket/TKT-ABCDEF-GHIJKL",
])("preserves the exact scan payload at phone size: %s", async (payload) => {
  const { pixels, size } = infiniaPixels(
    QRCode.create(payload, { errorCorrectionLevel: "M" }),
  );
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (
        Math.min(x, y, size - x - 1, size - y - 1) < 4 &&
        pixels[(y * size + x) * 4] !== pixels[0]
      )
        throw new Error("Missing QR quiet zone");
    }
  const scan = await sharp(pixels, {
    raw: { width: size, height: size, channels: 4 },
  })
    .resize(180, 180, { kernel: "nearest" })
    .raw()
    .toBuffer();
  expect(jsQR(new Uint8ClampedArray(scan), 180, 180)?.data).toBe(payload);
});
