import { useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion, AnimatePresence } from "framer-motion";
import { RadioGroup, Accordion, Progress } from "radix-ui";
import NumberFlow from "@number-flow/react";
import { ArrowLeft, ArrowRight, Check, ChevronDown } from "lucide-react";
import type { offer } from "@/server/festival/booking.server";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { StarsBackground } from "@/components/ui/stars-background";
import { TicketScene } from "@/features/my-events/ticket-scene";
import "@/features/my-events/wallet.css";
import { istInput } from "@/lib/festival";
import { memberPattern } from "@/lib/festival-claim";
import "@fontsource-variable/manrope";
import "./flight.css";

const art = "/media/infinia/3/";
const titles = [
  "Your details",
  "Your college",
  "Choose a workshop",
  "Your pass",
  "Check your details",
];
const stages = [...titles, "Payment", "Ticket ready"];
type Booking = Awaited<ReturnType<typeof offer>>;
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
  planet = 0,
  tip,
}: {
  children: ReactNode;
  step?: number;
  planet?: number;
  tip?: string;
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
      <header>
        <a href="/infinia" aria-label="Back to INFINIA">
          <img src={`${art}wordmark.svg`} width="128" alt="INFINIA 3.0" />
        </a>
        {step !== undefined && (
          <Progress.Root
            aria-label="Registration progress"
            getValueLabel={() => stages[step] ?? "Registration"}
            className="journeyMeter"
            max={6}
            value={Math.min(6, step + 1)}
          >
            <Progress.Indicator
              style={{ transform: `scaleX(${Math.min(6, step + 1) / 6})` }}
            />
          </Progress.Root>
        )}
      </header>
      <main className="boardingBody">
        {tip && (
          <aside className="pipChat" aria-label="Pip">
            <img src={`${art}pip.png`} width="42" height="55" alt="Pip" />
            <div aria-live="polite">
              <motion.span
                key={tip}
                initial={quiet ? false : { opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24 }}
              >
                {tip}
              </motion.span>
            </div>
          </aside>
        )}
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
  name: string;
  track: string;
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
  details,
  academic,
  validate,
  resetErrors,
  draft,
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
  details: ReactNode;
  academic: ReactNode;
  validate: (step: number) => boolean;
  resetErrors: () => void;
  draft: ReactNode;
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
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const heading = useRef<HTMLHeadingElement>(null);
  const quiet = useReducedMotion();
  const index = booking.choices.findIndex((t) => t.session_id === workshop);
  const track = booking.choices[index];
  const discount = memberPattern.test(member);

  const tips = [
    "Hi, I’m Pip! What name should I put on your ticket?",
    "Where do you study? Pick Other if your branch isn’t listed.",
    track
      ? "You can still pick another planet until checkout."
      : "Each planet is a workshop. Pick one to explore.",
    discount
      ? "Bring your active IEEE membership proof to check-in."
      : `IEEE member? Enter your ID for ₹${booking.memberPrice}. Otherwise, just continue.`,
    "One last look. Your workshop is final once you go to payment.",
  ];
  function go(n: number) {
    if (n === step || busy) return;
    if (n < step) resetErrors();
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
      <RadioGroup.Root
        name="workshop"
        value={workshop}
        onValueChange={(id) => {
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
            disabled={t.used >= t.capacity}
            className="world"
          >
            <i
              className="flightPlanet"
              aria-hidden="true"
              style={{ backgroundPosition: `${i * 20}% center` }}
            />
            <span>{t.title}</span>
            <small>
              {t.used >= t.capacity ? "Full" : `${t.capacity - t.used} left`}
            </small>
            <RadioGroup.Indicator>
              <Check size={14} />
            </RadioGroup.Indicator>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
      {track && (
        <motion.div
          key={workshop}
          className="trackDetails"
          initial={quiet ? false : { opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          aria-live="polite"
        >
          {track.instructor && <p>With {track.instructor}</p>}
          {track.prerequisites && <p>Bring: {track.prerequisites}</p>}
          {track.starts_at && (
            <p>
              {istInput(track.starts_at).replace("T", " ")} IST · {track.venue}
            </p>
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
        Referral code <em>Optional</em>
        <Input
          autoComplete="off"
          maxLength={32}
          value={referral}
          onChange={(e) => onReferral(e.target.value.trim())}
          placeholder="From a friend or campus rep"
        />
      </label>
      <div className="fare" aria-live="polite">
        {discount ? "IEEE member pass" : "Standard pass"}
        <NumberFlow value={rate} locales="en-IN" prefix="₹" animated={!quiet} />
      </div>
    </div>,
    <div key="review">
      <PassPreview
        name={identity}
        track={track?.title || ""}
        summary={
          <>
            {discount ? "IEEE member" : "Standard pass"}
            <b>₹{rate.toLocaleString("en-IN")}</b>
          </>
        }
      />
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
        I agree to the terms and confirm my workshop.
      </label>
      <p>
        PayGate adds a few paise for matching. You’ll see the exact amount
        before paying.
      </p>
    </div>,
  ];
  return (
    <FlightShell step={step} planet={index < 0 ? step : index} tip={tips[step]}>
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
          if (step === 4) {
            submit(e);
            return;
          }
          e.preventDefault();
          if (validate(step)) go(step + 1);
        }}
      >
        <h1 ref={heading} tabIndex={-1}>
          {titles[step]}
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
        {Object.keys(errors).length > 0 && (
          <div
            id="registration-errors"
            role="alert"
            className="flightError"
            tabIndex={-1}
          >
            {Object.entries(errors).map(([k, v]) =>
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
        {failure && step === 4 && (
          <div
            className="flightError"
            id="registration-submit-error"
            tabIndex={-1}
            role="alert"
          >
            {failure}
          </div>
        )}
        <div className="flightNav">
          {step > 0 && (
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
            {busy
              ? "Reserving…"
              : [
                  "Continue",
                  "Find a workshop",
                  "Continue",
                  "Review my pass",
                  "Continue to payment",
                ][step]}{" "}
            <ArrowRight />
          </Button>
        </div>
        <details className="flightSave">
          <summary>Draft settings</summary>
          {draft}
        </details>
      </form>
    </FlightShell>
  );
}
