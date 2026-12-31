import { ReferralLink } from "@/features/infinia/ReferralLink";
import { myReferral } from "@/server/festival/referrals.server";
import { FestivalPass } from "@/features/ticket/FestivalTicket";
import { workshopRequirements } from "@/lib/festival";
import { Passport } from "@/features/infinia/Passport";
import { venueUrl } from "@/features/infinia/venues";
import { formatDateTime } from "@/lib/dates";
import { GateView } from "@/features/ticket/GateView";
import { useState } from "react";
import { setInterest } from "@/server/festival/interest.server";
import { Link, useFetcher, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { requireUser } from "@/server/auth/session.server";
import { personalSchedule } from "@/server/festival/account.server";
import "@/features/infinia/pass.css";
import {
  MapPin,
  CalendarPlus,
  ReceiptText,
  CalendarDays,
  Ticket,
  Award,
} from "lucide-react";
import { StarsBackground } from "@/components/ui/stars-background";
export const meta = () => [
  { title: "My INFINIA · IEEE Sahrdaya" },
  { name: "robots", content: "noindex, nofollow" },
];
export const headers = () => ({ "Cache-Control": "private, no-store" });
export async function loader({ request }: LoaderFunctionArgs) {
  const { user } = await requireUser(request);
  const [schedule, referral] = await Promise.all([personalSchedule(user.id), myReferral(user.id)]);
  return { ...schedule, referral };
}
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") throw new Response(null, {status:405});
  const { user } = await requireUser(request);
  const intent = (await request.formData()).get("intent");
  if (intent !== "interest" && intent !== "withdraw") throw new Response(null, {status:400});
  return setInterest(user.id, intent === "interest");
}
const stamp = (s: string) => `${formatDateTime(s)} IST`;
function Admission({
  ticket,
  state,
  name,
  track,
}: {
  name?: string;
  track?: string;
  ticket: string;
  state: Awaited<ReturnType<typeof personalSchedule>>["qrState"];
}) {
  const [failed, setFailed] = useState(false);
  const available = state === "eligible" && !failed;
  return (
    <div className="pass-stub">
      {available ? (
        <span className="orbitCode">
          <img
            width="420"
            height="420"
            alt="Festival admission QR"
            ref={(image) => {
              // A failed SSR image may finish before React attaches onError.
              if (image?.complete && image.naturalWidth === 0) setFailed(true);
            }}
            onError={() => setFailed(true)}
            src={`/ticket/${encodeURIComponent(ticket)}/qr.png`}
          />
        </span>
      ) : (
        <p role="status" className="mb-3 text-sm">
          {state === "past"
            ? "Check-in has ended."
            : state === "disabled"
              ? "Your entry QR will appear here when check-in opens."
              : "Show your ticket ID to the help desk."}
        </p>
      )}
      {failed && state === "eligible" && (
        <button
          type="button"
          className="min-h-11 font-semibold"
          onClick={() => setFailed(false)}
        >
          Retry QR code
        </button>
      )}
      {available && <GateView festival id={ticket} name={name} track={track} />}
    </div>
  );
}
function registrationLabel(d: Awaited<ReturnType<typeof personalSchedule>>) {
  if (d.manualReview) return "Payment under review";
  if (d.paymentStatus === "refunded") return "Payment refunded";
  if (d.registrationStatus === "cancelled") return "Registration cancelled";
  if (d.paymentRequired) return "Payment pending";
  if (d.wait) return `Seat offer expires ${stamp(d.wait)}`;
  if (d.waiting) return "On the waitlist";
  if (d.paymentStatus === "failed") return "Payment failed";
  if (d.registration) return "Registration not confirmed";
  return "INFINIA 3.0 · 16–17 January 2027";
}

