/**
 * Render one outbox row into a message.
 *
 * Each kind reads exactly the rows it needs and refuses an intent that is no
 * longer valid — a ticket for a cancelled event, a receipt for an unpaid
 * registration, a certificate that was revoked or superseded. Those refusals are
 * permanent: the worker records them once and never retries, because the state
 * they describe will not come back.
 */

import { readFile } from "node:fs/promises";
import { festivalEntryPng } from "@/server/festival/entry-qr.server";
import { festivalPassEmail } from "./templates/infinia";
import { query } from "@/lib/db.server";
import { htmlEscape, siteUrl } from "./templates/shared";
import { certificateEmail } from "./templates/certificate";
import { receiptAttachment, receiptEmail } from "./templates/receipt";
import { ticketEmail } from "./templates/ticket";
import { PermanentMailError, type OutboxRow, type RenderedMail } from "./types";
import type { TicketEvent, TicketRegistration } from "./templates/ticket";

interface RegistrationEventRow extends TicketRegistration {
	festival: string | null;
	workshop: string | null;
	registration_status: string | null;
	event_title: string | null;
	event_date: string | null;
 event_time_tbc:number;
 event_check_in_enabled:number;
	event_venue: string | null;
	event_requirements: string | null;
	event_end_date: string | null;
	event_status: string | null;
	event_is_deleted: number | null;
	event_id: string | null;
}

const REGISTRATION_SELECT = `
	SELECT f.id festival, s.title workshop, r.id, r.user_name, r.user_email, r.ticket_id, r.final_fee_paise,
	       r.payment_status, r.payment_data, r.registration_status,
	       e.id AS event_id, e.title AS event_title, e.date AS event_date, e.time_tbc AS event_time_tbc, e.check_in_enabled AS event_check_in_enabled,
	       e.venue AS event_venue, e.requirements AS event_requirements,
	       e.end_date AS event_end_date, e.status AS event_status,
	       e.is_deleted AS event_is_deleted
	  FROM registrations r
	  LEFT JOIN events e ON e.id = r.event_id
      LEFT JOIN festival_editions f ON f.event_id=r.event_id
      LEFT JOIN festival_assignments a ON a.registration_id=r.id
      LEFT JOIN event_sessions s ON s.id=a.session_id AND s.event_id=r.event_id
	 WHERE r.id = ?`;

function toEvent(row: RegistrationEventRow): TicketEvent | null {
	if (!row.event_id) return null;
	return {
		title: row.event_title,
		date: row.event_date,
  timeTbc:row.event_time_tbc===1,
  qrEnabled:row.event_check_in_enabled===1,
		venue: row.event_venue,
		requirements: row.event_requirements,
	};
}

function toRegistration(row: RegistrationEventRow): TicketRegistration {
	return {
		id: row.id,
		user_name: row.user_name,
		user_email: row.user_email,
		ticket_id: row.ticket_id,
		final_fee_paise: row.final_fee_paise,
		payment_status: row.payment_status,
		payment_data: row.payment_data,
	};
}

function eventIsTerminal(row: RegistrationEventRow): boolean {
	if (!row.event_id || row.event_is_deleted === 1) return true;
	if (row.event_status === "cancelled" || row.event_status === "completed") return true;
	const end = Date.parse(row.event_end_date ?? "");
	return Number.isFinite(end) && end <= Date.now();
}

async function loadRegistration(registrationId: string | null): Promise<RegistrationEventRow> {
	if (!registrationId) {
		throw new PermanentMailError("REGISTRATION_MISSING", "The queued email has no registration");
	}
	const result = await query<RegistrationEventRow>(REGISTRATION_SELECT, [registrationId]);
	const row = result.rows[0];
	if (!row) {
		throw new PermanentMailError("REGISTRATION_MISSING", "Registration no longer exists");
	}
	return row;
}

async function renderTicket(row: RegistrationEventRow): Promise<RenderedMail> {
	if ((row.registration_status ?? "") !== "confirmed" || !row.ticket_id) {
		throw new PermanentMailError(
			"NOTIFICATION_NO_LONGER_ELIGIBLE",
			"The ticket email is no longer valid for the current registration state",
		);
	}
	if (eventIsTerminal(row)) {
		throw new PermanentMailError(
			"NOTIFICATION_NO_LONGER_ELIGIBLE",
			"The event is cancelled, completed, deleted or already over",
		);
	}
	if (row.festival === "infinia-3") {
        const art = "media/infinia/pass-header.png";
        const cover = await readFile(`build/client/${art}`).catch(()=>readFile(`public/${art}`));
        const attachments: RenderedMail["attachments"] = [{cid:"infinia-art@ieeesahrdaya.com",filename:"infinia.png",contentType:"image/png",content:cover}];
        const qr = row.event_check_in_enabled===1 && row.event_status==="published";
        if(qr) attachments.push({cid:"infinia-entry@ieeesahrdaya.com",filename:"entry.png",contentType:"image/png",content:await festivalEntryPng(`${siteUrl()}/ticket/${encodeURIComponent(row.ticket_id)}`)});
        const receipt = row.payment_status==="paid" && Number(row.final_fee_paise)>0;
        if(receipt) attachments.push(await receiptAttachment(toRegistration(row),toEvent(row)));
        return {template:festivalPassEmail(row,row.workshop??"",row.event_venue??"",qr,receipt),attachments};
    }
    return { template: ticketEmail(toRegistration(row), toEvent(row)), attachments: [] };
}

