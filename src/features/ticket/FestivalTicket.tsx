import { Pip } from "@/features/register/Pip";
import { Button } from "@/components/ui/button";
import { RotateCcw } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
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

// One timeline for the approval, pass landing and fail-safe. It only starts
// after the owner has a confirmed, paid ticket.
// The radial flight follows the readable tick and Pip, not the seal sparks.
const flightStart = 2.8;
const arrivalSeconds = flightStart + 1.55;
const fadeSeconds = 0.53;
const arrivalStyle = {
  "--arrival-duration": `${arrivalSeconds}s`,
} as CSSProperties;

function FlyIn({ finish }: { finish: () => void }) {
  return (
    <motion.div
      className="flyIn"
      initial={{ opacity: 1 }}
      animate={{ opacity: 0 }}
      transition={{
        delay: arrivalSeconds - fadeSeconds,
        duration: fadeSeconds,
      }}
      onAnimationComplete={finish}
    >
      <div className="approach" aria-hidden="true">
        {Array.from({ length: 36 }, (_, i) => (
          <i
            key={i}
            style={{
              rotate: `${i * 137.5}deg`,
              animationDelay: `${flightStart + (i % 7) * 0.054}s`,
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
                animationDelay: `${0.42 + (i % 3) * 0.06}s`,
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
            transition={{ duration: 0.32, delay: 0.34 }}
          />
        </svg>
        <div role="status">Payment approved</div>
        <div className="arrivalPip">
          <Pip step={6} tip="I’ve got your ticket. Hold on to your helmet!" />
        </div>
      </div>
      <Button type="button" variant="outline" onClick={finish}>
        Skip to ticket
      </Button>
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
  const [flight, setFlight] = useState(() => Boolean(arrival));
  const playing = flight && celebrate && !reduced;
  const heading = useRef<HTMLHeadingElement>(null);
  const wasPlaying = useRef(playing);
  useEffect(() => {
    if (!playing) {
      if (wasPlaying.current) heading.current?.focus({ preventScroll: true });
      wasPlaying.current = false;
      return;
    }
    wasPlaying.current = true;
    const skip = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFlight(false);
    };
    document.addEventListener("keydown", skip);
    // Fallback only: the motion completion normally reveals the pass first.
    const timer = window.setTimeout(
      () => setFlight(false),
      arrivalSeconds * 1000 + 500,
    );
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", skip);
    };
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
    <div
      className="boarding arrival"
      data-flight={playing}
      style={arrivalStyle}
    >
      <div className="nightFlight" aria-hidden="true">
        <StarsBackground starDensity={0.0002} starColor="#dacaff" />
        <div className="lunarRange" />
      </div>
      {playing && <FlyIn finish={() => setFlight(false)} />}
      <header inert={playing}>
        <Link to={isOwner ? "/my-infinia" : "/infinia"}>
          {isOwner ? "My INFINIA" : "Explore the fest"}
        </Link>
        {celebrate && !reduced && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              window.scrollTo({ top: 0, behavior: "instant" });
              setFlight(true);
            }}
          >
            <RotateCcw size={15} /> Replay arrival
          </Button>
        )}
      </header>
      <main inert={playing} data-page-content tabIndex={-1}>
        <div className="arrivalIntro">
          <h1 ref={heading} tabIndex={-1}>
            {valid ? "Your festival pass" : label}
          </h1>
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
                        <Download size={16} /> Save entry QR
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
      </main>
    </div>
  );
}
