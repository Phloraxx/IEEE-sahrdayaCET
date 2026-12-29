import { htmlEscape as esc, siteUrl } from "./shared";
import { paidAmountPaise, type TicketRegistration } from "./ticket";
import type { MailTemplate } from "../policy";

const table =
  'role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"';
const paper = "#f0edf7";
const label =
  "font-size:12px;font-weight:600;letter-spacing:1px;color:#66567e;line-height:19px;text-transform:uppercase";
const value = "font-size:17px;color:#221935;line-height:24px;font-weight:bold";

// The two edge cells match the page, so the perforation works without
// CSS masks, gradients or remote images. Square notches in older Outlook.
const perforation = `<tr><td bgcolor="#ffffff"><table ${table}>
<tr><td width="15" height="30" bgcolor="${paper}" style="border-radius:0 15px 15px 0;font-size:1px">&nbsp;</td>
<td valign="middle"><table ${table}><tr><td style="border-top:2px dashed #cbbfdf;line-height:1px;font-size:1px">&nbsp;</td></tr></table></td>
<td width="15" height="30" bgcolor="${paper}" style="border-radius:15px 0 0 15px;font-size:1px">&nbsp;</td></tr>
</table></td></tr>`;

export function festivalPassEmail(
  r: TicketRegistration,
  workshop: string,
  venue: string,
  qr: boolean,
  receipt: boolean,
): MailTemplate {
  const attendee = r.user_name || "Participant";
  const id = r.ticket_id || "";
  const link = `${siteUrl()}/ticket/${encodeURIComponent(id)}`;
  const date = "16–17 January 2027";
  const total = (paidAmountPaise(r) / 100).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
  });
  const guide = qr
    ? "Show this QR at the entrance. Keep your pass private."
    : "Check My INFINIA for entry details.";
  const payment = receipt ? `Paid ${total} · PDF receipt attached` : "";
  const subject = "Your INFINIA 3.0 pass";
  const text = [
    subject,
    attendee,
    date,
    venue,
    workshop,
    `Pass ID: ${id}`,
    guide,
    link,
    payment,
    `My INFINIA: ${siteUrl()}/my-infinia`,
    "IEEE Sahrdaya Student Branch",
  ]
    .filter(Boolean)
    .join("\n");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${subject}</title>
<style>@media only screen and (max-width:510px){.frame{padding:16px 10px!important}.body{padding:18px 22px!important}.col{display:block!important;width:100%!important;text-align:center}.code{margin:18px auto 0!important}.intro{font-size:26px!important}}</style></head>
<body style="margin:0;background:${paper};font-family:Arial,Helvetica,sans-serif;color:#211932">
<div style="display:none;max-height:0;overflow:hidden">${esc([workshop, date, venue].filter(Boolean).join(" · "))}</div>
<table ${table} bgcolor="${paper}"><tr><td class="frame" align="center" style="padding:32px 14px">
<table ${table} style="max-width:540px;table-layout:fixed;overflow-wrap:anywhere;text-align:left">
<tr><td bgcolor="#100d20" style="border-radius:22px 22px 0 0;color:white"><img width="540" style="width:100%;max-width:540px;display:block;border-radius:22px 22px 0 0" src="cid:infinia-art@ieeesahrdaya.com" alt="INFINIA 3.0"></td></tr>
<tr><td bgcolor="#ffffff" class="body" style="padding:25px 32px 10px">
<div style="${label}">Two-day festival pass</div>
<h1 class="intro" style="font-size:32px;letter-spacing:-1px;line-height:1.18;margin:5px 0 19px">${esc(attendee)}</h1>
<div style="${value}">${date}</div><div style="font-size:15px;line-height:23px;color:#5d526f">${esc(venue)}</div>
${workshop ? `<div style="${label};margin-top:18px">Workshop</div><div style="${value}">${esc(workshop)}</div>` : ""}</td></tr>
${perforation}
<tr><td bgcolor="#ffffff" class="body" style="padding:8px 32px 24px;border-radius:0 0 22px 22px">
<table ${table} style="table-layout:fixed"><tr><td class="col" valign="middle"><div style="${label}">Pass ID</div>
<div style="${value};font: bold 15px/22px 'Courier New',monospace;word-break:break-all">${esc(id)}</div>
<p style="color:#5d526f;font-size:14px;line-height:21px;margin:10px 8px 0 0">${guide}</p></td>
${qr ? '<td width="170" class="col" align="center"><img width="166" height="166" class="code" alt="Entry QR" src="cid:infinia-entry@ieeesahrdaya.com" style="display:block;border-radius:12px;border:1px solid #d7c9ef"></td>' : ""}</tr></table>
<table ${table} style="margin-top:18px"><tr><td align="center" bgcolor="#2a164b" style="border-radius:12px"><a style="display:block;color:white;font-size:16px;font-weight:bold;text-decoration:none;padding:15px" href="${esc(link)}">Open my pass</a></td></tr></table>
${receipt ? `<p style="color:#5d526f;font-size:14px;text-align:center;margin:16px 0 0">${payment}</p>` : ""}</td></tr>
<tr><td align="center" style="font-size:13px;color:#655776;line-height:21px;padding:18px 0">IEEE Sahrdaya Student Branch &nbsp;·&nbsp; <a style="color:#492777;text-decoration:none;font-weight:bold" href="${esc(siteUrl())}/my-infinia">My INFINIA</a></td></tr></table></td></tr></table></body></html>`;
  return { subject, html, text };
}
