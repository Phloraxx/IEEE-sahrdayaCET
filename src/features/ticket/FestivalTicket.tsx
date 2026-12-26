import { Pip } from "@/features/register/Pip";
import { useState, type ReactNode } from "react";
import { Link, useLocation, useNavigationType } from "react-router";
import { motion, useReducedMotion } from "framer-motion";
import { Download, Printer, ReceiptText, Ticket } from "lucide-react";
import type { TicketPageData } from "@/server/registration/attendee-surfaces";
import type { TicketCheckInState } from "@/lib/event-lifecycle";
import { TicketScene } from "@/features/my-events/ticket-scene";
import { StarsBackground } from "@/components/ui/stars-background";
import { GateView } from "./GateView";
import "@fontsource-variable/manrope";
import "@/features/register/flight.css";
import "@/features/my-events/wallet.css";
import "./arrival.css";

export function FestivalPass({
  id,
  name,
  track,
  status,
  venue,
  children,
}: {
  id: string;
  name?: string;
  track?: string;
  status: string;
  venue?: string;
  children?: ReactNode;
}) {
  return (
    <article className="orbitPass" aria-label="INFINIA festival ticket">
      <section className="orbitFace">
        <TicketScene festival />
        <div className="orbitInk">
          <span className="orbitBadge">
            <Ticket size={15} /> {status}
          </span>
          <h2>INFINIA 3.0</h2>
          {name && <strong>{name}</strong>}
          {track && <p>{track}</p>}
          <p className="orbitVenue">{venue}</p>
          <code>{id}</code>
        </div>
      </section>
      {children ?? (
        <div className="orbitDate">
          <span>Jan 2027</span>
          <b>
            16<span>–</span>17
          </b>
          <span>Two days</span>
        </div>
      )}
    </article>
  );
}

export function FestivalTicket({
  data,
  track,
  state,
  message,
  children,
}: {
  data: TicketPageData;
  track?: string;
  state: TicketCheckInState;
  message?: string;
  children: ReactNode;
}) {
  const { ticket, registration, event, isOwner } = data;
  const location = useLocation();
  const navType = useNavigationType();
  const reduced = useReducedMotion();

  const [failed, setFailed] = useState(false);
  const paid =
    ticket?.paymentStatus === "paid" &&
    ticket.registrationStatus === "confirmed";
  const valid = state === "eligible" || state === "disabled";
  const celebrate = paid && valid && isOwner;
  const arrival =
    celebrate &&
    !reduced &&
    navType === "REPLACE" &&
    location.state?.arrival === ticket?.id;
  if (!ticket) return null;
  const code = `/ticket/${encodeURIComponent(ticket.id)}/qr.png`;
  const label = valid
    ? registration?.checkedIn
      ? "Checked in"
      : paid
        ? "Paid"
        : "Event pass"
    : state === "past"
      ? "Past event"
      : state === "cancelled"
        ? "Cancelled"
        : state === "unconfirmed"
          ? "Pending"
          : "Unavailable";
  return (
    <div className="boarding arrival">
      <div className="nightFlight" aria-hidden="true">
        <StarsBackground starDensity={0.0002} starColor="#dacaff" />
        <div className="lunarRange" />
      </div>
      <header>
        <Link to={isOwner ? "/my-infinia" : "/infinia"}>
          {isOwner ? "My INFINIA" : "Explore the fest"}
        </Link>
      </header>
      <motion.main
        initial={arrival ? { opacity: 0.85, y: 5 } : false}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        data-page-content
        tabIndex={-1}
      >
        <div className="arrivalIntro">
          <h1 tabIndex={-1}>{valid ? "Your festival pass" : label}</h1>
          {state === "eligible" && (
            <GateView
              festival
              id={ticket.id}
              name={isOwner ? registration?.name : undefined}
              track={track}
            />
          )}
        </div>
        <FestivalPass
          id={ticket.id}
          name={isOwner ? registration?.name : undefined}
          track={track}
          status={label}
          venue={event?.venue}
        />
        <aside
          className="arrivalGate"
          data-testid="ticket-check-in-panel"
          data-check-in-state={state}
        >
          {state === "eligible" ? (
            <>
              {!failed ? (
                <span className="orbitCode">
                  <img
                    src={code}
                    width="180"
                    height="180"
                    alt="Event ticket QR code"
                    ref={(node) => {
                      if (node?.complete && !node.naturalWidth) setFailed(true);
                    }}
                    onError={() => setFailed(true)}
                  />
                </span>
              ) : null}
              <div>
                <h2>
                  {registration?.checkedIn
                    ? "Already checked in"
                    : "Your entry QR"}
                </h2>
                {failed ? (
                  <>
                    <p role="alert">
                      Show your ticket ID to staff if the QR doesn’t load.
                    </p>
                    <button onClick={() => setFailed(false)}>
                      Retry QR code
                    </button>
                  </>
                ) : (
                  <>
                    <p>Show only at check-in.</p>
                    <div className="gateTools">
                      <a download="infinia-entry.png" href={code}>
                        <Download size={16} /> Save QR
                      </a>
                    </div>
                  </>
                )}
              </div>
            </>
          ) : state === "disabled" ? (
            <Pip
              step={6}
              tip="Your entry QR will appear here when check-in opens."
            />
          ) : (
            <p>{message}</p>
          )}
        </aside>
        <nav className="arrivalLinks" aria-label="Ticket actions">
          {isOwner && paid && registration && (
            <a href={`/registrations/${registration.id}/receipt.pdf`} download>
              <ReceiptText size={16} /> Payment receipt
            </a>
          )}
          <button onClick={() => window.print()}>
            <Printer size={16} /> Print ticket
          </button>
          {isOwner &&
            valid &&
            event?.slug &&
            !event.isArchived &&
            ["published", "completed"].includes(event.status) && (
              <a href="/my-infinia/calendar.ics">Add to calendar</a>
            )}
        </nav>
        <Link className="arrivalSupport" to="/contact">
          Contact organisers
        </Link>
        <section className="arrivalHub" aria-label="Participant information">
          {children}
        </section>
      </motion.main>
    </div>
  );
}
