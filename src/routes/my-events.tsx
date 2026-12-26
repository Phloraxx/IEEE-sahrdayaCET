import { useEffect, useState } from "react";
import {
  motion,
  MotionConfig,
  AnimatePresence,
  LayoutGroup,
} from "framer-motion";
import { ToggleGroup } from "radix-ui";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { AnimatedCounter } from "@/components/ui/animated-counter";
import { TicketScene } from "@/features/my-events/ticket-scene";
import { getEdition } from "@/server/festival/edition.server";
import {
  CalendarDays,
  ArrowUpRight,
  Search,
  ChevronRight,
  LogIn,
  CircleHelp,
} from "lucide-react";
import "@/features/my-events/wallet.css";
import { Link, useFetcher, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CalendarPlus,
  CheckCircle2,
  Clock3,
  ExternalLink,
  MapPin,
  ReceiptText,
  Ticket,
} from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { getSessionUser } from "@/server/auth/session.server";
import {
  listMyEvents as listMyEventsServer,
  type MyEventItem,
  type MyEventsResponse,
} from "@/server/registration/status";
import { cancelRegistration } from "@/server/registration/cancel";
import { leaveWaitlist } from "@/server/registration/attendee-surfaces";
import { AppError } from "@/server/http/errors";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime, formatEventTime } from "@/lib/dates";

/**
 * The attendee record, read on the server.
 *
 * Anonymous callers get the sign-in prompt from the same loader (no redirect:
 * the page explains itself), signed-in callers get their registrations. Writes
 * are intents on this route: cancel and leave-waitlist.
 */
export const headers = () => ({ "Cache-Control": "private, no-store" });
export async function loader({ request }: LoaderFunctionArgs) {
  const context = await getSessionUser(request);
  if (!context) return { authenticated: false as const, data: null };
  const data = await listMyEventsServer(context.user.id);
  const festivalId = (await getEdition())?.event_id;
  return {
    authenticated: true as const,
    data,
    festivalId: [...data.items, ...data.waitlist].some((i) => i.event.id === festivalId)
      ? festivalId
      : null,
    asOf: Date.now(),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const context = await getSessionUser(request);
  if (!context) return { ok: false, error: "Sign in required" };
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  try {
    if (intent === "cancel") {
      const result = await cancelRegistration({
        registrationId: String(form.get("registrationId") ?? ""),
        userId: context.user.id,
        reason: String(form.get("reason") ?? ""),
      });
      if (!result.ok) return { ok: false, error: result.error };
      return {
        ok: true,
        message:
          result.action === "refund_requested"
            ? "Refund request sent"
            : "Registration cancelled",
      };
    }
    if (intent === "leave-waitlist") {
      await leaveWaitlist(
        { id: context.user.id, role: context.user.role },
        String(form.get("eventId") ?? ""),
      );
      return { ok: true, message: "Left the waitlist" };
    }
    return { ok: false, error: `Unknown command: ${intent}` };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message };
    throw error;
  }
}

type MyEventWaitlistItem = MyEventsResponse["waitlist"][number];

export const meta = () => [
  { title: "My Events | IEEE Sahrdaya" },
  { name: "robots", content: "noindex,nofollow" },
];
function financialException(item: MyEventItem) {
  return (
    item.registration.status === "cancelled" &&
    item.registration.paymentStatus === "paid"
  );
}

function isPublicEventRecord(item: MyEventItem) {
  return (
    !item.event.isArchived &&
    (item.event.status === "published" || item.event.status === "completed")
  );
}

function needsAction(item: MyEventItem) {
  return (
    item.registration.paymentRequired ||
    item.registration.manualReview ||
    financialException(item)
  );
}

function eventLocation(item: MyEventItem) {
  if (item.event.attendanceMode === "online") return "Online";
  return (
    item.event.venue || item.event.locationAddress || "Venue to be confirmed"
  );
}

function attendanceLabel(item: MyEventItem) {
  const attendance = item.attendance;
  if (attendance.mode === "sessions") {
    return `${attendance.attendedSessions}/${attendance.totalSessions} sessions attended`;
  }
  return attendance.checkedIn
    ? "Attendance recorded"
    : "No attendance recorded";
}

