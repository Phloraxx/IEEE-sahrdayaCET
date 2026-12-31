import { displaySettings } from "./display.server";
import { participantTrack } from "./edition.server";
import { registrationSessionState } from "@/server/attendance/service";
import { query } from "@/lib/db.server";
import { edition, festivalAction, type Participant } from "@/lib/festival";
import { ticketQrState } from "@/server/public/ticket-qr.server";
import { campaign } from "@/server/public/festival.server";
import { getEdition, tracks, readyTrack } from "./edition.server";
import {
  getMyRegistration,
  toMyEventRegistration,
} from "@/server/registration/status";

export async function account(user?: string, now = Date.now()) {
  const c = await campaign(now);
  const e = await getEdition();
  const participant: Participant = {};
  const event = c.eventId;
  const r =
    user && event
      ? toMyEventRegistration(await getMyRegistration(event, user))
      : null;
  const payment = r?.found
    ? (
        await query<{
          provider: string;
          lastCheck: string;
          reference: string;
          session: string;
          expires: string;
        }>(
          `SELECT json_extract(payment_data,'$.providerStatus') provider,json_extract(payment_data,'$.paymentId') session,json_extract(payment_data,'$.expiresAt') expires,json_extract(payment_data,'$.providerPolledAt') lastCheck,payment_ticket_id reference FROM registrations WHERE id=? AND user_id=?`,
          [r.registrationId, user],
        )
      ).rows[0]
    : null;
  const valid = !!(
    r?.found &&
    r.registrationStatus === "confirmed" &&
    ["paid", "not_required"].includes(r.paymentStatus) &&
    r.ticketId &&
    !r.manualReview
  );
  const qrState = valid ? await ticketQrState(r!.ticketId, now) : null;
  const certificate = valid
    ? (
        await query<{ verification_token: string }>(
          `SELECT verification_token FROM certificates WHERE registration_id=? AND status='active' ORDER BY issued_at DESC LIMIT 1`,
          [r!.registrationId],
        )
      ).rows[0]?.verification_token
    : null;
  const wait =
    user && event
      ? (
          await query<{ status: string; offer_expires_at: string }>(
            `SELECT status,offer_expires_at FROM event_waitlist WHERE user_id=? AND event_id=? AND status IN ('offered','waiting')`,
            [user, event],
          )
        ).rows[0]
      : null;
  if (user && event) {
    participant.admitted = valid;
    participant.qrUnavailable = qrState !== "eligible";
    participant.certificate = Boolean(certificate);
    participant.uncertain = !!(
      r?.manualReview ||
      (r?.paymentRequired &&
        (e?.checkout_pause ||
          payment?.session ||
          payment?.provider !== "not_initialized"))
    );
    participant.pending = !!r?.paymentRequired;
    participant.invalid = !!r?.found && !valid && !r.paymentRequired;
    participant.waiting = wait?.status === "waiting";
    participant.offered =
      wait?.status === "offered" && Date.parse(wait.offer_expires_at) > now;
  }
  const action = festivalAction(c, participant);
  const canExpressInterest = c.open && c.full && !c.waitlist && !r?.found && !wait;
  const interested = !!(user && event && !r?.found && (
    await query("SELECT 1 FROM festival_interest WHERE edition=? AND user_id=?", [edition, user])
  ).rows.length);
  return {
    canExpressInterest,
    interested,
    action: canExpressInterest && interested ? { label: "View my request", href: "/my-infinia" } : action,
    mode: c.mode,
    registration: r?.found ? r.registrationId : null,
    paymentRequired: r?.paymentRequired,
    manualReview: !!r?.manualReview,
    paymentStatus: r?.paymentStatus,
    registrationStatus: r?.registrationStatus,
    receipt: r?.receiptAvailable,
    qrState,
    ticket: valid ? r?.ticketId : null,
    certificate,
    wait: participant.offered ? wait?.offer_expires_at : null,
    waiting: participant.waiting,
    reference: payment?.reference,
    lastCheck: payment?.lastCheck,
    checkoutPaused: Boolean(e?.checkout_pause),
  };
}
export async function personalSchedule(user: string) {
  const details = await account(user);
  const e = await getEdition();
  const list = details.ticket ? (await tracks(edition)).filter(readyTrack) : [];
  const booked = details.ticket
    ? (
        await query<{
          session_id: string | null;
          checked_in: number;
          name: string;
        }>(
          `SELECT a.session_id, r.checked_in, r.user_name AS name
           FROM registrations r LEFT JOIN festival_assignments a ON a.registration_id=r.id
           WHERE r.id=? AND r.user_id=?`,
          [details.registration, user],
        )
      ).rows[0]
    : null;
  const event = details.ticket
    ? (
        await query<{
          title: string;
          time_tbc: number;
          date: string;
          end_date: string;
          venue: string;
          updated_at: string;
        }>(
          `SELECT title,time_tbc,date,end_date,venue,updated_at FROM events WHERE id=? AND status='published' AND is_deleted=0`,
          [e?.event_id],
        )
      ).rows[0]
    : null;
  const credit =
    booked?.session_id && details.registration
      ? await registrationSessionState(booked.session_id, details.registration)
      : null;
  const assigned = list.find((t) => t.session_id === booked?.session_id);
  return {
    ...details,
    name: booked?.name,
    checkedIn: !!booked?.checked_in,
    workshopCredit: !!credit?.present,
    event,
    session: assigned
      ? participantTrack(assigned, (await displaySettings()).timetable)
      : undefined,
  };
}
