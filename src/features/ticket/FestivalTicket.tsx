import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigationType } from "react-router";
import { motion, useReducedMotion } from "framer-motion";
import {
  ChevronDown,
  Download,
  Printer,
  ReceiptText,
  RotateCcw,
  Sparkles,
  Ticket,
} from "lucide-react";
import type { TicketPageData } from "@/server/registration/attendee-surfaces";
import type { TicketCheckInState } from "@/lib/event-lifecycle";
import { TicketScene } from "@/features/my-events/ticket-scene";
import { StarsBackground } from "@/components/ui/stars-background";
import { Pip } from "@/features/register/Pip";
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
}: {
  id: string;
  name?: string;
  track?: string;
  status: string;
  venue?: string;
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
      <div className="orbitDate">
        <span>Jan 2027</span>
        <b>
          16<span>–</span>17
        </b>
        <span>Two days</span>
      </div>
    </article>
  );
}

function FlyIn({ finish }: { finish: () => void }) {
  return (
    <motion.div
      className="flyIn"
      initial={{ opacity: 1 }}
      animate={{ opacity: 0 }}
      transition={{ delay: 2.92, duration: 0.53 }}
      onAnimationComplete={finish}
    >
      <div className="approach" aria-hidden="true">
        {Array.from({ length: 36 }, (_, i) => (
          <i
            key={i}
            style={{
              rotate: `${i * 137.5}deg`,
              animationDelay: `${1.91 + (i % 7) * 0.054}s`,
            }}
          />
        ))}
      </div>
      <div className="approachRidge" />
      <div className="approachCopy">
        <div className="sealStars" aria-hidden="true">
          {Array.from({ length: 14 }, (_, i) => (
            <i
              key={i}
              style={{
                rotate: `${(i * 360) / 14}deg`,
                animationDelay: `${0.58 + (i % 3) * 0.055}s`,
              }}
            />
          ))}
        </div>
        <svg
          viewBox="0 0 88 88"
          width="88"
          height="88"
          aria-hidden="true"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <motion.circle
            cx="44"
            cy="44"
            r="40"
            stroke="currentColor"
            strokeWidth="2"
            initial={{ pathLength: 0, rotate: -90 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.46 }}
          />
          <motion.path
            d="M26 44l12 12 24-25"
            stroke="currentColor"
            strokeWidth="6"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.32, delay: 0.33 }}
          />
        </svg>
        <div role="status">Payment approved</div>
        <div className="arrivalPip">
          <Pip step={6} tip="I’ve got your ticket. Hold on to your helmet!" />
        </div>
      </div>
      <button type="button" onClick={finish}>
        Skip to ticket
      </button>
    </motion.div>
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
  const heading = useRef<HTMLHeadingElement>(null);
  const [failed, setFailed] = useState(false);
  const paid =
    ticket?.paymentStatus === "paid" &&
    ticket.registrationStatus === "confirmed";
  const valid = state === "eligible" || state === "disabled";
  const celebrate = paid && valid && isOwner;
  const [show, setShow] = useState(
    () =>
      !!celebrate &&
      navType === "REPLACE" &&
      location.state?.arrival === ticket?.id,
  );
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const playing = !!(show && celebrate && !reduced);
  useEffect(() => {
    if (!playing) return;
    const end = () => setShow(false);
    const skip = (e: KeyboardEvent) => {
      if (e.key === "Escape") end();
    };
    document.addEventListener("keydown", skip);
    const timer = setTimeout(end, 4100);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("keydown", skip);
    };
  }, [playing]);
  const wasPlaying = useRef(playing);
  useEffect(() => {
    if (wasPlaying.current && !playing)
      heading.current?.focus({ preventScroll: true });
    wasPlaying.current = playing;
  }, [playing]);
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
    <div className="boarding arrival" data-flight={playing}>
      <div className="nightFlight" aria-hidden="true">
        <StarsBackground starDensity={0.0002} starColor="#dacaff" />
        <div className="lunarRange" />
      </div>
      {playing && <FlyIn finish={() => setShow(false)} />}
      <header inert={playing}>
        <Link to="/infinia">
          <img
            src="/media/infinia/3/wordmark.svg"
            width="128"
            alt="INFINIA 3.0"
          />
        </Link>
        <Link to={isOwner ? "/my-infinia" : "/infinia"}>
          {isOwner ? "My INFINIA" : "Explore the fest"} ↗
        </Link>
      </header>
      <main inert={playing} data-page-content tabIndex={-1}>
        <div className="arrivalIntro">
          <h1 ref={heading} tabIndex={-1}>
            {valid ? "Your festival pass" : label}
          </h1>
          {state === "eligible" && <GateView festival id={ticket.id} name={isOwner ? registration?.name : undefined} track={track} />}
          {hydrated && celebrate && !reduced && (
            <button
              type="button"
              onClick={() => {
                window.scrollTo({ top: 0, behavior: "instant" });
                setShow(true);
              }}
            >
              <RotateCcw size={15} /> Replay
            </button>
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
          {isOwner && valid && (
            <Link to="/my-infinia">
              <Sparkles size={16} /> My INFINIA
            </Link>
          )}
          {isOwner && paid && registration && (
            <a href={`/registrations/${registration.id}/receipt.pdf`} download>
              <ReceiptText size={16} /> Payment receipt
            </a>
          )}
          <button onClick={() => window.print()}>
            <Printer size={16} /> Print ticket
          </button>
          {isOwner && valid && event?.slug &&
            !event.isArchived &&
            ["published", "completed"].includes(event.status) && (
              <a href="/my-infinia/calendar.ics">Add to calendar</a>
            )}
        </nav>
        <details className="arrivalHub">
          <summary>
            Visit info & participant links <ChevronDown size={17} />
          </summary>
          {children}
        </details>
      </main>
    </div>
  );
}
