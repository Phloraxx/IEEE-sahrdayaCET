import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { chargeRows, readCharges } from "@/lib/payment-charges";
import { gatewayFees } from "@/lib/payment-copy";
import {
  parseJsonObject,
  siteUrl,
  formatDate,
  htmlEscape as esc,
} from "./shared";
import type { MailTemplate } from "../policy";
import {
  paidAmountPaise,
  type TicketEvent,
  type TicketRegistration,
} from "./ticket";

export interface ReceiptAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export function receiptNumber(registrationId: string): string {
  return `RCT-${String(registrationId).toUpperCase()}`;
}

function paidAt(registration: TicketRegistration): string {
  const data = parseJsonObject(registration.payment_data);
  const value = data.paidAt;
  return typeof value === "string" && value ? value : "";
}

function refundInfo(r: TicketRegistration) {
  const amount = Number(parseJsonObject(r.payment_data).amountRefundedPaise);
  const refunded = Number.isSafeInteger(amount) && amount > 0 ? amount : 0;
  const full =
    r.payment_status === "refunded" ||
    (refunded > 0 && refunded >= paidAmountPaise(r));
  return { refunded, full };
}

const money = (paise: number) =>
  (paise / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

/** An older payment may have only a total. Never infer fees from today's price. */
export function receiptAmounts(r: TicketRegistration) {
  const total = paidAmountPaise(r);
  const base = Number(
    parseJsonObject(r.payment_data).requestedAmountPaise ?? r.final_fee_paise,
  );
  const fee =
    Number.isSafeInteger(base) && base > 0 && total > base ? total - base : 0;
  return { total, fee, base: total - fee };
}

function receiptExtras(r: TicketRegistration, base: number, total: number): [string, number][] {
  const charges = readCharges(parseJsonObject(r.payment_data).charges, base, total);
  return charges ? chargeRows(charges) : [[gatewayFees, total - base]];
}

export function receiptEmail(
  registration: TicketRegistration,
  event: TicketEvent | null,
): MailTemplate {
  const { total, base, fee } = receiptAmounts(registration);
  const title = event?.title || "Event";
  const { refunded, full } = refundInfo(registration);
  const account = `${siteUrl()}/my-events`;
  const paid = formatDate(paidAt(registration));
  const lines = [
    ["Participant", registration.user_name || "Participant"],
    ["Receipt", receiptNumber(registration.id)],
    ["Ticket", registration.ticket_id || "-"],
    ["Registration ID", registration.id],
    ["Paid", paid],
    ...(parseJsonObject(registration.payment_data).manualConfirmation ? [["Confirmation", "Manual"]] : []),
    ...(full ? [["Payment status", "refunded"]] : []),
    ...(refunded ? [["Refunded", `INR ${money(refunded)}`]] : []),
    ...(fee
      ? [
          ["Registration fee", `₹${money(base)}`],
          ...receiptExtras(registration, base, total).map(([label, n]) => [label, `₹${money(n)}`]),
        ]
      : []),
  ];
  const subject = `Payment receipt · ${title}`;
  const message = "Your PDF receipt is attached.";
  return {
    subject,
    text: [
      subject,
      `Amount received: INR ${money(total)}`,
      ...lines.map(([key, val]) => `${key}: ${val}`),
      message,
      `View My Events: ${account}`,
    ].join("\n"),
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
      <body style="margin:0;padding:22px 12px;background:#f0edf7;color:#201734;font-family:Arial,Helvetica,sans-serif">
      <div style="max-width:490px;margin:auto;padding:25px 20px;border-radius:18px;background:white">
      <div style="font-size:13px;color:#604482">IEEE Sahrdaya Student Branch</div>
      <h1 style="margin:8px 0 18px;font-size:27px">Payment receipt</h1>
      <h2 style="margin:0 0 14px;font-size:20px">${esc(title)}</h2>
      <div style="padding:20px;background:#221738;color:white;border-radius:14px">
        <div style="font-size:14px;color:#dfd4f7">${full ? "Original payment · Refunded" : "Amount paid"}</div>
        <strong style="font-size:32px;line-height:46px">₹${money(total)}</strong>
      </div>
      <table width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;margin:16px 0;font-size:14px;overflow-wrap:anywhere">
      ${lines.map(([key, val]) => `<tr><th align="left" style="font-weight:normal;color:#5c5969;padding:10px 0;border-bottom:1px solid #ede8f3">${key}</th><td align="right" style="border-bottom:1px solid #ede8f3">${esc(val)}</td></tr>`).join("")}
      </table><p>${message}</p><a href="${esc(account)}" style="font-weight:bold;color:#44247a;text-decoration:none">View My Events</a></div></body></html>`,
  };
}

// Standard PDF fonts support WinAnsi. Preserve accents they can print.
function pdfText(input: string): string {
  return (
    input
      .replace(/₹/g, "INR ")
      .replace(/\s+/g, " ")
      .normalize("NFC")
      .replace(/[^\x20-\x7e\u00a1-\u00ff–—’]/g, "")
      .trim() || "-"
  );
}

export async function receiptPdf(
  r: TicketRegistration,
  event: TicketEvent | null,
): Promise<Buffer> {
  const { refunded, full } = refundInfo(r);
  const { total, base, fee } = receiptAmounts(r);
  const doc = await PDFDocument.create();
  doc.setTitle("Payment receipt | IEEE Sahrdaya");
  doc.setAuthor("IEEE Sahrdaya Student Branch");
  const page = doc.addPage([595, 842]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.12, 0.09, 0.2),
    muted = rgb(0.36, 0.32, 0.44),
    violet = rgb(0.32, 0.19, 0.54);
  const pale = rgb(0.95, 0.94, 0.99),
    white = rgb(1, 1, 1),
    line = rgb(0.84, 0.81, 0.9);
  const text = (
    input: string,
    x: number,
    y: number,
    size: number,
    font = regular,
    color = ink,
    right = false,
    width = 483,
  ) => {
    let value = pdfText(input);
    const fit = (v: string) => font.widthOfTextAtSize(v, size);
    size = Math.max(9, Math.min(size, (size * width) / fit(value)));
    if (fit(value) > width) {
      while (value && fit(`${value}...`) > width) value = value.slice(0, -1);
      value += "...";
    }
    page.drawText(value, {
      x: right ? x - fit(value) : x,
      y,
      size,
      font,
      color,
    });
  };
  const rule = (y: number, dashed = false) =>
    page.drawLine({
      start: { x: 56, y },
      end: { x: 539, y },
      thickness: 1,
      color: line,
      dashArray: dashed ? [4, 4] : undefined,
    });
  const row = (key: string, value: string, y: number) => {
    text(key, 56, y, 12, regular, muted);
    text(value, 539, y, 12, bold, ink, true, 302);
  };
  page.drawRectangle({ x: 0, y: 706, width: 595, height: 136, color: ink });
  text("IEEE SAHRDAYA  /  STUDENT BRANCH", 56, 789, 11, bold, pale);
  text("Payment receipt", 56, 739, 31, bold, white);
  const status = full ? "REFUNDED" : refunded ? "PARTIAL REFUND" : "PAID";
  const statusWidth = bold.widthOfTextAtSize(status, 11);
  page.drawRectangle({
    x: 499 - statusWidth,
    y: 735,
    width: 40 + statusWidth,
    height: 28,
    color: pale,
  });
  text(status, 519, 745, 11, bold, violet, true);
  text("EVENT", 56, 659, 10, bold, violet);
  text(event?.title || "Event registration", 56, 627, 22, bold);
  text(event?.venue || "", 56, 604, 12, regular, muted);
  text("RECEIVED FROM", 56, 578, 10, bold, violet);
  text(r.user_name || "Participant", 56, 549, 18, bold);
  text(r.user_email || "", 56, 527, 12, regular, muted);
  rule(497);
  row("Payment date", formatDate(paidAt(r)), 465);
  row("Registration ID", r.id || "-", 435);
  row("Ticket ID", r.ticket_id || "-", 405);
  row("Receipt number", receiptNumber(r.id), 375);
  rule(341, true);
  text(parseJsonObject(r.payment_data).manualConfirmation ? "PAYMENT DETAILS  /  MANUALLY CONFIRMED" : "PAYMENT DETAILS", 56, 306, 10, bold, violet);
  row("Registration fee", `INR ${money(base)}`, 286);
  if (fee) receiptExtras(r, base, total).forEach(([label, n], i) =>
    row(label, `INR ${money(n)}`, 266 - i * 20),
  );
  page.drawRectangle({ x: 42, y: 144, width: 511, height: 69, color: pale });
  text(
    full || refunded ? "Original payment" : "Total paid",
    56,
    173,
    16,
    bold,
    violet,
  );
  text(`INR ${money(total)}`, 539, 171, 21, bold, ink, true, 295);
  if (refunded) row("Refunded", `INR ${money(refunded)}`, 118);
  rule(103);
  text("IEEE Sahrdaya Student Branch", 56, 74, 11, bold);
  text(
    "Computer-generated receipt. No signature required.",
    56,
    55,
    10,
    regular,
    muted,
  );
  text("1 / 1", 539, 55, 10, regular, muted, true);
  return Buffer.from(await doc.save());
}

export async function receiptAttachment(
  registration: TicketRegistration,
  event: TicketEvent | null,
): Promise<ReceiptAttachment> {
  const content = await receiptPdf(registration, event);
  return {
    filename: `Receipt_${String(registration.id).toUpperCase()}.pdf`,
    content,
    contentType: "application/pdf",
  };
}