export default function MyInfinia() {
  const d = useLoaderData<typeof loader>();
  const interest = useFetcher<typeof action>();
  const finished = ["post-event", "archived"].includes(d.mode);
  return (
    <>
      <main data-page-content tabIndex={-1} className="infinia-pass">
        <div className="nightFlight" aria-hidden="true">
          <StarsBackground starDensity={0.00015} starColor="#dacaff" />
          <div className="lunarRange" />
        </div>
        <div className="pass-inner">
          <header className="pass-head">
            <Link viewTransition to="/infinia">
              <img
                src="/media/infinia/3/wordmark.svg"
                alt="INFINIA 3.0"
                width="168"
                height="30"
              />
            </Link>
            <h1>My INFINIA</h1>
          </header>
          {d.referral && (
            <section className="pass-summary">
              <h2>Your referrals</h2>
              <p className="flex flex-wrap items-center gap-4">
                <strong>{d.referral.code}</strong>
                <ReferralLink code={d.referral.code} />
              </p>
              <p>{d.referral.paid} paid · {d.referral.pending} pending</p>
            </section>
          )}
          {d.ticket ? (
            <FestivalPass
              id={d.ticket}
              name={d.name}
              status={
                finished
                  ? "Past event"
                  : d.checkedIn
                    ? "Checked in"
                    : "Confirmed"
              }
              track="16–17 January 2027"
              venue={d.event?.venue}
            >
              <Admission
                key={d.ticket}
                ticket={d.ticket}
                state={d.qrState}
                name={d.name}
                track={d.session?.title}
              />
            </FestivalPass>
          ) : (
            <section className="pass-summary">
              <h2>{d.canExpressInterest ? (d.interested ? "You’re on the interest list" : "Passes are sold out") : registrationLabel(d)}</h2>
              {(d.canExpressInterest || d.interested) && (
                <interest.Form method="post">
                  <p>{d.interested ? "The organisers may email you if passes reopen. No pass has been reserved." : "The organisers may contact you at your sign-in email if passes reopen. Joining is free and doesn’t reserve a pass."}</p>
                  <button type="submit" className={d.interested ? "leaveInterest" : "festival-action"} name="intent" value={d.interested ? "withdraw" : "interest"} disabled={interest.state !== "idle"}>
                    {interest.state !== "idle" ? "Saving…" : d.interested ? "Remove me" : "I’m interested"}
                  </button>
                </interest.Form>
              )}
              {interest.data && <p role="status" className={d.interested ? "sr-only" : undefined}>{interest.data.message}</p>}
              {(d.paymentRequired || d.manualReview) && (
                <p>
                  If you’ve already paid, don’t pay again.{" "}
                  {d.checkoutPaused && "Checkout is paused."}
                </p>
              )}
              {d.registrationStatus === "cancelled" &&
                d.paymentStatus === "paid" && (
                  <p>
                    Payment received. Contact the organisers about your refund.
                  </p>
                )}
              {d.reference && <p>Support ID: {d.reference}</p>}
              {d.lastCheck && <p>Last checked: {stamp(d.lastCheck)}</p>}
              {d.paymentRequired ? (
                <Link
                  className="festival-action"
                  to={`/payment/${d.registration}`}
                >
                  {d.action.label.split(" • ")[0]}
                </Link>
              ) : (
                d.action.href !== "/my-infinia" && (
                  <Link className="festival-action" to={d.action.href}>
                    {d.action.label}
                  </Link>
                )
              )}
            </section>
          )}
          <nav className="pass-links" aria-label="Festival actions">
            {d.ticket && (
              <Link to={`/ticket/${encodeURIComponent(d.ticket)}`}>
                <Ticket size={17} />
                Open ticket
              </Link>
            )}
            {d.receipt && (
              <a href={`/registrations/${d.registration}/receipt.pdf`}>
                <ReceiptText size={17} />
                Download receipt
              </a>
            )}
            {d.event && (
              <a href="/my-infinia/calendar.ics">
                <CalendarPlus size={17} />
                Add to calendar
              </a>
            )}
            {d.certificate && (
              <a href={`/c/${d.certificate}/certificate.pdf`}>
                <Award size={17} />
                Download certificate
              </a>
            )}
            <Link to="/infinia#days">
              <CalendarDays size={17} />
              Programme
            </Link>
            {!d.session?.venue && (
              <Link to="/infinia#campus">
                <MapPin size={17} />
                Campus map
              </Link>
            )}
          </nav>
          {d.ticket && (
            <section className="pass-workshop">
              <div>
                <h2 className="pass-label">{!finished && d.session ? "Your workshop" : "My workshop"}</h2>
                {d.session ? (
                  <>
                    <h3>{d.session.title}</h3>
                    {d.session.instructor && <p>{d.session.instructor}</p>}
                    {workshopRequirements(d.session.prerequisites) && (
                      <p>Requirements: {d.session.prerequisites}</p>
                    )}
                  </>
                ) : (
                  <p>Workshop unavailable. Contact the organisers.</p>
                )}
              </div>
              {d.session && (
                <div>
                  {d.session.starts_at ? (
                    <time dateTime={d.session.starts_at}>
                      {stamp(d.session.starts_at)}
                    </time>
                  ) : (
                    <p>Time to be announced</p>
                  )}
                  {d.session.venue && (
                    <Link to={venueUrl(d.session.venue)}>
                      <MapPin size={17} />
                      {d.session.venue} · Directions
                    </Link>
                  )}
                </div>
              )}
            </section>
          )}
          {d.ticket && (
            <Passport
              checkedIn={d.checkedIn}
              credit={d.workshopCredit}
              finished={finished}
              title={d.session?.title}
            />
          )}
          {!d.certificate && d.ticket && finished && (
            <p>
              Certificate not available yet. Contact the organisers to check
              eligibility.
            </p>
          )}
          <footer className="pass-foot">
            <Link viewTransition to="/my-events">
              My events and waitlist
            </Link>
            <Link viewTransition to="/contact">
              Contact organisers
            </Link>
          </footer>
        </div>
      </main>
    </>
  );
}