async function renderReceipt(row: RegistrationEventRow): Promise<RenderedMail> {
	const paymentStatus = row.payment_status ?? "";
	if (paymentStatus !== "paid" && paymentStatus !== "refunded") {
		throw new PermanentMailError(
			"NOTIFICATION_NO_LONGER_ELIGIBLE",
			"The receipt email is only valid for a paid or refunded registration",
		);
	}
	if (Number(row.final_fee_paise ?? 0) <= 0 || !row.ticket_id) {
		throw new PermanentMailError(
			"NOTIFICATION_NO_LONGER_ELIGIBLE",
			"The receipt email requires a paid fee and a ticket",
		);
	}
	const registration = toRegistration(row);
	const event = toEvent(row);
	return {
		template: receiptEmail(registration, event),
		attachments: [await receiptAttachment(registration, event)],
	};
}

interface CertificateEmailRowDb {
	id: string;
	status: string | null;
	recipient_name_snapshot: string | null;
	recipient_email_snapshot: string | null;
	event_title_snapshot: string | null;
	certificate_type: string | null;
	credential_id: string | null;
	verification_token: string | null;
	issued_at: string | null;
	email_subject: string | null;
	email_text: string | null;
}

async function renderCertificate(certificateId: string | null): Promise<RenderedMail> {
	if (!certificateId) {
		throw new PermanentMailError("CERTIFICATE_MISSING", "The queued email has no certificate");
	}
	const result = await query<CertificateEmailRowDb>(
		`SELECT c.id, c.status, c.recipient_name_snapshot, c.recipient_email_snapshot,
		        c.event_title_snapshot, c.certificate_type, c.credential_id,
		        c.verification_token, c.issued_at,
		        t.email_subject, t.email_text
		   FROM certificates c
		   JOIN certificate_templates t ON t.id = c.template_id
		  WHERE c.id = ?`,
		[certificateId],
	);
	const row = result.rows[0];
	if (!row) {
		throw new PermanentMailError("CERTIFICATE_MISSING", "Certificate no longer exists");
	}
	if ((row.status ?? "") !== "active") {
		throw new PermanentMailError(
			"NOTIFICATION_NO_LONGER_ELIGIBLE",
			"The certificate is revoked or superseded",
		);
	}
	return {
		template: certificateEmail(
			{
				recipient_name_snapshot: row.recipient_name_snapshot,
				event_title_snapshot: row.event_title_snapshot,
				certificate_type: row.certificate_type,
				credential_id: row.credential_id,
				verification_token: row.verification_token,
				issued_at: row.issued_at,
			},
			{ email_subject: row.email_subject, email_text: row.email_text },
		),
		attachments: [],
	};
}

async function renderEventCancellation(eventId: string | null | undefined): Promise<RenderedMail> {
	const event = await query<{ title: string; status: string }>("SELECT title, status FROM events WHERE id = ?", [eventId ?? ""]);
	const row = event.rows[0];
	if (!row || row.status !== "cancelled") {
		throw new PermanentMailError("EVENT_NOT_CANCELLED", "The event is no longer cancelled");
	}
	const title = row.title.replace(/[\r\n]+/g, " ").trim();
	const subject = `${title} has been cancelled`;
	const message = "Your place or waitlist offer has been released. If you already paid, please keep your payment reference and contact the event organizer for the refund review.";
	const help = `${siteUrl()}/contact`;
 return {template:{subject,text:`IEEE Sahrdaya\n${subject}\n\n${message}\n\nContact the branch: ${help}`,html:`<div style="font:16px/1.6 Arial;color:#0c1522;max-width:540px;margin:auto;border-top:6px solid #00629b;padding:24px"><strong>IEEE Sahrdaya</strong><h1 style="font-size:24px">${htmlEscape(subject)}</h1><p>${htmlEscape(message)}</p><a style="color:#00629b" href="${htmlEscape(help)}">Contact the branch</a></div>`},attachments:[]};
}

export async function renderOutboxRow(row: OutboxRow): Promise<RenderedMail> {
	if (row.kind === "announcement") {
		// A cancellation or changed address between approval and dispatch must win.
		const message = (await query<{subject:string;body:string}>(`SELECT a.subject,a.body FROM announcements a
			WHERE a.id=? AND ((a.audience='members' AND EXISTS(SELECT 1 FROM users WHERE lower(trim(email))=? AND email_verified=1 AND google_sub IS NOT NULL))
			OR EXISTS(SELECT 1 FROM registrations r JOIN events e ON e.id=r.event_id WHERE r.id=? AND r.event_id=a.event_id AND lower(trim(r.user_email))=?
			AND e.is_deleted=0 AND e.status IN ('published','completed') AND r.registration_status='confirmed'
			AND (a.audience='confirmed' OR (a.audience='present' AND r.checked_in=1) OR (a.audience='expected' AND r.checked_in=0))))`,
			[row.announcement_id ?? null,row.recipient,row.registration_id,row.recipient])).rows[0];
		if (!message) throw new PermanentMailError("AUDIENCE_CHANGED", "Recipient is no longer eligible for this announcement.");
		return {template:{subject:message.subject,text:message.body,html:`<p>${htmlEscape(message.body).replaceAll("\n","<br>")}</p>`},attachments:[]};
	}
	if (row.kind === "event_cancelled") return renderEventCancellation(row.event_id);
	if (row.kind === "certificate") return renderCertificate(row.certificate_id);
	const registration = await loadRegistration(row.registration_id);
	if (row.kind === "ticket") return renderTicket(registration);
	if (row.kind === "receipt") return renderReceipt(registration);
	throw new PermanentMailError("UNKNOWN_KIND", `Unknown notification kind: ${row.kind}`);
}
