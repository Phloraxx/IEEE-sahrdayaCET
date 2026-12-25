import { Passport } from "@/features/infinia/Passport";
import { venueUrl } from "@/features/infinia/venues";
import { formatDateTime } from "@/lib/dates";
import { GateView } from "@/features/ticket/GateView";
import { useState, useEffect } from "react";
import {
  Form,
  Link,
  useLoaderData,
  useActionData,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { requireUser } from "@/server/auth/session.server";
import { personalSchedule } from "@/server/festival/account.server";
import { switchTrack } from "@/server/festival/booking.server";
import "@/features/infinia/pass.css";
import { AppError } from "@/server/http/errors";
import { MapPin, CalendarPlus, ArrowUpRight } from "lucide-react";
import Navbar from "@/components/Navbar";
export const meta = () => [
  { title: "My INFINIA · IEEE Sahrdaya" },
  { name: "robots", content: "noindex, nofollow" },
];
export const headers = () => ({ "Cache-Control": "private, no-store" });
export async function loader({ request }: LoaderFunctionArgs) {
  const { user } = await requireUser(request);
  return personalSchedule(user.id);
}
export async function action({ request }: ActionFunctionArgs) {
  const { user } = await requireUser(request);
  const form = await request.formData();
  if (form.get("consent") !== "switch")
    return "Confirm the workshop change before continuing.";
  try {
    await switchTrack(user.id, String(form.get("session") || ""));
    return "Workshop saved.";
  } catch (err) {
    if (err instanceof AppError) return err.message;
    throw err;
  }
}
const stamp = (s: string) => `${formatDateTime(s)} IST`;
function Admission({
  ticket,
  state,
}: {
  ticket: string;
  state: Awaited<ReturnType<typeof personalSchedule>>["qrState"];
}) {
  const [failed, setFailed] = useState(false);
  const available = state === "eligible" && !failed;
  return (
    <div className="pass-stub">
      <p className="pass-label">Support ID</p>
      <p className="mb-2 break-all font-mono text-sm font-bold">{ticket}</p>

      {available ? (
        <img
          className="mx-auto mb-3 w-48 max-w-full"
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
      ) : (
        <p role="status" className="mb-3 text-sm">
          {state === "past"
            ? "Check-in has ended."
            : state === "disabled"
              ? "Check-in is not enabled. Your booking is still confirmed."
              : "QR unavailable. Give the help desk your support ID."}
        </p>
      )}
      {failed && state === "eligible" && (
        <button
          type="button"
          className="min-h-11 font-semibold underline"
          onClick={() => setFailed(false)}
        >
          Retry QR code
        </button>
      )}
      {available && <GateView id={ticket} />}
      {available ? (
        <Link
          className="pass-ticket"
          to={`/ticket/${encodeURIComponent(ticket)}`}
        >
          Open ticket <ArrowUpRight size={15} />
        </Link>
      ) : (
        <Link className="pass-ticket" to="/contact">
          Contact the help desk
        </Link>
      )}
    </div>
  );
}
function NextUp({ items }: { items: { label: string; at: string }[] }) {
  const [now, tick] = useState<number>();
  useEffect(() => {
    tick(Date.now());
    const timer = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  if (!now) return null;
  const next = items
    .filter((i) => Date.parse(i.at) > now)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
  if (!next) return null;
  const minutes = Math.ceil((Date.parse(next.at) - now) / 60000);
  return (
    <div className="border-l-2 border-violet-300 pl-4">
      <p className="pass-label">
        Up next ·{" "}
        {minutes >= 1440
          ? `${Math.floor(minutes / 1440)}d ${Math.floor(minutes / 60) % 24}h`
          : minutes >= 60
            ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
            : `${minutes} min`}
      </p>
      <strong>{next.label}</strong>
      <p>
        <time dateTime={next.at}>{stamp(next.at)}</time>
      </p>
    </div>
  );
}
export default function MyInfinia() {
  const d = useLoaderData<typeof loader>();
  const message = useActionData<typeof action>();
  const finished = ["post-event", "archived"].includes(d.mode);
  const [choice, setChoice] = useState("");
  const target = d.choices.find((t) => t.session_id === choice);
  return (
    <>
      <Navbar />
      <main data-page-content tabIndex={-1} className="infinia-pass">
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
            <h1>
              My <span>INFINIA.</span>
            </h1>
          </header>
          <NextUp
            items={[
              ...(d.wait ? [{ label: "Seat offer expires", at: d.wait }] : []),
              ...(d.ticket && d.event && !d.event.time_tbc
                ? [{ label: "Festival starts", at: d.event.date }]
                : []),
              ...(d.session
                ? [{ label: d.session.title, at: d.session.starts_at }]
                : []),
              ...(d.choices.length && d.cutoff
                ? [{ label: "Workshop changes close", at: d.cutoff }]
                : []),
            ]}
          />
          <section className="pass-slip">
            <div className="pass-summary">
              <h2 className="pass-label">
                {d.ticket
                  ? "Pass confirmed"
                  : d.wait
                    ? `Offer expires ${stamp(d.wait)}`
                    : d.waiting
                      ? "On the waitlist"
                      : d.registration
                        ? "Registration status"
                        : "Festival guide"}
              </h2>
              {d.event && (
                <div>
                  <p className="pass-event">{d.event.title}</p>
                  <p>
                    {d.event.time_tbc
                      ? "Start time to be confirmed"
                      : stamp(d.event.date)}
                  </p>
                  <p>{d.event.venue}</p>
                </div>
              )}
              {d.paymentRequired && (
                <p>
                  If you sent money, do not pay twice. Check your payment status
                  or contact support.{" "}
                  {d.checkoutPaused ? "Checkout is paused." : ""}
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
              <div className="pass-links">
                {d.event && (
                  <a href="/my-infinia/calendar.ics">
                    <CalendarPlus size={17} />
                    Add to calendar
                  </a>
                )}
                {d.receipt && (
                  <a href={`/registrations/${d.registration}/receipt.pdf`}>
                    Download receipt
                  </a>
                )}
              </div>
            </div>
            {d.ticket && (
              <Admission key={d.ticket} ticket={d.ticket} state={d.qrState} />
            )}
          </section>
          <div className="pass-links">
            <Link to={venueUrl(d.session?.venue ?? "")}>
              <MapPin size={18} />
              {d.session ? "Find my workshop" : "Campus map & rooms"}
            </Link>
            <Link to="/infinia#days">
              Programme <ArrowUpRight size={15} />
            </Link>
          </div>
          {d.ticket && (d.session || d.choices.length > 0) && (
            <section className="space-y-2">
              <h2 className="text-xl font-bold">My workshop</h2>
              {d.session ? (
                <>
                  <p>
                    {d.session.title} · {d.session.instructor}
                  </p>
                  <p>
                    {stamp(d.session.starts_at)} · {d.session.venue}
                  </p>
                  <p>Requirements: {d.session.prerequisites}</p>
                </>
              ) : (
                <p>Workshop details unavailable. Please contact the help desk.</p>
              )}
              {!!d.choices.length && (
                <Form
                  method="post"
                  key={d.session?.session_id}
                  onChange={(e) => {
                    if (e.target instanceof HTMLSelectElement)
                      setChoice(e.target.value);
                  }}
                >
                  <label>
                    Change before {stamp(d.cutoff!)}
                    <select
                      className="my-3 block w-full border p-3 bg-[#100d19]"
                      required
                      name="session"
                      defaultValue=""
                    >
                      <option value="">Choose a workshop</option>
                      {d.choices
                        .filter((t) => t.session_id !== d.session?.session_id)
                        .map((t) => (
                          <option
                            key={t.session_id}
                            disabled={t.used >= t.capacity}
                            value={t.session_id}
                          >
                            {t.title} · {t.prerequisites} ·{" "}
                            {t.capacity - t.used} left
                          </option>
                        ))}
                    </select>
                  </label>
                  {target && choice !== d.session?.session_id && (
                    <p>
                      {target.title} · {stamp(target.starts_at)} ·{" "}
                      {target.venue}
                    </p>
                  )}
                  <label className="block mb-4" key={choice}>
                    <input
                      required
                      type="checkbox"
                      name="consent"
                      value="switch"
                    />{" "}
                    Release my current place only if the new workshop is booked.
                  </label>
                  <button className="festival-action">
                    Confirm workshop change
                  </button>
                </Form>
              )}
              <p role="status">{message}</p>
            </section>
          )}
          {d.ticket && (
            <Passport
              checkedIn={d.checkedIn}
              credit={d.workshopCredit}
              finished={finished}
              title={d.session?.title}
              starts={d.session?.starts_at}
              ends={d.session?.ends_at}
            />
          )}
          {d.certificate ? (
            <a
              className="block underline"
              href={`/c/${d.certificate}/certificate.pdf`}
            >
              Download certificate
            </a>
          ) : (
            d.ticket &&
            finished && (
              <p>
                No certificate is available yet. Contact organisers for an
                eligibility review.
              </p>
            )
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
