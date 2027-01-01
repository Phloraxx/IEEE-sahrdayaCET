import { FestivalSetup } from "@/features/admin/FestivalSetup";
import { ReferralDesk } from "@/features/admin/ReferralDesk";
import { interestReport } from "@/server/festival/interest.server";
import { referralReport } from "@/server/festival/referrals.server";
import { infiniaPilot } from "@/server/payments/paygate";
import { infiniaLab } from "@/server/payments/infinia-lab.server";
import { Tabs, Progress, Switch } from "radix-ui";
import { Card } from "@/components/ui/card";
import "@fontsource-variable/manrope";
import { motion, useReducedMotion } from "framer-motion";
import { memberFeeINR } from "@/server/festival/lineup.server";
import "@/features/admin/festival-board.css";
import {
  linkableEvents,
  previewLineup,
} from "@/server/admin/prepare-infinia.server";
import { passFeeINR } from "@/server/festival/lineup.server";
import { formatDateTime } from "@/lib/dates";
import { useEffect, useState } from "react";
import {
  Form,
  Link,
  useSearchParams,
  useActionData,
  useLoaderData,
  useNavigation,
  useSubmit,
  useRevalidator,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import {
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
    display,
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
      memberFee: memberFeeINR,
      timetable: display.timetable,
      revision: e.revision,
      drafts: e.event_id ? [] : await linkableEvents(),
    };
  return {
    interest: await interestReport(event.id),
    referrals: await referralReport(event.id),
    event: { id: event.id, checkIn: Boolean(event.check_in_enabled) },
    lab: infiniaLab(event.id),
    pilot: infiniaPilot(event.id),
    mailMode:
      process.env.MAIL_DELIVERY_MODE?.trim().toLowerCase() || "disabled",
    stats,
    missing:
      !event.registration_open && event.registration_mode === "internal"
        ? missing.filter(
            (item) => item !== "Internal registration enabled on event",
          )
        : missing,
    display,
    waitlist: Boolean(event.waitlist_enabled),
    enabled: !!e.sales_enabled && !!event.registration_open,
    scanners: tracks.filter(
      (t) => t.released && t.attendance_enabled && t.check_in_enabled,
    ).length,
    start: event.registration_start,
    deadline: event.registration_deadline,
    plan: e.sales_enabled || occupied ? null : await previewLineup(event.id),
    capacity,
    occupied,
    open,
    now,
    fee: passFeeINR,
    memberFee: memberFeeINR,
    timetable: display.timetable,
    revision: e.revision,
    reservation: e.reservation_pause,
    checkout: e.checkout_pause,
    workshops: tracks
      .filter((t) => t.released)
      .map(({ title, used, capacity }) => ({ title, used, capacity })),
    history: history
      .filter((h) =>
        [
          "festival.toggle",
          "festival.pause",
          "festival.resume",
          "festival.sales",
          "festival.prepare",
          "festival.setup",
        ].includes(h.action),
      )
      .slice(0, 8),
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
  if (
    intent !== "toggle" &&
    !pause &&
    intent !== "setup" &&
    intent !== "prepare" &&
    intent !== "referrals" &&
    intent !== "link" &&
    intent !== "sales"
  )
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
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "";
  const reduced = useReducedMotion();
  const data = useLoaderData<typeof loader>();
  const reply = useActionData<typeof action>();
  const nav = useNavigation();
  const refresh = useRevalidator();
  const submit = useSubmit();
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const check = () => setStale(!navigator.onLine);
    check();

    window.addEventListener("offline", check);
    window.addEventListener("online", check);
    return () => {
      window.removeEventListener("offline", check);
      window.removeEventListener("online", check);
    };
  }, [data.now]);
  const busy = nav.state !== "idle" || refresh.state !== "idle";
  const title = (
    <div className="bd-line bd-hello flex-wrap">
      <div>
        <small>16–17 Jan 2027</small>
        <h1>INFINIA 3.0</h1>
      </div>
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
      <div className="bd-home festivalDesk">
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
            View events
          </Link>
        </section>
      </div>
    );
  const { stats, event } = data;
  const id = encodeURIComponent(event.id);
  type Control =
    | "sales"
    | "checkout"
    | "reservation"
    | "scanners"
    | "entry"
    | "waitlist"
    | keyof typeof data.display;
  const switchRow = (
    key: Control,
    label: string,
    checked: boolean,
    hint: string,
    locked = false,
  ) => {
    const pending = nav.formData?.get("desk") === key;
    return (
      <div className="deskSwitch">
        <label htmlFor={`gate-${key}`}>
          {label}
          <small id={`info-${key}`}>{hint}</small>
        </label>
        <Switch.Root
          id={`gate-${key}`}
          aria-label={label}
          aria-describedby={`info-${key}`}
          checked={pending ? nav.formData?.get("enable") === "yes" : checked}
          disabled={busy || stale || locked}
          onCheckedChange={(on) =>
            void submit(
              {
                intent:
                  key === "sales"
                    ? "sales"
                    : key === "reservation" || key === "checkout"
                      ? on
                        ? "resume"
                        : "pause"
                      : "toggle",
                desk: key,
                enable: on ? "yes" : "no",
                revision: String(data.revision),
              },
              { method: "post", preventScrollReset: true },
            )
          }
        >
          <Switch.Thumb />
        </Switch.Root>
      </div>
    );
  };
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
      Icon: Ticket,
    },
    {
      to: `/admin/events/${id}?tab=settings`,
      title: "Edit event",
      Icon: CalendarDays,
    },
    ...(event.checkIn
      ? [
          {
            to: `/admin/check-in?event=${id}`,
            title: "Check-in",
            Icon: ScanLine,
          },
        ]
      : []),
    {
      to: `/admin/events/certificates?event=${id}`,
      title: "Certificates",
      Icon: BadgeCheck,
    },
  ];
  return (
    <div className="bd-home festivalDesk" aria-busy={busy}>
      {title}
      {stale && (
        <p
          role="status"
          className="rounded-xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900"
        >
          You’re offline. Reconnect to make changes.
        </p>
      )}
      <nav className="flex flex-wrap gap-2" aria-label="Festival tools">
        {links.map(({ to, title, Icon }) => (
          <Button key={to} asChild size="sm" variant="outline">
            <Link to={to}>
              <Icon size={15} />
              {title}
            </Link>
          </Button>
        ))}
      </nav>
      <Card className="gateBar">
        <div>
          <span
            className="liveSignal"
            data-live={data.open && !data.reservation && !data.checkout}
          >
            {data.reservation
              ? "Reservations paused"
              : data.checkout
                ? "Checkout paused"
                : data.open
                  ? "Registration open"
                  : data.enabled && data.start && Date.parse(data.start) > Date.parse(data.now)
                    ? "Registration scheduled"
                    : data.enabled && data.missing.length ? "Registration blocked" : "Registration closed"}
          </span>
          <h2>
            {data.occupied} <span>of {data.capacity} places in use</span>
          </h2>
          <Meter
            label="Places in use"
            used={data.occupied}
            max={data.capacity}
          />
          <small>Updated {formatDateTime(data.now)} IST</small>
        </div>
        <div>
          {switchRow(
            "sales",
            "Registration",
            data.enabled,
            "Follows the booking window",
            false,
          )}
          {switchRow(
            "reservation",
            "Reservations",
            !data.reservation,
            "Pause new bookings. Existing holds can still pay.",
          )}
          {switchRow(
            "entry",
            "Entry QR",
            event.checkIn,
            "Allow entry scans. Confirmed tickets still show their QR.",
          )}
          {switchRow(
            "scanners",
            "Workshop scanners",
            event.checkIn &&
              data.scanners > 0 &&
              data.scanners === data.workshops.length,
            !event.checkIn
              ? `Paused · Entry QR off · ${data.scanners} configured`
              : `${data.scanners} of ${data.workshops.length} enabled`,
            !data.workshops.length || !event.checkIn,
          )}
          <small>
            Standard ₹{data.fee} · IEEE ₹{data.memberFee}
          </small>
        </div>
      </Card>
      <div className="setupLine">
        <small>
          {data.pilot ? "Real UPI · staging-only passes" : data.lab
            ? "UPI sandbox · No real payments"
            : data.start
              ? `Opens ${formatDateTime(data.start)} IST`
              : "Opens when scheduled"}{" "}
        </small>{" "}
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
            {!data.workshops.length && !data.plan.complete ? (
              <FestivalSetup busy={busy || stale} revision={data.revision} start={data.start} deadline={data.deadline} />
            ) : (
              <>
                {data.workshops.map((w, i) => (
                  <p key={w.title}>{i + 1}. {w.title} · {w.capacity} seats</p>
                ))}
                {data.plan.complete && (
                  <Form method="post" className="mt-3">
                    <input type="hidden" name="revision" value={data.revision} />
                    <Button disabled={busy || stale} name="intent" value="prepare">Approve setup · keep sales off</Button>
                  </Form>
                )}
              </>
            )}
          </details>
        )}
        <p role="status" className="text-sm">
          {busy ? "Saving…" : reply?.message}
        </p>
      </div>

      <Tabs.Root
        value={["overview", "money", "referrals"].includes(tab) ? tab : "services"}
        activationMode="manual"
        onValueChange={(value) => {
          const next = new URLSearchParams(params);
          if (value === "services") next.delete("tab");
          else next.set("tab", value);
          setParams(next, { replace: true, preventScrollReset: true });
        }}
      >
        <Tabs.List className="festivalViews" aria-label="Desk views">
          <Tabs.Trigger value="services">Controls</Tabs.Trigger>
          <Tabs.Trigger value="overview">Overview</Tabs.Trigger>
          <Tabs.Trigger value="money">
            Payments & mail{stats.review > 0 ? ` (${stats.review})` : ""}
          </Tabs.Trigger>
          <Tabs.Trigger value="referrals">Referrals</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="referrals">
          <ReferralDesk rows={data.referrals} revision={data.revision} busy={busy || stale} />
        </Tabs.Content>
        <Tabs.Content value="overview">
          <div className="pulseGrid" aria-label="Festival totals">
            {metrics.map(({ title, Icon, n }, i) => (
              <Card key={title}>
                <span>
                  <Icon size={16} />
                  {title}
                </span>
                <motion.strong
                  key={n}
                  initial={reduced ? false : { y: 5, opacity: 0 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04 }}
                >
                  {n.toLocaleString("en-IN")}
                </motion.strong>
              </Card>
            ))}
          </div>
          <Card>
            <details>
              <summary className="cursor-pointer font-semibold">Pass interest · {data.interest.length}</summary>
              <p className="my-2 text-sm text-muted-foreground">Opted in after sell-out. Contact manually if passes reopen. No seats are held.</p>
              <ul className="divide-y">
                {data.interest.map(person => <li key={person.email} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>{person.name}</span><span className="break-all">{person.email}</span>
                </li>)}
              </ul>
            </details>
          </Card>
          <Card className="trackBoard">
            <h2>Workshop places</h2>
            {!data.workshops.length && <p>Complete setup to see tracks.</p>}
            {data.workshops.map((t, i) => (
              <div className="orbitRow" key={i}>
                <i
                  aria-hidden="true"
                  style={{ backgroundPosition: `${i * 20}% center` }}
                />
                <div>
                  <div className="bd-line">
                    <strong>{t.title}</strong>
                    <span>
                      {t.used} / {t.capacity}
                    </span>
                  </div>
                  <Meter label={t.title} used={t.used} max={t.capacity} />
                </div>
              </div>
            ))}
          </Card>
        </Tabs.Content>
        <Tabs.Content value="money">
          {" "}
          <section className="bd-panel">
            <h2>Payments and mail</h2>
            {data.mailMode !== "live" && (
              <p className="text-sm text-muted-foreground">
                {data.pilot && data.mailMode === "allowlist" ? "Paid pilot tickets go to verified participant inboxes. Other mail remains restricted." : data.mailMode === "allowlist"
                  ? "Test mail only. Other addresses stay queued."
                  : data.mailMode === "redirect"
                    ? "Mail goes to the test inbox."
                    : "Email delivery is off."}
              </p>
            )}
            {stats.review > 0 && (
              <Link className="bd-row" to={`/admin/events/${id}?tab=payments`}>
                Review payment evidence <ChevronRight size={16} />
              </Link>
            )}
            {stats.queued > 0 && (
              <Link className="bd-row" to={`/admin/mail?event=${id}`}>
                Open mail queue <ChevronRight size={16} />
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
        </Tabs.Content>
        <Tabs.Content value="services">
          <div className="toggleDeck">
            <Card>
              <h2>
                <Ticket size={19} /> Registration & entry
              </h2>
              {switchRow(
                "checkout",
                "Checkout",
                !data.checkout,
                "Start new payments",
              )}
              {switchRow(
                "waitlist",
                "Waitlist",
                data.waitlist,
                "Off: collect interest only. On: reserve released passes for people in line.",
              )}
            </Card>
            <Card>
              <h2>
                <CalendarDays size={19} /> Festival page
              </h2>
              {switchRow(
                "prices",
                "Pass prices",
                data.display.prices,
                `Show ₹${data.fee} and ₹${data.memberFee} while open`,
              )}
              {switchRow(
                "instructors",
                "Instructor names",
                data.display.instructors,
                "Show on workshop cards",
              )}
              {switchRow(
                "timetable",
                "Rooms & timings",
                data.display.timetable,
                "Show the schedule",
              )}
            </Card>
          </div>
          <div className="deskFoot">
            <Link to="/infinia" target="_blank">
              Preview festival
            </Link>
            <details>
              <summary>Recent changes</summary>
              {data.history.map((h, i) => (
                <div key={i} className="deskLog">
                  {h.note.replace("_pause:", ":")}
                  <small>
                    {h.name} · {formatDateTime(h.created_at)} IST
                  </small>
                </div>
              ))}
            </details>
          </div>
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
function Meter({
  label,
  used,
  max,
}: {
  label: string;
  used: number;
  max: number;
}) {
  const scale = Math.min(1, used / (max || 1));
  return (
    <Progress.Root
      className="seatMeter"
      value={used}
      max={max || 1}
      aria-label={label}
    >
      <Progress.Indicator style={{ transform: `scaleX(${scale})` }} />
    </Progress.Root>
  );
}
