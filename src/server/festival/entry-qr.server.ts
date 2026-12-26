import QRCode from "qrcode";
import { infiniaPixels } from "@/lib/infinia-qr";
export async function festivalEntryPng(ticketUrl: string) {
  const { default: sharp } = await import("sharp");
  const { pixels, size, width } = infiniaPixels(
    QRCode.create(ticketUrl, { errorCorrectionLevel: "M" }),
  );
  return await sharp(pixels, {
    raw: { width: size, height: size, channels: 4 },
  })
    .resize(width, width, { kernel: "nearest" })
    .png()
    .toBuffer();
}
