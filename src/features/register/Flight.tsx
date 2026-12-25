import { useRef, useState, type ReactNode } from "react";
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
} from "framer-motion";
import { RadioGroup, Accordion } from "radix-ui";
import {
  ArrowDown,
  ArrowRight,
  Check,
  ChevronDown,
  ArrowLeft,
} from "lucide-react";
import type { offer } from "@/server/festival/booking.server";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { istInput } from "@/lib/festival";
import { claimError, memberPattern } from "@/lib/festival-claim";
import "./flight.css";
const labels = ["You", "Workshop", "Pass", "Review"];
const titles = [
  "Who’s flying?",
  "Choose your world.",
  "Your festival pass.",
  "Ready for launch?",
];
const src = "/media/infinia/3/";
type Booking = Awaited<ReturnType<typeof offer>>;
export function FlightShell({
  children,
  step = 0,
  planet = 0,
  tips,
}: {
  children: ReactNode;
  step?: number;
  planet?: number;
  tips?: string[];
}) {
  const quiet = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const drift = useTransform(scrollYProgress, [0, 1], [0, -48]);
  const walk = useTransform(scrollYProgress, [0, 1], [-18, 18]);
  return (
    <div className="boarding">
      <header>
        <a href="/infinia" aria-label="Back to INFINIA">
          <ArrowLeft size={16} />
          <img
            src={`${src}wordmark.svg`}
            width="140"
            height="16"
            alt="INFINIA 3.0"
          />
        </a>
        <span>
          16–17 JAN 2027 <i>✦</i> KODAKARA
        </span>
      </header>
      <main>
        <aside className="lookout" aria-label="Flight guide">
          <div className="skyScene" aria-hidden="true">
            <motion.div style={quiet ? {} : { y: drift }} className="sailing">
              <motion.i
                key={planet}
                className="flightPlanet"
                style={{ backgroundPosition: `${planet * 20}% center` }}
                initial={quiet ? false : { scale: 0.7, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
              />
            </motion.div>
            <img
              width="300"
              height="155"
              className="horizon"
              src={`${src}ridge.png`}
              alt=""
            />
            <motion.img
              width="39"
              height="51"
              className="pilot"
              src={`${src}pip.png`}
              alt=""
              style={quiet ? {} : { x: walk }}
            />
          </div>
          <div className="comms">
            <img width="26" height="34" src={`${src}pip.png`} alt="" />
            <div>
              <b>
                PIP <i>✦</i>
              </b>{" "}
              <motion.span
                key={step}
                initial={quiet ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
              >
                {tips?.[step] ?? "I’ll meet you at Sahrdaya."}
              </motion.span>
            </div>
          </div>
          {tips?.length === 4 && (
            <nav aria-label="Registration chapters">
              {labels.map((label, i) => (
                <a
                  key={label}
                  href={`#leg${i}`}
                  aria-current={step === i ? "step" : undefined}
                >
                  <span>0{i + 1}</span>
                  {label}
                </a>
              ))}
              <motion.div
                className="trail"
                style={{ scaleX: scrollYProgress }}
              />
            </nav>
          )}
        </aside>
        <div className="boardingBody">{children}</div>
      </main>
    </div>
  );
}
export function Flight({
  booking,
  details,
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
  const form = useRef<HTMLFormElement>(null);
  const quiet = useReducedMotion();
  const { scrollY } = useScroll();
  useMotionValueEvent(scrollY, "change", () => {
    const legs = form.current?.querySelectorAll(":scope > section");
    if (!legs?.length) return;
    let n = 0;
    legs.forEach((el, i) => {
      if (el.getBoundingClientRect().top < window.innerHeight * 0.46) n = i;
    });
    setStep(
      window.innerHeight + scrollY.get() >=
        document.documentElement.scrollHeight - 3
        ? 3
        : n,
    );
  });
  const planet = booking.choices.findIndex((t) => t.session_id === workshop),
    track = booking.choices[planet],
    discount = memberPattern.test(member),
    problem = claimError(member, referral);
  const tips = [
    "I’m Pip. Let’s get your name right for the pass.",
    track
      ? `${track.title} is yours to review. You can still pick another before you submit.`
      : "One pass, one workshop. Choose the one you want to spend day two exploring.",
    discount
      ? "Bring your IEEE membership proof to check-in."
      : "No codes? Both fields are optional. You can go straight to review.",
    "Check your workshop one last time. It’s locked when you continue to payment.",
  ];
  function chapter(n: number, children: ReactNode) {
    return (
      <motion.section id={`leg${n}`} tabIndex={-1} initial={false}>
        <small>
          0{n + 1} / 04　·　{labels[n]}
        </small>
        {n ? (
          <>
            <h2>{titles[n]}</h2>
            <motion.div
              className="pipMobile"
              initial={quiet ? false : { y: 7 }}
              whileInView={{ y: 0 }}
              viewport={{ once: true }}
            >
              <img width="18" height="24" src={`${src}pip.png`} alt="Pip:" />
              {n === 1
                ? "Choose carefully. Your workshop is final at checkout."
                : n === 2
                  ? tips[2]
                  : "Check your name and planet before you launch."}
            </motion.div>
          </>
        ) : (
          <h1>{titles[n]}</h1>
        )}
        {children}
        {n < 3 && (
          <Button
            type="button"
            className="depart"
            onClick={() => {
              const el = document.getElementById(`leg${n + 1}`);
              el?.focus({ preventScroll: true });
              el?.scrollIntoView({ behavior: quiet ? "instant" : "smooth" });
            }}
          >
            {["Find a workshop", "Continue to pass", "Review my pass"][n]}
            <ArrowDown />
          </Button>
        )}
      </motion.section>
    );
  }
  return (
    <FlightShell step={step} planet={planet < 0 ? step : planet} tips={tips}>
      <form
        noValidate
        ref={form}
        onSubmit={submit}
        onChange={(e) => {
          if (e.target.getAttribute("name") !== "terms") onAccept(false);
        }}
      >
        {chapter(0, details)}
        {chapter(
          1,
          <>
            <p>
              Choose one workshop. Your seat is confirmed after payment.{" "}
              {booking.choices[0]?.starts_at
                ? ""
                : "Rooms and times will follow."}
            </p>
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
                    {t.used >= t.capacity
                      ? "Full"
                      : `${t.capacity - t.used} left`}
                  </small>
                  <RadioGroup.Indicator>
                    <Check size={15} />
                  </RadioGroup.Indicator>
                </RadioGroup.Item>
              ))}
            </RadioGroup.Root>
            {track && (
              <motion.div
                key={workshop}
                initial={quiet ? false : { opacity: 0, y: 7 }}
                animate={{ opacity: 1, y: 0 }}
                className="trackDetails"
              >
                <strong>{track.title}</strong>
                {track.instructor && <p>With {track.instructor}</p>}
                {track.prerequisites && <p>Bring: {track.prerequisites}</p>}
                {track.starts_at && (
                  <p>
                    {istInput(track.starts_at).replace("T", " ")} IST ·{" "}
                    {track.venue}
                  </p>
                )}
              </motion.div>
            )}
            {draft}
          </>,
        )}
        {chapter(
          2,
          <>
            <p>
              IEEE member? Add your ID for the ₹{booking.memberPrice} pass.
              Bring proof of active membership to check-in.
            </p>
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
            {problem && <p className="flightError">{problem}</p>}
            <p>This tells us who invited you. It doesn’t change your price.</p>
            <div className="fare" aria-live="polite">
              {discount ? "IEEE member" : "Standard pass"}
              <motion.b
                key={rate}
                initial={quiet ? false : { y: 4, opacity: 0.4 }}
                animate={{ y: 0, opacity: 1 }}
              >
                ₹{rate.toLocaleString("en-IN")}
              </motion.b>
            </div>
          </>,
        )}
        {chapter(
          3,
          <>
            <div className="boardingPass">
              <img width="136" src={`${src}wordmark.svg`} alt="INFINIA 3.0" />
              <small>16–17 JAN 2027 · SAHRDAYA</small>
              <strong>{identity || "Add your name"}</strong>
              <div>{track?.title || "Choose your workshop"}</div>
              <div className="fare">
                {discount ? "Member" : "Standard"} · 2 days
                <b>₹{rate.toLocaleString("en-IN")}</b>
              </div>
              <i aria-hidden="true" />
            </div>
            <div className="editLeg">
              <a href="#leg0">Edit details</a>
              <a href="#leg1">Edit workshop</a>
              <a href="#leg2">Edit pass</a>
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
              I agree to the terms and confirm my details. I can’t change my
              workshop after this step.
            </label>
            <p>
              PayGate adds a payment matching adjustment. Check the exact amount
              at checkout before paying.
            </p>
            {Object.keys(errors).length > 0 && (
              <div
                id="registration-errors"
                role="alert"
                className="flightError"
                tabIndex={-1}
              >
                {Object.entries(errors).map(([k, v]) => (
                  <a
                    key={k}
                    href={`#leg${k === "workshop" ? 1 : k === "claim" ? 2 : k === "terms" ? 3 : 0}`}
                  >
                    {v}
                  </a>
                ))}
              </div>
            )}
            {failure && (
              <div
                className="flightError"
                id="registration-submit-error"
                tabIndex={-1}
                role="alert"
              >
                {failure}
              </div>
            )}
            <Button type="submit" className="depart" disabled={busy}>
              {busy ? "Reserving…" : `Continue to payment · ₹${rate}`}{" "}
              <ArrowRight />
            </Button>
          </>,
        )}
      </form>
    </FlightShell>
  );
}