function paymentLabel(item: MyEventItem) {
  if (item.registration.manualReview) return "Payment under review";
  if (item.registration.paymentRequired) return "Payment required";
  if (item.registration.paymentStatus === "paid") return "Paid";
  if (item.registration.paymentStatus === "refunded") return "Refunded";
  return item.registration.status === "confirmed"
    ? "Confirmed"
    : item.registration.status;
}
function CancellationDialog({
  item,
  pending,
  onClose,
  onSubmit,
}: {
  item: MyEventItem | null;
  pending: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => void;
}) {
  const refund = item?.cancellation.mode === "refund_request";
  return (
    <Dialog
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {refund ? "Request cancellation and refund" : "Cancel registration"}
          </DialogTitle>
          <DialogDescription>
            {refund
              ? "This sends a request to the event finance team. Your paid registration stays valid until a refund is actually completed."
              : "This releases your place immediately. An unpaid payment session, if any, will be closed."}
          </DialogDescription>
        </DialogHeader>
        {item?.cancellation.deadline && (
          <p className="text-xs text-black/58">
            Available until {formatDateTime(item.cancellation.deadline)}.
          </p>
        )}
        {refund && item?.cancellation.refundPolicy && (
          <div className="border-l-2 border-[#00629B] pl-3 text-sm leading-6 text-black/60">
            <strong className="text-black/75">Refund policy:</strong>{" "}
            {item.cancellation.refundPolicy}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Keep registration
          </Button>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() => onSubmit("")}
          >
            {pending
              ? "Saving…"
              : refund
                ? "Send refund request"
                : "Cancel registration"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const spring = { type: "spring", stiffness: 400, damping: 35 } as const;
const lift = { rest: {}, show: { transition: { staggerChildren: 0.06 } } };
const slide = { rest: { y: 8 }, show: { y: 0, transition: spring } };
function ended(item: MyEventItem) {
  return (
    item.ended ||
    item.event.isArchived ||
    item.event.status === "completed" ||
    item.event.status === "cancelled" ||
    item.registration.status === "cancelled"
  );
}
function validPass({ registration: r, event }: MyEventItem) {
  return (
    r.status === "confirmed" &&
    !r.manualReview &&
    ["paid", "not_required"].includes(r.paymentStatus) &&
    !!r.ticketId &&
    event.status !== "cancelled"
  );
}
function DateStamp({ date }: { date: string }) {
  const instant = new Date(date);
  if (!Number.isFinite(instant.getTime())) return <CalendarDays aria-hidden />;
  const part = (option: Intl.DateTimeFormatOptions) =>
    instant.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", ...option });
  return (
    <time className="wallet-date" dateTime={date}>
      <span>{part({ weekday: "short" })}</span>
      <b>{part({ day: "2-digit" })}</b>
      <span>
        {part({ month: "short" })} {part({ year: "numeric" })}
      </span>
    </time>
  );
}
function WaitlistSection({
  festivalId,
  items,
  pending,
  asOf,
  onLeave,
}: {
  festivalId?: string | null;
  items: MyEventWaitlistItem[];
  pending: boolean;
  asOf: number;
  onLeave: (id: string) => void;
}) {
  const [now, setNow] = useState(asOf);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const next = Math.min(
      ...items
        .filter((i) => i.entry.status === "offered")
        .map((i) => Date.parse(i.entry.offerExpiresAt))
        .filter((t) => t > now),
    );
    const timer = Number.isFinite(next)
      ? window.setTimeout(
          refresh,
          Math.min(2147483647, Math.max(1, next - Date.now() + 10)),
        )
      : undefined;
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [items, now]);
  return (
    <section className="wallet-group">
      <h2>Waitlist.</h2>
      {items.map(({ entry, event }) => {
        const festival = event.id === festivalId;
        const expired =
          entry.status === "offered" &&
          !(Date.parse(entry.offerExpiresAt) > now);
        const offered = entry.status === "offered" && !expired;
        return (
          <article key={entry.id} className="wallet-queue">
            <div>
              <b className="wallet-label">
                {expired
                  ? "Offer expired"
                  : offered
                    ? "A seat is reserved for you"
                    : entry.position > 0
                      ? `Position ${entry.position}`
                      : "Waiting"}
              </b>
              <h3>
                <Link viewTransition to={festival ? "/infinia" : `/events/${event.slug}`}>{event.title}</Link>
              </h3>
              <p>
                {formatDate(event.date)} {event.venue && ` · ${event.venue}`}
              </p>
              {offered && (
                <p>Claim by {formatDateTime(entry.offerExpiresAt)} IST.</p>
              )}
            </div>
            <div className="wallet-buttons">
              {offered && (
                <Button asChild>
                  <Link viewTransition to={`/register/${event.id}`}>
                    Claim seat <ArrowRight />
                  </Link>
                </Button>
              )}
              {!expired && (
                <Button
                  variant="ghost"
                  disabled={pending}
                  onClick={() => onLeave(event.id)}
                >
                  Leave waitlist
                </Button>
              )}
            </div>
          </article>
        );
      })}
    </section>
  );
}
function Status({ item }: { item: MyEventItem }) {
  const cancelled =
    item.event.status === "cancelled" ||
    item.registration.status === "cancelled";
  const label = cancelled
    ? item.registration.paymentStatus === "refunded"
      ? "Refunded"
      : "Cancelled"
    : paymentLabel(item);
  return (
    <Badge
      className="wallet-status"
      variant="outline"
      data-state={
        cancelled ? "closed" : needsAction(item) ? "attention" : "normal"
      }
    >
      {!cancelled && !needsAction(item) && <CheckCircle2 />}
      {label}
    </Badge>
  );
}
function BookingLinks({
  item,
  festival,
}: {
  item: MyEventItem;
  festival: boolean;
}) {
  const r = item.registration;
  const actionable = validPass(item);
  const online =
    actionable && !ended(item) && item.privateAccess?.virtualJoinUrl;
  const pay = r.paymentRequired && !r.manualReview && !ended(item);
  const join = online && (
    <Button variant={festival ? "outline" : "default"} asChild>
      <a href={online} target="_blank" rel="noopener noreferrer">
        Join event <ExternalLink />
      </a>
    </Button>
  );
  return (
    <motion.div variants={slide} className="wallet-buttons">
      {pay && (
        <Button asChild>
          <Link viewTransition to={`/payment/${r.id}`}>
            Continue payment <ArrowRight />
          </Link>
        </Button>
      )}
      {(r.manualReview || financialException(item)) && (
        <Button asChild>
          <Link viewTransition to="/contact">
            <CircleHelp />
            Contact support
          </Link>
        </Button>
      )}
      {!festival && join}
      {item.certificates.map((cert, i) => (
        <Button
          key={cert.credentialId}
          variant={ended(item) && !i ? "default" : "outline"}
          asChild
        >
          <Link viewTransition to={`/c/${cert.verificationToken}`}>
            <Award />
            {item.certificates.length === 1
              ? "View certificate"
              : `Certificate · ${cert.certificateType}`}
          </Link>
        </Button>
      ))}
      {actionable && (
        <Button
          asChild
          variant={(online && !festival) || ended(item) ? "outline" : "default"}
        >
          <Link viewTransition to={`/ticket/${r.ticketId}`}>
            <Ticket />
            {(online && !festival) || ended(item) ? "Ticket" : "Show ticket"}
          </Link>
        </Button>
      )}
      {festival && actionable && (
        <Button variant="outline" asChild>
          <Link viewTransition to="/my-infinia">
            My INFINIA <ArrowUpRight />
          </Link>
        </Button>
      )}
      {festival && join}
    </motion.div>
  );
}
function EventCard({
  item,
  festival,
  featured,
  onManageCancellation,
}: {
  item: MyEventItem;
  festival: boolean;
  featured: boolean;
  onManageCancellation: (item: MyEventItem) => void;
}) {
  const issue = financialException(item),
    cancelled =
      item.event.status === "cancelled" ||
      item.registration.status === "cancelled";
  const publicRecord = isPublicEventRecord(item);
  const event = item.event;
  return (
    <motion.article
      layout="position"
      variants={slide}
      className={featured ? "wallet-feature" : "wallet-row"}
      data-festival={festival}
    >
      <Card variant="flat" className="wallet-paper">
        {!featured && <DateStamp date={event.date} />}
        <div className="wallet-face">
          {featured && <TicketScene festival={festival} />}
          <motion.div className="wallet-copy" variants={lift}>
            <motion.div className="wallet-kicker" variants={slide}>
              <span className="wallet-label">
                {featured ? "Up next" : event.society?.name || "IEEE Sahrdaya"}
              </span>
              <Status item={item} />
            </motion.div>
            <motion.h3 variants={slide}>
              {publicRecord ? (
                <Link viewTransition to={festival ? "/infinia" : `/events/${event.slug}`}>{event.title}</Link>
              ) : (
                event.title
              )}
            </motion.h3>
            <motion.div variants={slide} className="wallet-when">
              <span>
                <Clock3 />
                {formatDate(event.date)} ·{" "}
                {formatEventTime(event.date, event.timeTbc)}
              </span>
              <span>
                <MapPin />
                {eventLocation(item)}
              </span>
            </motion.div>
            {(item.ended ||
              item.event.isArchived ||
              item.event.status === "completed") && (
              <div className="mt-4 flex flex-wrap items-center gap-3 text-xs font-semibold text-black/55">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  {attendanceLabel(item)}
                </span>
                {item.certificates.length > 0 && (
                  <span>
                    {item.certificates.length} certificate
                    {item.certificates.length === 1 ? "" : "s"}
                  </span>
                )}
              </div>
            )}
            {item.registration.manualReview && (
              <div className="mt-4 flex gap-2 border-l-2 border-amber-500 pl-3 text-sm leading-6 text-amber-900">
                <Clock3 className="mt-1 h-4 w-4 shrink-0" />
                <p>
                  An organiser is reviewing this payment. Do not register or pay
                  again.
                </p>
              </div>
            )}
            {issue && (
              <div className="mt-4 flex gap-2 border-l-2 border-amber-500 pl-3 text-sm leading-6 text-amber-900">
                <AlertTriangle className="mt-1 h-4 w-4 shrink-0" />
                <p>
                  This registration is cancelled but still recorded as paid. An
                  organiser needs to resolve the financial record.
                </p>
              </div>
            )}
            {item.privateAccess?.joinInstructions && (
              <div className="wallet-instructions mt-4 border-l-2 border-[#00629B] pl-3 text-sm leading-6 text-black/60">
                {item.privateAccess.joinInstructions}
              </div>
            )}
            {item.cancellation.request?.status === "open" && (
              <div className="mt-4 flex gap-2 border-l-2 border-amber-500 pl-3 text-sm leading-6 text-amber-900">
                <Clock3 className="mt-1 h-4 w-4 shrink-0" />
                <p>
                  Your refund request is awaiting an organiser decision. Your
                  paid registration remains active in the meantime.
                </p>
              </div>
            )}
            {item.cancellation.request?.status === "accepted" && (
              <div className="mt-4 flex gap-2 border-l-2 border-emerald-600 pl-3 text-sm leading-6 text-emerald-900">
                <CheckCircle2 className="mt-1 h-4 w-4 shrink-0" />
                <p>
                  Your refund request was accepted. Your registration closes
                  only when the refund is actually recorded.
                </p>
              </div>
            )}

            <BookingLinks item={item} festival={festival} />
          </motion.div>
        </div>
        {featured && (
          <div className="wallet-stub">
            <DateStamp date={event.date} />
            {publicRecord && (
              <a href={festival ? "/my-infinia/calendar.ics" : `/events/${event.slug}/calendar.ics`}>
                <CalendarPlus />
                Calendar
              </a>
            )}
          </div>
        )}
      </Card>
      <div className="wallet-tools text-black/65">
        {publicRecord && (
          <Link viewTransition to={festival ? "/infinia" : `/events/${event.slug}`}>
            Event details <ChevronRight />
          </Link>
        )}
        {publicRecord && !featured && !ended(item) && (
          <a href={festival ? "/my-infinia/calendar.ics" : `/events/${event.slug}/calendar.ics`}>
            <CalendarPlus />
            Calendar
          </a>
        )}
        {item.registration.receiptAvailable && (
          <a
            href={`/registrations/${item.registration.id}/receipt.pdf`}
            download
          >
            <ReceiptText />
            Receipt
          </a>
        )}
        {item.cancellation.allowed &&
          !item.cancellation.request &&
          !cancelled && (
            <button type="button" onClick={() => onManageCancellation(item)}>
              {item.cancellation.mode === "refund_request"
                ? "Request cancellation"
                : "Cancel registration"}
            </button>
          )}
      </div>
    </motion.article>
  );
}
function Welcome({ authenticated }: { authenticated: boolean }) {
  return (
    <div className="wallet-welcome">
      <TicketScene festival={false} />
      <div className="wallet-copy">
        <Ticket size={36} />
        <h2>
          {authenticated
            ? "Your first ticket starts here."
            : "Your tickets, in one place."}
        </h2>
        <p>
          {authenticated
            ? "Pick an event to get started. Your bookings and certificates will appear here."
            : "Sign in with the Google account you used to register."}
        </p>
        <div className="wallet-buttons">
          <Button asChild>
            {authenticated ? (
              <Link viewTransition to="/events">
                Browse events <ArrowRight />
              </Link>
            ) : (
              <a href="/auth/google?next=%2Fmy-events">
                <LogIn />
                Sign in with Google
              </a>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
function Wallet({
  data,
  festivalId,
  asOf,
  pending,
  onLeave,
  onCancel,
}: {
  data: MyEventsResponse;
  festivalId?: string | null;
  asOf: number;
  pending: boolean;
  onLeave: (id: string) => void;
  onCancel: (item: MyEventItem) => void;
}) {
  const action = data.items.filter(needsAction);
  const sorted = data.items
    .filter((i) => !needsAction(i))
    .sort((a, b) => Date.parse(a.event.date) - Date.parse(b.event.date));
  const groups = {
    upcoming: sorted.filter((i) => !ended(i)),
    past: sorted.filter(ended).reverse(),
  };
  const [group, select] = useState<keyof typeof groups>(
    groups.upcoming.length ? "upcoming" : "past",
  );
  const [search, find] = useState("");
  const shown = groups[group].filter(({ event }) =>
    [event.title, event.venue, event.society?.name]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  function card(item: MyEventItem, featured = false) {
    return (
      <EventCard
        key={item.registration.id}
        item={item}
        festival={item.event.id === festivalId}
        featured={featured}
        onManageCancellation={onCancel}
      />
    );
  }
  const first = groups.upcoming.find(validPass);
  const offered = data.waitlist.filter((i) => i.entry.status === "offered");
  const waiting = data.waitlist.filter((i) => i.entry.status !== "offered");
  return (
    <>
      {offered.length > 0 && (
        <WaitlistSection
          festivalId={festivalId}
          items={offered}
          pending={pending}
          asOf={asOf}
          onLeave={onLeave}
        />
      )}
      {action.length > 0 && (
        <section className="wallet-group">
          <h2>Needs attention.</h2>
          {action.map((i) => card(i))}
        </section>
      )}
      {sorted.length > 0 && (
        <section aria-label="My bookings">
          <div className="wallet-filter">
            <LayoutGroup id="booking-view">
              <ToggleGroup.Root
                className="wallet-switch"
                type="single"
                value={group}
                aria-label="Filter events"
                onValueChange={(next) => {
                  if (next === "upcoming" || next === "past") {
                    select(next);
                    find("");
                  }
                }}
              >
                {(["upcoming", "past"] as const).map((key) => (
                  <ToggleGroup.Item
                    value={key}
                    key={key}
                    aria-label={
                      key === "past" ? "Past events" : "Upcoming events"
                    }
                  >
                    {group === key && (
                      <motion.span
                        className="wallet-ink"
                        layoutId="active"
                        transition={spring}
                      />
                    )}
                    {key === "past" ? "Past" : "Upcoming"}{" "}
                    <span aria-hidden="true">
                      <AnimatedCounter value={groups[key].length} />
                    </span>
                  </ToggleGroup.Item>
                ))}
              </ToggleGroup.Root>
            </LayoutGroup>
            {groups[group].length >= 4 && (
              <label>
                <Search />
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => find(e.target.value)}
                  aria-label="Search events"
                  placeholder="Search events"
                />
              </label>
            )}
          </div>
          <p className="sr-only" role="status">
            {shown.length} {group} events
          </p>
          <AnimatePresence initial={false} mode="wait">
            <motion.div
              key={group}
              variants={lift}
              initial="rest"
              animate="show"
              exit={{ opacity: 0, transition: { duration: 0.09 } }}
            >
              {shown.length === 0 && (
                <div className="wallet-empty">
                  <CalendarDays />
                  <h2>
                    {search
                      ? "No matching events."
                      : group === "past"
                        ? "No past events yet."
                        : "No upcoming events."}
                  </h2>
                  {search ? (
                    <Button variant="outline" onClick={() => find("")}>
                      Clear search
                    </Button>
                  ) : group === "past" ? (
                    <p>
                      Attendance and certificates will appear here after your
                      events.
                    </p>
                  ) : (
                    <Link viewTransition to="/events">Browse events →</Link>
                  )}
                </div>
              )}
              {shown.map((i) => card(i, i === first))}
            </motion.div>
          </AnimatePresence>
        </section>
      )}
      {waiting.length > 0 && (
        <WaitlistSection
          festivalId={festivalId}
          items={waiting}
          pending={pending}
          asOf={asOf}
          onLeave={onLeave}
        />
      )}
    </>
  );
}
export default function MyEventsPage() {
  const result = useLoaderData<typeof loader>();
  const { authenticated, data } = result;
  const fetcher = useFetcher<{
    ok: boolean;
    message?: string;
    error?: string;
  }>();
  const [cancellationItem, setCancellationItem] = useState<MyEventItem | null>(
    null,
  );
  const [leave, setLeave] = useState("");
  const pending = fetcher.state !== "idle";
  return (
    <>
      <Navbar />
      <MotionConfig reducedMotion="user">
        <main className="wallet-page">
          <div className="wallet-inner">
            <header className="wallet-title">
              <h1>
                My events<span>.</span>
              </h1>
              {(!data || data.items.length + data.waitlist.length > 0) && (
                <Button asChild variant="outline">
                  <Link viewTransition to="/events">
                    Browse events <ArrowUpRight />
                  </Link>
                </Button>
              )}
            </header>
            {fetcher.data?.error && (
              <p role="alert" className="mb-5 text-rose-800">
                {fetcher.data.error}
              </p>
            )}
            {fetcher.data?.ok && (
              <p role="status" className="mb-5 text-emerald-800">
                {fetcher.data.message}
              </p>
            )}
            {!authenticated || (!data.items.length && !data.waitlist.length) ? (
              <Welcome authenticated={authenticated} />
            ) : (
              <Wallet
                data={data}
                festivalId={result.festivalId}
                asOf={result.asOf}
                pending={pending}
                onLeave={setLeave}
                onCancel={setCancellationItem}
              />
            )}
            <CancellationDialog
              item={cancellationItem}
              pending={pending}
              onClose={() => setCancellationItem(null)}
              onSubmit={(reason) => {
                if (!cancellationItem || pending) return;
                fetcher.submit(
                  {
                    intent: "cancel",
                    registrationId: cancellationItem.registration.id,
                    reason,
                  },
                  { method: "post" },
                );
                setCancellationItem(null);
              }}
            />
            <Dialog
              open={!!leave}
              onOpenChange={(open) => {
                if (!open) setLeave("");
              }}
            >
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Leave the waitlist?</DialogTitle>
                  <DialogDescription>
                    You’ll lose your place and any reserved seat for{" "}
                    {
                      data?.waitlist.find((i) => i.event.id === leave)?.event
                        .title
                    }
                    .
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setLeave("")}>
                    Keep my place
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={pending}
                    onClick={() => {
                      if (!leave || pending) return;
                      fetcher.submit(
                        { intent: "leave-waitlist", eventId: leave },
                        { method: "post" },
                      );
                      setLeave("");
                    }}
                  >
                    Leave waitlist
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </main>
      </MotionConfig>
      <Footer />
    </>
  );
}
