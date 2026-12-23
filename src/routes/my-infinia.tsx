import { useState } from "react";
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
import { published } from "@/server/festival/edition.server";
import { AppError } from "@/server/http/errors";
import { edition, istInput } from "@/lib/festival";
import Navbar from "@/components/Navbar";
export const meta = () => [
  { title: "My INFINIA · IEEE Sahrdaya" },
  { name: "robots", content: "noindex, nofollow" },
];
export const headers = () => ({ "Cache-Control": "private, no-store" });
export async function loader({ request }: LoaderFunctionArgs) {
  const { user } = await requireUser(request);
  return {
    ...(await personalSchedule(user.id)),
    updates: (await published(edition, Date.now())).filter((x) =>
      ["Directions", "Updates", "Recap", "Feedback", "Food", "Travel"].includes(
        x.section,
      ),
    ),
  };
}
export async function action({ request }: ActionFunctionArgs) {
  const { user } = await requireUser(request);
  const form = await request.formData();
  try {
    await switchTrack(user.id, String(form.get("session") || ""));
    return "Workshop saved.";
  } catch (err) {
    if (err instanceof AppError) return err.message;
    throw err;
  }
}
const stamp = (s: string) => `${istInput(s).replace("T", " ")} IST`;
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
    <div className="rounded-2xl bg-white p-4 text-center text-slate-900">
      {available ? (
        <img
          className="mx-auto mb-3 w-52 max-w-full"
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
      <p className="text-sm text-slate-600">Support ID</p>
      <p className="mb-3 break-all font-mono font-bold">{ticket}</p>
      {available ? (
        <Link
          className="font-bold text-violet-900 underline"
          to={`/ticket/${encodeURIComponent(ticket)}`}
        >
          Show my ticket ↗
        </Link>
      ) : (
        <Link className="font-bold text-violet-900 underline" to="/contact">
          Contact the help desk
        </Link>
      )}
    </div>
  );
}
export default function MyInfinia() {
  const d = useLoaderData<typeof loader>();
  const message = useActionData<typeof action>();
  return (
    <>
      <Navbar />
      <main
        data-page-content
        tabIndex={-1}
        className="mx-auto max-w-2xl space-y-7 px-5 pt-10 pb-32 text-slate-900 md:pt-32"
      >
        <header>
          <Link to="/infinia" className="font-bold text-violet-800">
            INFINIA 3.0 / {d.mode}
          </Link>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight">
            My INFINIA
          </h1>
        </header>
        <section className="space-y-4 rounded-3xl bg-[#231447] p-6 text-white">
          <h2 className="text-xl font-semibold">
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
          {d.ticket && (
            <Admission key={d.ticket} ticket={d.ticket} state={d.qrState} />
          )}
          {d.paymentRequired && (
            <p>
              If you sent money, do not pay twice. Check your payment status or
              contact support. {d.checkoutPaused ? "Checkout is paused." : ""}
            </p>
          )}
          {d.reference && <p>Support ID: {d.reference}</p>}
          {d.lastCheck && <p>Last checked: {stamp(d.lastCheck)}</p>}
          {d.paymentRequired && (
            <Link className="block underline" to={`/payment/${d.registration}`}>
              {d.action.label}
            </Link>
          )}
          {d.receipt && (
            <a
              className="block underline"
              href={`/registrations/${d.registration}/receipt.pdf`}
            >
              Download receipt
            </a>
          )}
          {d.action.href !== "/my-infinia" && (
            <Link className="block underline" to={d.action.href}>
              {d.action.label}
            </Link>
          )}
        </section>
        {d.event && (
          <section>
            <h2 className="text-xl font-bold">{d.event.title}</h2>
            <p>
              {stamp(d.event.date)} · {d.event.venue}
            </p>
            <a className="underline" href="/my-infinia/calendar.ics">
              Add festival and confirmed workshop to calendar
            </a>
          </section>
        )}
        {d.ticket && (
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
              </>
            ) : (
              <p>No published assignment yet. A saved plan is not a booking.</p>
            )}
            {!!d.choices.length && (
              <Form method="post">
                <label>
                  Change before {stamp(d.cutoff!)}
                  <select
                    className="my-3 block w-full rounded-lg border p-3"
                    required
                    name="session"
                    defaultValue={d.session?.session_id ?? ""}
                  >
                    <option value="">Choose a workshop</option>
                    {d.choices.map((t) => (
                      <option
                        key={t.session_id}
                        disabled={t.used >= t.capacity}
                        value={t.session_id}
                      >
                        {t.title} · {t.prerequisites} · {t.capacity - t.used}{" "}
                        left
                      </option>
                    ))}
                  </select>
                </label>
                <button className="rounded-lg bg-violet-900 p-3 font-bold text-white">
                  Save workshop
                </button>
              </Form>
            )}
            <p role="status">{message}</p>
          </section>
        )}
        {d.updates.map((x, i) => (
          <section key={i}>
            <h2 className="font-bold">{x.section}</h2>
            <p>{x.copy}</p>
          </section>
        ))}
        {d.certificate ? (
          <a
            className="block underline"
            href={`/c/${d.certificate}/certificate.pdf`}
          >
            Download certificate
          </a>
        ) : (
          d.ticket &&
          ["post-event", "archived"].includes(d.mode) && (
            <p>
              No certificate is available yet. Contact organisers for an
              eligibility review.
            </p>
          )
        )}
        <footer className="flex flex-wrap gap-6 font-bold text-[#00629B] underline">
          <Link to="/my-events">My events and waitlist</Link>
          <Link to="/contact">Contact organisers</Link>
        </footer>
      </main>
    </>
  );
}
