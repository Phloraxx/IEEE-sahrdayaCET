import { infiniaGatewayFees } from "@/lib/payment-copy";
import { PlanetMonitor } from "@/features/infinia/PlanetMonitor";
import { Pip, flightLines } from "./Pip";
import { useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion, AnimatePresence } from "framer-motion";
import { RadioGroup, Accordion, Progress } from "radix-ui";
import NumberFlow from "@number-flow/react";
import { ArrowLeft, Pencil, Check, ChevronDown } from "lucide-react";
import type { publicOffer } from "@/server/festival/booking.server";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { StarsBackground } from "@/components/ui/stars-background";
import { TicketScene } from "@/features/my-events/ticket-scene";
import "@/features/my-events/wallet.css";
import { workshopRequirements } from "@/lib/festival";
import { formatDateTime } from "@/lib/dates";
import { memberPattern } from "@/lib/festival-claim";
import "@fontsource-variable/manrope";
import "./flight.css";
import "@/features/infinia/availability.css";

const art = "/media/infinia/3/";
const titles = [
  "Your details",
  "Your college",
  "Choose a workshop",
  "Your pass",
  "Check your details",
];
const stages = titles;
type Booking = Awaited<ReturnType<typeof publicOffer>>;
export function flightStep(key: string) {
  if (["name", "phone", "email"].includes(key)) return 0;
  if (key === "workshop") return 2;
  if (key === "claim") return 3;
  if (key === "terms") return 4;
  return 1;
}
export function FlightShell({
  children,
  step,
  checkout = false,
  planet = 0,
  tip,
}: {
  children: ReactNode;
  step?: number;
  checkout?: boolean;
  planet?: number;
  tip?: string | string[];
}) {
  const quiet = useReducedMotion();
  return (
    <div className="boarding">
      <div aria-hidden="true" className="nightFlight">
        <StarsBackground
          starDensity={0.00013}
          starColor="#d4c7ff"
          starSize={1.24}
          minTwinkleSpeed={0.9}
          maxTwinkleSpeed={2.4}
        />
        <motion.i
          key={planet}
          className="flightPlanet"
          style={{ backgroundPosition: `${planet * 20}% center` }}
          initial={quiet ? false : { opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
        />
        <div className="lunarRange" />
      </div>
      {!checkout && <header>
        <a href="/infinia" aria-label="Back to INFINIA">
          <img src={`${art}wordmark.svg`} width="128" alt="INFINIA 3.0" />
        </a>
        {step !== undefined && (
          <Progress.Root
            aria-label="Registration progress"
            getValueLabel={() => stages[step] ?? "Registration"}
            className="journeyMeter"
            max={stages.length}
            value={step + 1}
          >
            <Progress.Indicator
              style={{ transform: `scaleX(${(step + 1) / stages.length})` }}
            />
          </Progress.Root>
        )}
      </header>}
      <main className="boardingBody">
        {tip && <Pip step={step ?? 0} tip={tip} />}
        {children}
      </main>
    </div>
  );
}
export function PassPreview({
  name,
  track,
  summary,
}: {
  name: ReactNode;
  track: ReactNode;
  summary?: ReactNode;
}) {
  return (
    <div className="flightStub">
      <TicketScene festival />
      <img width="115" src={`${art}wordmark.svg`} alt="INFINIA 3.0" />
      <strong>{name}</strong>
      <span>{track}</span>
      {summary && <div>{summary}</div>}
    </div>
  );
}
export function Flight({
  booking,
  checkBooking,
  phone,
  college,
  details,
  academic,
  validate,
  resetErrors,
  step,
  setStep,
  workshop,
  choose,
  identity,
  rate,
  member,
  onID,
  referral,
  onReferral,
  accepted,
  onAccept,
  busy,
  errors,
  failure,
  submit,
}: {
  booking: Booking;
  checkBooking: boolean;
  phone: string;
  college: string;
  details: ReactNode;
  academic: ReactNode;
  validate: (step: number) => boolean;
  resetErrors: () => void;
  step: number;
  setStep: (step: number) => void;
  workshop: string;
  choose: (s: string) => void;
  identity: string;
  rate: number;
  member: string;
  onID: (s: string) => void;
  referral: string;
  onReferral: (s: string) => void;
  accepted: boolean;
  onAccept: (b: boolean) => void;
  busy: boolean;
  errors: Record<string, string>;
  failure: string | null;
  submit: React.FormEventHandler<HTMLFormElement>;
}) {
  const [direction, setDirection] = useState(1);
  const heading = useRef<HTMLHeadingElement>(null);
  const quiet = useReducedMotion();
  const index = booking.choices.findIndex((t) => t.session_id === workshop);
  const track = booking.choices[index];
  const discount = memberPattern.test(member);

  const inlineErrors = Object.entries(errors).filter(
    ([k]) => flightStep(k) !== step || step > 1 || k === "email",
  );
  const tips = checkBooking
    ? "Check your registration before trying again."
    : flightLines(
        step,
        index,
        discount,
        booking.memberPrice,
        Object.keys(errors).length > 0,
      );
  function go(n: number) {
    if (n === step || busy) return;
    if (n < step) resetErrors();
    if (step === 4) onAccept(false);
    setDirection(n > step ? 1 : -1);
    setStep(n);
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    });
  }
  const chapters = [
    details,
    academic,
    <div key="planets">
      {booking.deferred && <p>Workshop selection opens later. You can reserve your festival pass now.</p>}
      {!booking.deferred && <RadioGroup.Root
        name="workshop"
        value={workshop}
        onValueChange={(id) => {
          resetErrors();
          choose(id);
          onAccept(false);
        }}
        aria-label="Choose one workshop"
        className="worldGrid"
      >
        {booking.choices.map((t, i) => (
          <RadioGroup.Item
            key={t.session_id}
            value={t.session_id}
            disabled={t.availability === "Full"}
            className="world"
          >
            <span className="flightMonitor">
              <PlanetMonitor planet={i} />
            </span>
            <span className="monitorTitle">{t.title}</span>
            <small data-availability={t.availability}>{t.availability}</small>
            <RadioGroup.Indicator>
              <Check size={14} />
            </RadioGroup.Indicator>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>}
      {track && (
        <motion.div
          key={workshop}
          className="trackDetails"
          initial={quiet ? false : { opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          aria-live="polite"
        >
          <strong>{track.title}</strong>
          {track.instructor && track.instructor !== "Coming soon" && (
            <p>With {track.instructor}</p>
          )}
          {!track.starts_at && track.venue && <p>{track.venue}</p>}
          {track.starts_at && (
            <p>
              {formatDateTime(track.starts_at)} IST
              {track.venue && ` · ${track.venue}`}
            </p>
          )}
          {workshopRequirements(track.prerequisites) && (
            <p>Requirements: {track.prerequisites}</p>
          )}
        </motion.div>
      )}
    </div>,
    <div key="price" className="flightFields">
      <label>
        IEEE membership ID <em>Optional</em>
        <Input
          id="registration-ieeeMembershipId"
          inputMode="numeric"
          autoComplete="off"
          maxLength={9}
          value={member}
          onChange={(e) => onID(e.target.value.trim())}
          placeholder="8 or 9 digits"
        />
      </label>
      <label>
        Referral code <em>Optional · No discount</em>
        <Input
          autoComplete="off"
          maxLength={32}
          value={referral}
          onChange={(e) => onReferral(e.target.value.trim().toUpperCase())}
          placeholder="From an INFINIA volunteer"
        />
      </label>
      <div className="fare" aria-live="polite">
        {discount ? "IEEE member pass" : "Standard pass"}
        <NumberFlow value={rate} locales="en-IN" prefix="₹" animated={!quiet} />
      </div>
    </div>,
    <div key="review">
      <PassPreview
        name={
          <button
            type="button"
            className="reviewEdit"
            aria-label={`Edit details: ${identity}`}
            onClick={() => go(0)}
          >
            {identity} <Pencil size={14} aria-hidden="true" />
          </button>
        }
        track={
          <button
            type="button"
            className="reviewEdit"
            aria-label={`Change workshop: ${track?.title ?? "Choose later"}`}
            onClick={() => go(2)}
          >
            {track?.title ?? "Choose later"} <Pencil size={14} aria-hidden="true" />
          </button>
        }
        summary={
          <>
            <button type="button" className="reviewEdit" onClick={() => go(3)}>
              {discount ? "IEEE member" : "Standard pass"}{" "}
              <Pencil size={14} aria-hidden="true" />
            </button>
            <b>₹{rate.toLocaleString("en-IN")}</b>
          </>
        }
      />
      {referral && (
        <button type="button" className="reviewEdit" onClick={() => go(3)}>
          Referral: {referral} <Pencil size={14} aria-hidden="true" />
        </button>
      )}
      <div className="reviewContact">
        <button
          type="button"
          onClick={() => go(0)}
          aria-label={`Edit phone: ${phone}`}
        >
          {phone} <Pencil size={14} />
        </button>
        <button
          type="button"
          onClick={() => go(1)}
          aria-label={`Edit college: ${college}`}
        >
          {college} <Pencil size={14} />
        </button>
      </div>
      <Accordion.Root type="single" collapsible>
        <Accordion.Item value="terms">
          <Accordion.Header>
            <Accordion.Trigger className="termTrigger">
              Eligibility, terms & refunds <ChevronDown size={16} />
            </Accordion.Trigger>
          </Accordion.Header>
          <Accordion.Content>
            {booking.terms.map((t, i) => (
              <p key={i}>{t}</p>
            ))}
          </Accordion.Content>
        </Accordion.Item>
      </Accordion.Root>
      <label htmlFor="registration-terms" className="lockIn">
        <Checkbox
          id="registration-terms"
          name="terms"
          checked={accepted}
          onCheckedChange={(v) => onAccept(v === true)}
        />
        {booking.pilot
          ? "I agree to pay real money for a staging-only booking. This is not a production pass."
          : "I agree to the terms and confirm my workshop."}
      </label>
      <p className="fareNote">{infiniaGatewayFees}</p>
    </div>,
  ];
  return (
    <FlightShell step={step} planet={index < 0 ? step : index} tip={tips}>
      <form
        noValidate
        onChange={(e) => {
          if (e.target.getAttribute("name") !== "terms") onAccept(false);
          if (Object.keys(errors).length || failure) resetErrors();
        }}
        onSubmit={(e) => {
          if (busy) {
            e.preventDefault();
            return;
          }
          if (step === 4 || checkBooking) {
            submit(e);
            return;
          }
          e.preventDefault();
          if (validate(step)) go(step + 1);
          else requestAnimationFrame(() => document.querySelector<HTMLElement>(
            'form [aria-invalid="true"], #registration-errors'
          )?.focus());
        }}
      >
        <p className="stepCounter">Step {step + 1} of {titles.length}</p>
        <h1 ref={heading} tabIndex={-1}>
          {step === 2 && booking.deferred ? "Workshop selection" : titles[step]}
        </h1>
        <AnimatePresence initial={false} mode="popLayout" custom={direction}>
          <motion.section
            key={step}
            custom={direction}
            variants={{
              enter: (dir: number) => ({ x: dir * 22, opacity: 0 }),
              leave: (dir: number) => ({
                x: -dir * 12,
                opacity: 0,
                pointerEvents: "none",
              }),
            }}
            initial={quiet ? false : "enter"}
            animate={{ x: 0, opacity: 1 }}
            exit={quiet ? undefined : "leave"}
            transition={{ duration: quiet ? 0 : 0.23, ease: "easeOut" }}
          >
            {chapters[step]}
          </motion.section>
        </AnimatePresence>
        {inlineErrors.length > 0 && (
          <div
            id="registration-errors"
            role="alert"
            className="flightError"
            tabIndex={-1}
          >
            {inlineErrors.map(([k, v]) =>
              flightStep(k) !== step ? (
                <button key={k} type="button" onClick={() => go(flightStep(k))}>
                  {v}
                </button>
              ) : (
                <span key={k}>{v}</span>
              ),
            )}
          </div>
        )}
        {(failure || checkBooking) && (
          <div
            className="flightError"
            id="registration-submit-error"
            tabIndex={-1}
            role="alert"
          >
            {checkBooking
              ? "We couldn’t confirm whether your seat was reserved."
              : failure}
          </div>
        )}
        <div className="flightNav">
          {step > 0 && !checkBooking && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => go(step - 1)}
              aria-label="Back"
              className="flyBack"
            >
              <ArrowLeft />
            </Button>
          )}
          <Button type="submit" disabled={busy} className="depart">
            {checkBooking
              ? "Check registration"
              : busy
                ? "Reserving…"
                : [
                    "Continue",
                    booking.deferred ? "Workshop info" : "Find a workshop",
                    "Continue",
                    "Review my pass",
                    "Continue to payment",
                  ][step]}{" "}
          </Button>
        </div>
      </form>
    </FlightShell>
  );
}
