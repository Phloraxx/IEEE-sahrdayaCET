import { FestivalTicket } from "./FestivalTicket";
import { GateView } from './GateView';
import { TicketScene } from '@/features/my-events/ticket-scene';
import '@/features/my-events/wallet.css';
import './journey.css';
import { useState } from "react";
import { Link } from "react-router";
import { motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,

  Mail,
  MessageCircle,
  Phone,
  ReceiptText,
  Video,
} from "lucide-react";

import type { TicketPageData as PublicTicketData } from "@/server/registration/attendee-surfaces";
import type { getJoinDetails } from "@/server/registration/attendee-surfaces";
import { formatEventTime, formatDateShort } from "@/lib/dates";
import { MOTION_DURATION, MOTION_EASE } from "@/lib/motion";
import { getTicketCheckInState, type TicketCheckInState } from "@/lib/event-lifecycle";
import { getTicketStatusInfo } from "@/lib/ticketStatus";
import { BRANCH_SOCIAL_LINKS } from "@/lib/social-links";

interface PageProps {
  festival: boolean;
  track?: string;
  /** Server-resolved ticket, join links and whether loading them failed. */
  ticketData: PublicTicketData;
  joinDetails: Awaited<ReturnType<typeof getJoinDetails>> | null;
  joinError: boolean;
}

const INACTIVE_CHECK_IN_COPY: Record<Exclude<TicketCheckInState, "eligible">, { title: string; description: string }> = {
  cancelled: {
    title: "This ticket was cancelled.",
    description: "The registration is no longer valid for event entry.",
  },
  past: {
    title: "This event has ended.",
    description: "This historical ticket remains available, but check-in is closed.",
  },
  unpublished: {
    title: "Check-in is unavailable for this event.",
    description: "This event is not currently available for check-in.",
  },
  unconfirmed: {
    title: "This registration is not confirmed.",
    description: "The check-in code becomes available after registration is confirmed.",
  },
  disabled: {
    title: "Check-in is not open for this event.",
    description: "The organiser has paused or disabled QR check-in.",
  },
};

