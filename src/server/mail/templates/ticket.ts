/** Use the original pass artwork as decoration only. Text, live QR and ticket link stand alone. */
import { normalizeEventRequirements } from "@/lib/event-requirements";
import {
	formatEventParts,
	firstName as firstNameOf,
	htmlEscape,
	parseJsonArray,
	parseJsonObject,
	siteUrl,
} from "./shared";
import type { MailTemplate } from "../policy";

export interface TicketRegistration {
	id: string;
	user_name: string | null;
	user_email: string | null;
	ticket_id: string | null;
	final_fee_paise: number | null;
	payment_status: string | null;
	payment_data: string | null;
}

export interface TicketEvent {
	timeTbc?: boolean;
	qrEnabled?: boolean;
	title: string | null;
	date: string | null;
	venue: string | null;
	requirements: string | null;
}

export function paidAmountPaise(registration: TicketRegistration): number {
	const data = parseJsonObject(registration.payment_data);
	const exact = Number(data.payableAmount);
	if (Number.isFinite(exact) && exact > 0) return Math.round(exact * 100);
	const paise = Number(data.payableAmountPaise);
	if (Number.isFinite(paise) && paise > 0) return Math.round(paise);
	const fee = Number(registration.final_fee_paise ?? 0);
	return Number.isFinite(fee) && fee > 0 ? Math.round(fee) : 0;
}

