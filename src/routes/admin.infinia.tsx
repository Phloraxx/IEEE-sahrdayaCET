import {
  linkableEvents,
  previewLineup,
} from "@/server/admin/prepare-infinia.server";
import {
  passFeeINR,
  publishWorkshopSchedule,
} from "@/server/festival/lineup.server";
import { formatDateTime } from "@/lib/dates";
import { useEffect, useState } from "react";
import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  useNavigation,
  useRevalidator,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import {
  ArrowRight,
  ChevronRight,
  Ticket,
  UserCheck,
  Users,
  Clock3,
  RefreshCw,
  ScanLine,
  CalendarDays,
  Mail,
  BadgeCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { adminMeta } from "@/lib/admin-meta";
import { requireWorkspace } from "@/server/admin/guard";
import { dashboard, editFestival } from "@/server/admin/festival.server";
import { AppError } from "@/server/http/errors";
export const meta = () => adminMeta("INFINIA");
export const headers = () => ({ "Cache-Control": "private, no-store" });
async function guard(request: Request) {
  const { actor } = await requireWorkspace(request, "events.publish", {
    scope: "branch",
  });
  if (actor.role !== "admin") throw new Response("Forbidden", { status: 403 });
  return actor;
}
export async function loader({ request }: LoaderFunctionArgs) {
  await guard(request);
  const {
    event,
    stats,
    e,
    missing,
    open,
    now,
    history,
    tracks,
    capacity,
    occupied,
  } = await dashboard();
  if (!event || event.is_deleted)
    return {
      event: null,
      now,
      fee: passFeeINR,
      timetable: publishWorkshopSchedule,
      revision: e.revision,
      drafts: e.event_id ? [] : await linkableEvents(),
    };
  return {
    event: { id: event.id, checkIn: Boolean(event.check_in_enabled) },
    stats,
    missing,
    enabled: !!e.sales_enabled,
    start: event.registration_start,
    plan: e.sales_enabled || occupied ? null : await previewLineup(event.id),
    capacity,
    occupied,
    open,
    now,
    fee: passFeeINR,
    timetable: publishWorkshopSchedule,
    revision: e.revision,
    reservation: e.reservation_pause,
    checkout: e.checkout_pause,
    workshops: tracks
      .filter((t) => t.released)
      .map(({ title, used, capacity }) => ({ title, used, capacity })),
    history: history
      .filter((h) =>
        [
          "festival.pause",
          "festival.resume",
          "festival.sales",
          "festival.prepare",
        ].includes(h.action),
      )
      .slice(0, 3),
  };
}
export async function action({ request }: ActionFunctionArgs) {
  const actor = await guard(request);
  if (request.method !== "POST") throw new Response(null, { status: 405 });
  const form = await request.formData();
  const intent = form.get("intent"),
    desk = form.get("desk");
  const pause =
    (intent === "pause" || intent === "resume") &&
    (desk === "reservation" || desk === "checkout");
  if (!pause && intent !== "prepare" && intent !== "link" && intent !== "sales")
    throw new Response("Unsupported operation", { status: 400 });
  const current = await dashboard();
  if (intent !== "link" && (!current.event || current.event.is_deleted))
    throw new Response("Event unavailable", { status: 409 });
  try {
    return await editFestival(actor.id, form);
  } catch (error) {
    if (error instanceof AppError) return { message: error.message };
    throw error;
  }
}
export default function InfiniaDesk() {
  const data = useLoaderData<typeof loader>();
  const reply = useActionData<typeof action>();
  const nav = useNavigation();
  const refresh = useRevalidator();
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const check = () =>
      setStale(
        !navigator.onLine || Date.now() - Date.parse(data.now) > 120_000,
      );
    check();
    const poll = setInterval(check, 15_000);
    window.addEventListener("offline", check);
    window.addEventListener("online", check);
    return () => {
      clearInterval(poll);
      window.removeEventListener("offline", check);
      window.removeEventListener("online", check);
    };
  }, [data.now]);
  const busy = nav.state !== "idle" || refresh.state !== "idle";
  const title = (
    <div className="bd-line bd-hello">
      <h1>INFINIA 3.0</h1>
      <Button
        type="button"
        variant="ghost"
        disabled={busy}
        onClick={() => void refresh.revalidate()}
        aria-label="Refresh festival totals"
      >
        <RefreshCw size={16} />
        {busy ? "Updating…" : "Refresh"}
      </Button>
    </div>
  );
  if (!data.event)
    return (
      <div className="bd-home">
        {title}
        <section className="bd-panel">
          <h2>Registration is closed</h2>
          <p className="my-3">
            No festival event is linked. Bookings and check-in will appear here
            once the event is confirmed.
          </p>
          {data.drafts.length > 0 && (
            <Form method="post" className="my-3 flex flex-wrap gap-3">
              <input type="hidden" name="revision" value={data.revision} />
              <select
                name="event"
                required
                aria-label="Closed INFINIA draft"
                defaultValue=""
              >
                <option value="">Choose closed draft</option>
                {data.drafts.map((d) => (
                  <option value={d.id} key={d.id}>
                    {d.title} · {d.id}
                  </option>
                ))}
              </select>
              <Button name="intent" value="link" disabled={busy}>
                Link this draft permanently
              </Button>
            </Form>
          )}
          <small>Use a closed INFINIA draft dated 16 January 2027.</small>
          <p role="status">{reply?.message}</p>
          <Link className="bd-row" to="/admin/events">
            View events <ArrowRight size={16} />
          </Link>
        </section>
      </div>
    );
  const { stats, event } = data;
  const id = encodeURIComponent(event.id);
  const metrics = [
    { title: "Confirmed", Icon: Ticket, n: stats.confirmed },
    { title: "Pending payment", Icon: Clock3, n: stats.pending },
    { title: "Waitlist", Icon: Users, n: stats.waiting },
    { title: "Checked in", Icon: UserCheck, n: stats.checked },
  ];
  const links = [
    {
      to: `/admin/events/registrations?event=${id}`,
      title: "Registrations",
      note: "Find a participant or check a payment",
      Icon: Ticket,
    },
    ...(event.checkIn
      ? [
          {
            to: `/admin/check-in?event=${id}`,
            title: "Check-in",
            note: "Scan a ticket or look up a name",
            Icon: ScanLine,
          },
        ]
      : []),
    {
      to: `/admin/events/${id}`,
      title: "Event and sessions",
      note: "View the programme and attendance",
      Icon: CalendarDays,
    },
    {
      to: `/admin/events/certificates?event=${id}`,
      title: "Certificates",
      note: "Review eligibility",
      Icon: BadgeCheck,
    },
  ];
  return (
    <div className="bd-home" aria-busy={busy}>
      {title}
      <div className="bd-line flex-wrap">
        <strong>
          {data.reservation
            ? "Reservations paused"
            : data.open
              ? "Registration open"
              : "Registration closed"}
        </strong>
        <span>As of {formatDateTime(data.now)} IST</span>
      </div>
      {stale && (
        <p
          role="status"
          className="rounded-xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900"
        >
          Totals may be out of date. Check your connection and refresh before
          acting.
        </p>
      )}
      <section className="bd-panel space-y-3">
        <div className="bd-line flex-wrap">
          <div>
            <h2>Registration & workshops</h2>
            <small>
              {data.start ? `${formatDateTime(data.start)} IST · ` : ""}One
              choice per pass · 6 × 50 · ₹{data.fee} shown at registration
            </small>
          </div>
          <Form method="post">
            <input type="hidden" name="revision" value={data.revision} />
            <input
              type="hidden"
              name="enable"
              value={data.enabled ? "no" : "yes"}
            />
            <Button
              name="intent"
              value="sales"
              disabled={busy || (!data.enabled && data.missing.length > 0)}
              variant={data.enabled ? "outline" : "default"}
            >
              {data.enabled
                ? "Turn registration off"
                : "Enable within booking window"}
            </Button>
          </Form>
        </div>
        {!!data.missing.length && (
          <details>
            <summary className="cursor-pointer">
              {data.missing.length} checks remaining
            </summary>
            <ul className="ml-5 list-disc py-2">
              {data.missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </details>
        )}
        {data.plan && (
          <details>
            <summary className="cursor-pointer">
              One-time setup · review pass and workshops
            </summary>
            <p className="mt-3">{data.plan.terms}</p>
            <p>{data.plan.eligibility || "Eligibility not set."}</p>
            <p>
              Final choice at registration. Rooms and times:{" "}
              {data.timetable ? "published" : "hidden"}.
            </p>
            {data.plan.workshops.map((w, i) => (
              <p className="my-2 text-sm" key={i}>
                {i + 1}. {w.title || "Not set"} ·{" "}
                {w.session
                  ? `${w.session.venue} · ${formatDateTime(w.session.starts_at)} IST`
                  : "No matching session"}{" "}
                · {w.instructor} · {w.prerequisites}
              </p>
            ))}
            {!data.plan.complete && (
              <small>
                Complete lineup.server.ts and match all six titles in Event and
                sessions.
              </small>
            )}
            <Form method="post" className="mt-3">
              <input type="hidden" name="revision" value={data.revision} />
              <Button
                disabled={busy || !data.plan.complete}
                name="intent"
                value="prepare"
              >
                Approve setup · keep sales off
              </Button>
            </Form>
          </details>
        )}
        <p role="status" className="text-sm">
          {reply?.message}
        </p>
      </section>
      {data.capacity > 0 && (
        <div className="bd-panel">
          <div className="bd-line">
            <strong>Places in use</strong>
            <span>
              {data.occupied} / {data.capacity}
            </span>
          </div>
          <progress
            className="mt-2 w-full accent-[#00629b]"
            aria-label="Places in use"
            value={data.occupied}
            max={data.capacity}
          />
          <small>
            Includes active reservations. Pending payment is not admission.
          </small>
        </div>
      )}
      <dl className="bd-stats bd-panel" aria-label="Festival totals">
        {metrics.map(({ title, Icon, n }) => (
          <div key={title}>
            <dt>
              <Icon size={16} />
              {title}
            </dt>
            <dd>{n.toLocaleString("en-IN")}</dd>
          </div>
        ))}
      </dl>
      <div className="bd-grid">
        <div>
          <section className="bd-panel">
            <h2>Participant desk</h2>
            {links.map(({ to, title, note, Icon }) => (
              <Link className="bd-row" to={to} key={to}>
                <Icon size={18} />
                <div>
                  {title}
                  <small>{note}</small>
                </div>
                <ChevronRight size={16} />
              </Link>
            ))}
          </section>
          {data.workshops.length > 0 && (
            <section className="bd-panel">
              <h2>Workshop places</h2>
              {data.workshops.map((t, i) => (
                <div key={i} className="bd-line py-2">
                  <span>{t.title}</span>
                  <b>
                    {t.used} / {t.capacity}
                  </b>
                </div>
              ))}
            </section>
          )}
        </div>
        <div>
          <section className="bd-panel">
            <h2>Payments and mail</h2>
            {stats.review > 0 && (
              <Link className="bd-row" to={`/admin/events/${id}?tab=payments`}>
                Review payment evidence <ChevronRight size={16} />
              </Link>
            )}
            {stats.queued > 0 && (
              <Link className="bd-row" to="/admin/mail">
                Open branch mail queue <ChevronRight size={16} />
              </Link>
            )}
            <div className="bd-line py-3">
              <span>Collected</span>
              <b>
                {(stats.collected / 100).toLocaleString("en-IN", {
                  style: "currency",
                  currency: "INR",
                })}
              </b>
            </div>
            <div className="bd-line py-2">
              <span>Net after refunds</span>
              <b>₹{((stats.collected - stats.refunded) / 100).toFixed(2)}</b>
            </div>
            {stats.refunded > 0 && (
              <div className="bd-line py-2">
                <span>Refunded</span>
                <b>₹{(stats.refunded / 100).toFixed(2)}</b>
              </div>
            )}
            <div className="bd-line py-2">
              <span>Payments to review</span>
              <b>{stats.review}</b>
            </div>
            <div className="bd-line py-2">
              <span>
                <Mail size={15} /> Mail outstanding
              </span>
              <b>{stats.queued}</b>
            </div>
          </section>
          <section className="bd-panel">
            <h2>Service controls</h2>
            <small>
              Pausing does not revoke passes or stop payment confirmation.
            </small>
            {(["reservation", "checkout"] as const).map((desk) => {
              const reason = data[desk],
                label = desk === "reservation" ? "Reservations" : "Checkout";
              return (
                <details
                  className="mt-3 border-t pt-3"
                  key={`${desk}-${data.revision}`}
                >
                  <summary className="cursor-pointer py-1 font-medium">
                    {label}
                    {reason ? " · Paused" : ""}
                  </summary>
                  <Form method="post" className="mt-2 grid gap-3">
                    <input type="hidden" name="desk" value={desk} />
                    <input
                      type="hidden"
                      name="revision"
                      value={data.revision}
                    />
                    {reason ? (
                      <p className="text-sm wrap-anywhere">{reason}</p>
                    ) : (
                      <label className="text-sm">
                        Reason for pausing
                        <input
                          className="mt-1 block w-full rounded-lg border p-2"
                          required
                          name="reason"
                          maxLength={200}
                        />
                      </label>
                    )}
                    <Button
                      variant={reason ? "outline" : "destructive"}
                      name="intent"
                      disabled={busy}
                      value={reason ? "resume" : "pause"}
                    >
                      {reason ? "Resume" : "Pause"} {label.toLowerCase()}
                    </Button>
                  </Form>
                </details>
              );
            })}
          </section>
          {data.history.length > 0 && (
            <section className="bd-panel">
              <h2>Recent changes</h2>
              {data.history.map((h, i) => (
                <p className="mt-3 text-sm wrap-anywhere" key={i}>
                  {h.note.replace("_pause:", ":")}
                  <small>
                    {h.name} · {formatDateTime(h.created_at)} IST
                  </small>
                </p>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