export default function TicketPage({ festival, track, ticketData, joinDetails, joinError }: PageProps) {
  const [qrError, setQrError] = useState(false);
  const [qrAttempt, setQrAttempt] = useState(0);
  const [qrSaved, setQrSaved] = useState(false);
  const reduceMotion = Boolean(useReducedMotion());

  const checkInState = getTicketCheckInState(ticketData?.ticket?.registrationStatus, ticketData?.event);
  const showQr = checkInState === "eligible" || checkInState === "disabled";
  const isPast = checkInState === "past";
  const ticketStateLabel: Record<TicketCheckInState, string> = { eligible: "Ready", cancelled: "Cancelled", past: "History", unpublished: "Unavailable", unconfirmed: "Pending", disabled: "Paused" };
  const privateAccessLoading = false;
  const privateAccessError = joinError;

  const handleDownloadQR = () => {
    if (!showQr || !ticketData.ticket) return;

    const anchor = document.createElement("a");
    anchor.href = `/ticket/${ticketData.ticket.id}/qr.png`;
    anchor.download = "event-pass.png";
    anchor.click();
    setQrSaved(true);
    window.setTimeout(() => setQrSaved(false), 1800);
  };

  if (!ticketData?.found || !ticketData.ticket) {
    return (
      <div className="grid min-h-dvh place-items-center bg-white px-5 text-[#111315]">
        <div className="w-full max-w-lg border-y border-black/15 py-10 text-center">
          <AlertCircle className="mx-auto h-9 w-9 text-rose-600" />
          <h1 className="mt-5 text-4xl font-semibold tracking-[-0.055em]">Ticket not found</h1>
          <p className="mt-3 text-sm leading-6 text-black/58">This ticket doesn&apos;t exist or is no longer available.</p>
          <Link viewTransition to="/events" className="mt-7 inline-flex font-bold text-[#00629B]">Browse events</Link>
        </div>
      </div>
    );
  }

  const { ticket, event, registration } = ticketData;
  const status = registration
    ? getTicketStatusInfo(registration.registrationStatus || registration.paymentStatus, isPast)
    : getTicketStatusInfo(ticket.registrationStatus || ticket.paymentStatus, isPast);
  const iconMap: Record<string, React.ElementType> = { CheckCircle2, Clock, AlertCircle };
  const StatusIcon = iconMap[status.iconName] || AlertCircle;
  const isPaid = ticket.paymentStatus === "paid" || registration?.paymentStatus === "paid";

  const online = Boolean(joinDetails?.virtualJoinUrl) || /^online$/i.test(event?.venue?.trim() || "");
  const hub = (
        <section data-testid="ticket-attendee-hub" className="mt-10 border-y border-black/12 py-9">
          <div className="max-w-2xl"><p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#00629B]">Your event hub</p><h2 className="mt-3 text-3xl font-semibold tracking-[-0.05em]">{online ? "Join online" : "Plan your visit."}</h2><p className="mt-3 text-sm leading-6 text-black/58">{online ? "Find the joining details and organiser contacts below." : "Check what to bring and how to reach your organisers."}</p></div>
          <div className="mt-8 grid gap-px bg-black/12 md:grid-cols-2">
            {(!!event?.requirements?.length || event?.attendeeNote) && (<div className="bg-white p-6 sm:p-7"><p className="text-[9px] font-bold uppercase tracking-[0.18em] text-black/58">Before the event</p>{event?.requirements?.length ? <ol className="mt-5 space-y-3">{event.requirements.map((item, index) => <li key={`${index}-${item}`} className="flex gap-3 text-sm leading-6 text-black/65"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-black/15 text-[9px] font-bold text-black/58">{index + 1}</span><span>{item}</span></li>)}</ol> : null}{event?.attendeeNote && <p className="mt-5 border-l-2 border-[#00629B] pl-4 text-sm leading-6 text-black/58">{event.attendeeNote}</p>}</div>)}
            {(!festival || privateAccessLoading || privateAccessError || joinDetails?.whatsappGroupUrl || joinDetails?.virtualJoinUrl || joinDetails?.joinInstructions || event?.externalLink) && (<div className="bg-white p-6 sm:p-7"><p className="text-[9px] font-bold uppercase tracking-[0.18em] text-black/58">Participant links</p><div className="mt-5 space-y-3">{privateAccessLoading && <p className="text-sm text-black/58">Loading attendee-only links…</p>}{joinDetails?.whatsappGroupUrl && <a href={joinDetails.whatsappGroupUrl} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-between gap-3 border-b border-black/12 py-2 text-sm font-bold text-[#00629B]"><span className="inline-flex items-center gap-2"><MessageCircle className="h-4 w-4" /> WhatsApp group</span>{!festival && <ExternalLink className="h-4 w-4" />}</a>}{joinDetails?.virtualJoinUrl && <a href={joinDetails.virtualJoinUrl} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-between gap-3 border-b border-black/12 py-2 text-sm font-bold text-[#00629B]"><span className="inline-flex items-center gap-2"><Video className="h-4 w-4" /> Join online</span>{!festival && <ExternalLink className="h-4 w-4" />}</a>}{event?.externalLink && <a href={event.externalLink} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-between gap-3 border-b border-black/12 py-2 text-sm font-bold text-black/60 hover:text-[#00629B]"><span>Event resource</span>{!festival && <ExternalLink className="h-4 w-4" />}</a>}{joinDetails?.joinInstructions && <p className="rounded-sm bg-black/[0.035] px-3 py-3 text-sm leading-6 text-black/58">{joinDetails.joinInstructions}</p>}{privateAccessError && <p className="text-xs leading-5 text-amber-700">Attendee-only links could not be loaded. Your ticket and QR are still valid.</p>}{!ticketData.isOwner && !event?.externalLink && <p className="text-sm leading-6 text-black/58">Private participant links are visible only when the ticket holder is signed in.</p>}{ticketData.isOwner && !privateAccessLoading && !privateAccessError && !joinDetails?.whatsappGroupUrl && !joinDetails?.virtualJoinUrl && !joinDetails?.joinInstructions && !event?.externalLink && <p className="text-sm leading-6 text-black/58">No participant links have been added yet.</p>}</div></div>)}
            {(!festival || joinDetails?.contactEmail || joinDetails?.contactPhone) && (<div className="bg-white p-6 sm:p-7"><p className="text-[9px] font-bold uppercase tracking-[0.18em] text-black/58">Need help?</p><div className="mt-5 space-y-3">{joinDetails?.contactEmail && <a href={`mailto:${joinDetails.contactEmail}`} className="flex min-h-11 items-center gap-2 border-b border-black/12 py-2 text-sm font-bold text-black/60 hover:text-[#00629B]"><Mail className="h-4 w-4" /> {joinDetails.contactEmail}</a>}{joinDetails?.contactPhone && <a href={`tel:${joinDetails.contactPhone}`} className="flex min-h-11 items-center gap-2 border-b border-black/12 py-2 text-sm font-bold text-black/60 hover:text-[#00629B]"><Phone className="h-4 w-4" /> {joinDetails.contactPhone}</a>}{ticketData.isOwner && !privateAccessLoading && !privateAccessError && !joinDetails?.contactEmail && !joinDetails?.contactPhone && <p className="text-sm leading-6 text-black/58">No event-specific contact has been listed. Use the branch links below if you need assistance.</p>}{!ticketData.isOwner && <p className="text-sm leading-6 text-black/58">Event contact details are available when the ticket holder is signed in.</p>}</div></div>)}
            {!festival && (<div className="bg-white p-6 sm:p-7"><p className="text-[9px] font-bold uppercase tracking-[0.18em] text-black/58">Stay connected</p><div className="mt-5 space-y-3">{BRANCH_SOCIAL_LINKS.map((social) => <a key={social.label} href={social.href} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-between gap-3 border-b border-black/12 py-2 text-sm font-bold text-black/60 hover:text-[#00629B]"><span>{social.label}</span>{!festival && <ExternalLink className="h-4 w-4" />}</a>)}</div></div>)}
          </div>
        </section>
  );
  if (festival) return <FestivalTicket data={ticketData} track={track} state={checkInState} message={checkInState === 'eligible' ? undefined : INACTIVE_CHECK_IN_COPY[checkInState].title}>{hub}</FestivalTicket>;

  return (
    <div className="min-h-dvh journey-paper selection:bg-[#00629B] selection:text-white">
      <header className="border-b border-black/12">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between px-5 py-5 sm:px-8">
          <Link viewTransition to="/" className="text-[10px] font-black uppercase tracking-[0.22em]">IEEE Sahrdaya</Link>
          <span className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#00629B]">Ticket: {ticketStateLabel[checkInState]}</span>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] px-5 pb-20 pt-8 sm:px-8 sm:pt-12">
        <Link viewTransition to="/events" className="group inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.17em] text-black/58 hover:text-[#00629B]"><ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" /> Events</Link>

        <motion.article
          initial={false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduceMotion ? 0 : MOTION_DURATION.reveal, ease: MOTION_EASE }}
          className="journey-sheet mt-5 lg:grid lg:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]"
        >
          <section data-festival={festival} className="journey-face flex flex-col justify-between p-5 text-white sm:p-10 lg:min-h-[510px] lg:p-12">
            <TicketScene festival={festival}/>
            <div className="flex items-start justify-between gap-5">
              <div className="inline-flex items-center gap-2 text-[9px] font-bold uppercase tracking-[0.18em] text-white/90"><StatusIcon className="h-4 w-4" /> {status.text}</div>
              <div className="flex gap-3 text-[9px] font-bold uppercase tracking-[0.16em] text-white/90">
                {isPaid && <span>Paid</span>}
                {isPast && <span>Past event</span>}
              </div>
            </div>

            <div className="py-5 sm:py-14">
              <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-sky-300">Event pass</p>
              <div className="mt-4 overflow-hidden pb-1">
                <motion.h1
                  initial={false}
                  animate={{ y: 0 }}
                  transition={{ duration: reduceMotion ? 0 : MOTION_DURATION.reveal, ease: MOTION_EASE, delay: reduceMotion ? 0 : 0.1 }}
                  className="max-w-3xl text-4xl font-semibold leading-[0.94] tracking-[-0.06em] sm:text-5xl lg:text-6xl"
                >{event?.title || "Event ticket"}</motion.h1>
              </div>
              <div className="relative mt-5 grid grid-cols-2 gap-4 border-t border-white/30 pt-4 text-sm sm:max-w-2xl">
                <motion.span
                  aria-hidden="true"
                  initial={reduceMotion ? false : { scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: reduceMotion ? 0 : MOTION_DURATION.reveal, ease: MOTION_EASE, delay: reduceMotion ? 0 : 0.18 }}
                  className="absolute inset-x-0 -top-px h-px origin-left bg-white/45"
                />
                <div><p className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/70">When</p><p className="mt-2 font-semibold">{event?.date ? `${formatDateShort(event.date)}${event.timeTbc ? " · Time to be confirmed" : ` · ${formatEventTime(event.date)} IST`}` : "—"}</p></div>
                <div><p className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/70">Venue</p><p className="mt-2 font-semibold leading-snug">{event?.venue || "—"}</p></div>
              </div>
            </div>

            <div className="grid gap-3 border-t border-white/30 pt-4 sm:grid-cols-2">
              <div className="hidden sm:block">
                <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/70">Attendee</p>
                <p className="mt-2 text-xl font-semibold">{registration?.name || "Attendee"}</p>
                {registration?.email && <p className="mt-1 text-xs text-white/75">{registration.email}</p>}
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/70">Ticket ID</p>
                <p className="mt-2 break-all font-mono text-xs font-bold text-white/85">{ticket.id}</p>
                {registration && <p className="mt-2 text-[10px] text-white/70">Registered {formatDateShort(registration.registrationDate)}</p>}
              </div>
            </div>
          </section>

          {showQr ? (
            <aside data-testid="ticket-check-in-panel" data-check-in-state={checkInState} className="journey-stub flex flex-col items-center justify-center bg-white p-5 text-center sm:p-8">
              <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#00629B]">Check-in code</p>
              <div className="mt-3 w-full max-w-[248px] bg-white p-2">
                {!qrError ? (
                  <img key={qrAttempt} src={`/ticket/${encodeURIComponent(ticket.id)}/qr.png`} width="420" height="420" onError={()=>setQrError(true)} ref={node=>{if(node?.complete && !node.naturalWidth) setQrError(true)}} alt="Event ticket QR code" className="h-auto w-full" />
                ) : <div role="alert" className="py-5 text-sm text-slate-700"><p>The QR code could not load. Show your ticket ID to check-in staff if needed.</p><button type="button" onClick={()=>{setQrError(false);setQrAttempt(value=>value+1)}} className="min-h-11 font-semibold text-ieee-blue">Retry QR code</button></div>}
              </div>
              <h2 className="mt-6 text-2xl font-semibold tracking-[-0.04em]">{registration?.checkedIn ? "Already checked in" : checkInState === "disabled" ? "Check-in is not open" : online ? "Your ticket" : "Show this at check-in."}</h2>
              <p className="mt-2 max-w-xs text-sm leading-6 text-black/58">Keep the code private. Download only on your own device and delete it after the event.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-3">{!qrError && <GateView id={ticket.id}/>}
              <motion.button
                type="button"
                onClick={handleDownloadQR}
                disabled={qrError}
                whileTap={reduceMotion ? undefined : { scale: 0.97 }}
                className="inline-flex min-w-24 items-center justify-center gap-2 border-y border-[#00629B] py-3 text-sm font-bold text-[#00629B] disabled:opacity-40"
              >
                {qrSaved ? <><CheckCircle2 className="h-4 w-4" /> Download requested</> : <><Download className="h-4 w-4" /> Save QR</>}
              </motion.button></div>
            </aside>
          ) : (
            <aside data-testid="ticket-check-in-panel" data-check-in-state={checkInState} className="journey-stub flex flex-col items-center justify-center bg-white p-5 text-center sm:p-8">
              <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-black/58">Check-in unavailable</p>
              <h2 className="mt-6 max-w-sm text-2xl font-semibold tracking-[-0.04em]">{INACTIVE_CHECK_IN_COPY[checkInState].title}</h2>
              <p className="mt-3 max-w-xs text-sm leading-6 text-black/58">{INACTIVE_CHECK_IN_COPY[checkInState].description}</p>
            </aside>
          )}
        </motion.article>

        {hub}

        <div className="mt-7 flex flex-wrap items-center justify-between gap-5 border-b border-black/12 pb-7">
          <p className="text-xs text-black/58">One ticket, tied to your registration.</p>
          <div className="flex flex-wrap gap-5">
            <button type="button" className="text-sm font-bold text-ieee-blue" onClick={()=>window.print()}>Print ticket</button>
            {isPaid && registration && <a href={`/registrations/${registration.id}/receipt.pdf`} download className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-black/58 hover:text-[#00629B]"><ReceiptText className="h-4 w-4" /> Payment receipt</a>}
            {event?.slug && !event.isArchived && (event.status === "published" || event.status === "completed") && <a href={`/events/${event.slug}/calendar.ics`} className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-black/58 hover:text-[#00629B]"><CalendarPlus className="h-4 w-4" /> Add to calendar</a>}
            <Link viewTransition to="/my-events" className="inline-flex min-h-11 items-center text-sm font-bold text-[#00629B]">My Events</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
