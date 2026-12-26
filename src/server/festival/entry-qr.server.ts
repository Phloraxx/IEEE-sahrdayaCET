import QRCode from "qrcode";
import { infiniaPixels } from "@/lib/infinia-qr";
export async function festivalEntryPng(ticketUrl: string) {
  const { default: sharp } = await import("sharp");
  const { pixels, width } = infiniaPixels(
    QRCode.create(ticketUrl, { errorCorrectionLevel: "M" }),
  );
  return await sharp(pixels, {
    raw: { width, height: width, channels: 4 },
  })
    .png()
    .toBuffer();
}