export function ticketEmail(registration: TicketRegistration, event: TicketEvent | null): MailTemplate {
	const rawName = registration.user_name || "Student";
	const rawTitle = event?.title || "IEEE Sahrdaya event";
	const firstNameRaw = firstNameOf(rawName);
	const firstName = htmlEscape(firstNameRaw);
	const name = htmlEscape(rawName);
	const title = htmlEscape(rawTitle);
	const venueRaw = event?.venue || "TBA";
	const venue = htmlEscape(venueRaw);
	const parts = formatEventParts(event?.date ?? "");
	const time = event?.timeTbc ? 'Time to be confirmed' : parts.time === 'TBA' ? 'TBA' : `${parts.time} IST`;
	const qr = event?.qrEnabled !== false;
	const guidance = qr ? 'Show the QR at check-in. If images are blocked, open your ticket or give the desk your pass ID.' : 'QR check-in is not enabled. Open your ticket for current entry instructions.';
	const ticketIdRaw = registration.ticket_id || "";
	const ticketId = htmlEscape(ticketIdRaw);
	const ticketHref = `${siteUrl()}/ticket/${encodeURIComponent(ticketIdRaw)}`;
	const qrHref = `${ticketHref}/qr.png`;

	const paise = paidAmountPaise(registration);
	const isPaid = paise > 0;
	const entryLabel = isPaid ? `PAID · ₹${(paise / 100).toFixed(2)}` : "FREE ENTRY";
	const requirements = normalizeEventRequirements(parseJsonArray(event?.requirements)).slice(0, 4);
	const requirementsText = requirements.length ? `\n\nBefore the event:\n- ${requirements.join("\n- ")}\nOpen your e-ticket for participant links and the latest attendee information.` : "";
	const orbitalArt = htmlEscape(`${siteUrl()}/media/infinia/mail-orbit.png`);
	const mono = "font-family:Consolas,'Courier New',monospace;font-size:12px;font-weight:bold;letter-spacing:1.1px;line-height:1.5;text-transform:uppercase";
	const table = 'role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"';
	const dateKnown = parts.date !== "TBA";
	const when = dateKnown ? `${parts.date} · ${time}` : "Date to be announced";
	const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>Your ticket for ${title}</title>
<style>
@media only screen and (max-width:520px) {
  .pass-cover {padding:20px 14px 100px!important;background-image:url('${htmlEscape(siteUrl())}/media/infinia/mail-starlight.png'),url('${htmlEscape(siteUrl())}/media/infinia/mail-ridge.png')!important;background-position:top right,bottom right!important;background-size:100% 68px,100% 157px!important}
  .pass-title {font-size:30px!important;letter-spacing:-1.2px!important;max-width:100%!important;margin-top:34px!important}
  .pass-day {font-size:37px!important}
  .pass-date {width:64px!important;font-size:10px!important}
  .pass-data {display:block!important;width:100%!important;text-align:center!important}
  .pass-body {padding:22px 16px!important}
  .pass-code {margin:18px auto 0!important}
  .pass-frame {padding:24px 10px!important}
}
</style></head>
<body style="margin:0;padding:0;background:#f2f1fa;font-family:Arial,Helvetica,sans-serif;color:#19172c">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">Your pass for ${title} is ready. ${qr ? "Keep the QR handy for check-in." : "Open your pass for entry instructions."}</div>
<table ${table} bgcolor="#f2f1fa"><tr><td align="center" class="pass-frame" style="padding:38px 16px">
<table ${table} style="max-width:570px;table-layout:fixed;overflow-wrap:anywhere">
<tr><td style="${mono};color:#55418e;padding:0 0 12px">IEEE Sahrdaya &nbsp;/&nbsp; Event pass</td></tr>
<tr><td><h1 style="font-size:34px;letter-spacing:-1.5px;line-height:1.1;margin:0 0 8px">Your pass is ready.</h1>
<p style="font-size:16px;line-height:1.55;margin:0 0 24px;color:#514d65">${firstName}, you’re on the list. Keep this ticket private.</p></td></tr>
<tr><td>
<table ${table} style="table-layout:fixed;border-spacing:0;border-radius:19px 19px 0 0;overflow:hidden">
<tr><td class="pass-cover" valign="top" bgcolor="#100d20" background="${orbitalArt}" style="padding:30px 24px 88px;background-color:#100d20;background-image:url('${orbitalArt}');background-size:100% 100%;background-repeat:no-repeat;background-position:right bottom;color:#fff;border-radius:19px 0 0 0">
<span style="${mono};color:#decdff">■ &nbsp;${htmlEscape(entryLabel)}</span>
<h2 class="pass-title" style="font-size:42px;font-weight:500;letter-spacing:-2px;line-height:1.07;margin:28px 0 16px;color:#fff;max-width:82%">${title}</h2>
<p style="margin:0 0 5px;line-height:1.5;font-size:14px;color:#fff">${htmlEscape(when)}</p>
<p style="margin:0;font-size:14px;line-height:1.5;color:#e7dcff">${venue}</p></td>
<td class="pass-date" width="98" align="center" bgcolor="#1a172e" style="${mono};width:98px;letter-spacing:1px;color:#f6f0ff;border-left:2px dashed #6d6587;border-radius:0 19px 0 0">
${dateKnown ? `${parts.weekday.slice(0,3)}<div class="pass-day" style="font:500 56px/1.1 Arial,sans-serif;letter-spacing:-3px;margin:7px 0">${parts.day}</div>${parts.month}<br>${parts.year}` : 'Date<br>TBA'}
</td></tr></table>
</td></tr>
<tr><td class="pass-body" bgcolor="#ffffff" style="padding:26px;border-radius:0 0 19px 19px;border-bottom:2px solid #dfdce9">
<table ${table} style="table-layout:fixed"><tr>
<td class="pass-data" valign="middle">
<div style="${mono};color:#665986">Issued to</div><p style="font-size:21px;letter-spacing:-.6px;font-weight:bold;margin:3px 0 18px">${name}</p>
<div style="${mono};color:#665986">Pass ID</div><p style="margin:4px 0 0;font:600 14px/1.5 Consolas,monospace;word-break:break-all">${ticketId}</p>
</td>
${qr ? `<td class="pass-data" width="192" align="center"><img class="pass-code" src="${htmlEscape(qrHref)}" alt="Ticket QR code" width="176" height="176" style="display:block;background:#fff;width:176px;height:176px;border:0"></td>` : ''}
</tr></table>
<p style="font-size:14px;line-height:1.55;color:#514d65;border-top:1px dashed #cac4dc;margin:20px 0 18px;padding-top:17px">${htmlEscape(guidance)}</p>
<table ${table}><tr><td align="center" bgcolor="#d6c3ff" style="border-radius:10px"><a href="${htmlEscape(ticketHref)}" style="display:block;font-size:16px;font-weight:700;text-decoration:none;color:#1b1236;padding:16px 8px">Open e-ticket &nbsp;↗</a></td></tr></table>
</td></tr>
${requirements.length ? `<tr><td style="padding:26px 4px 0"><h2 style="margin:0 0 10px;font-size:18px">Before the event</h2><ul style="margin:0;padding-left:20px;font-size:15px;line-height:1.6;color:#514d65">${requirements.map(item=>`<li>${htmlEscape(item)}</li>`).join('')}</ul></td></tr>`:''}
<tr><td style="padding:24px 4px 0;font-size:13px;line-height:1.6;color:#645d79">IEEE Sahrdaya Student Branch &nbsp;·&nbsp; <a href="${htmlEscape(siteUrl())}/my-events" style="color:#523495">My Events</a></td></tr>
</table></td></tr></table></body></html>`;

	return {
		subject: `Your Ticket for ${rawTitle}`,
		html,
		text:
			"IEEE SAHRDAYA STUDENT BRANCH\n\nYour pass is ready.\n" +
			`${firstNameRaw}, you're registered.\n\nEvent: ${rawTitle}\nDate: ${parts.date}\nTime: ${time}\n` +
			`Venue: ${venueRaw}\nIssued to: ${rawName}\nEntry: ${entryLabel}\nPass ID: ${ticketIdRaw}\n\n` +
			`Open e-ticket: ${ticketHref}${requirementsText}\n\n` +
			`${guidance} Please keep this email private.\n\n` +
			"IEEE Sahrdaya Student Branch\nAdvancing Technology for Humanity",
	};
}
