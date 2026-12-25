import type { LoaderFunctionArgs } from "react-router";
import QRCode from "qrcode";

import { infiniaPixels } from "@/lib/infinia-qr";
import { getEdition } from "@/server/festival/edition.server";
import { ticketQrDetails } from "@/server/public/ticket-qr.server";
import { publicRequestOrigin } from "@/server/public-origin.server";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function ticketNotFound() {
  return new Response("Ticket not found", {
    status: 404,
    headers: NO_STORE_HEADERS,
  });
}

export async function loader({ params, request }: LoaderFunctionArgs) {
  const ticketId = String(params.ticketId || "").trim();
  const details = await ticketQrDetails(ticketId).catch(() => null);
  if (details?.state !== "eligible") {
    throw ticketNotFound();
  }

  const ticketUrl = `${publicRequestOrigin(request)}/ticket/${encodeURIComponent(ticketId)}`;
  let png: Buffer;
  try {
    const festival = await getEdition().catch(() => null);
    if (festival?.event_id && details.eventId === festival.event_id) {
      const { default: sharp } = await import("sharp");
      const { pixels, size, width } = infiniaPixels(
        QRCode.create(ticketUrl, { errorCorrectionLevel: "M" }),
      );
      png = await sharp(pixels, {
        raw: { width: size, height: size, channels: 4 },
      })
        .resize(width, width, { kernel: "nearest" })
        .png()
        .toBuffer();
    } else
      png = await QRCode.toBuffer(ticketUrl, {
        type: "png",
        width: 420,
        margin: 2,
        errorCorrectionLevel: "M",
      });
  } catch {
    throw new Response("Ticket QR unavailable", {
      status: 500,
      headers: NO_STORE_HEADERS,
    });
  }

  return new Response(new Uint8Array(png), {
    headers: {
      ...NO_STORE_HEADERS,
      "Content-Type": "image/png",
    },
  });
}
