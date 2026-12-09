import { useState } from "react";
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
import { listMyEvents as listMyEventsServer, type MyEventItem, type MyEventsResponse } from "@/server/registration/status";
import { cancelRegistration } from "@/server/registration/cancel";
import { leaveWaitlist } from "@/server/registration/attendee-surfaces";
import { AppError } from "@/server/http/errors";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime, formatEventTime } from "@/lib/dates";

/**
 * The attendee record, read on the server.
 *
 * Anonymous callers get the sign-in prompt from the same loader (no redirect:
 * the page explains itself), signed-in callers get their registrations. Writes
 * are intents on this route: cancel and leave-waitlist.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const context = await getSessionUser(request);
  if (!context) return { authenticated: false as const, data: null };
  const data = await listMyEventsServer(context.user.id);
  return { authenticated: true as const, data };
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
      return { ok: true, message: result.action === "refund_requested" ? "Refund request sent" : "Registration cancelled" };
    }
    if (intent === "leave-waitlist") {
      await leaveWaitlist({ id: context.user.id, role: context.user.role }, String(form.get("eventId") ?? ""));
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
  return item.registration.status === "cancelled" && item.registration.paymentStatus === "paid";
}

function isPublicEventRecord(item: MyEventItem) {
  return !item.event.isArchived && (item.event.status === "published" || item.event.status === "completed");
}


function needsAction(item: MyEventItem) {
  return item.registration.paymentRequired || item.registration.manualReview || financialException(item);
}

function eventLocation(item: MyEventItem) {
  if (item.event.attendanceMode === "online") return "Online";
  return item.event.venue || item.event.locationAddress || "Venue to be confirmed";
}

function attendanceLabel(item: MyEventItem) {
  const attendance = item.attendance;
  if (attendance.mode === "sessions") {
    return `${attendance.attendedSessions}/${attendance.totalSessions} sessions attended`;
  }
  return attendance.checkedIn ? "Attendance recorded" : "No attendance recorded";
}

function paymentLabel(item: MyEventItem) {
  if (item.registration.manualReview) return "Payment under review";
  if (item.registration.paymentRequired) return "Payment required";
  if (item.registration.paymentStatus === "paid") return "Paid";
  if (item.registration.paymentStatus === "refunded") return "Refunded";
  return item.registration.status === "confirmed" ? "Confirmed" : item.registration.status;
}
function PrimaryAction({ item }: { item: MyEventItem }) {
  if (item.registration.manualReview || financialException(item)) return null;
  if (item.registration.paymentRequired) {
    return <Link className="inline-flex min-h-11 items-center gap-2 bg-[#00629B] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#004f7d]" to={`/payment/${item.registration.id}`}>Continue payment <ArrowRight className="h-4 w-4" /></Link>;
  }
  const certificate = item.certificates[0];
  if (item.privateAccess?.virtualJoinUrl) {
    return <a className="inline-flex min-h-11 items-center gap-2 bg-[#00629B] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#004f7d]" href={item.privateAccess.virtualJoinUrl} target="_blank" rel="noopener noreferrer">Join event <ExternalLink className="h-4 w-4" /></a>;
  }
  const certificateReady = Boolean(certificate && (item.ended || item.event.isArchived || item.event.status === "completed" || item.event.status === "cancelled"));
  if (certificateReady && certificate) {
    return <Link className="inline-flex min-h-11 items-center gap-2 bg-[#00629B] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#004f7d]" to={`/c/${certificate.verificationToken}`}>View certificate <Award className="h-4 w-4" /></Link>;
  }
  if (item.registration.ticketId) {
    return <Link className="inline-flex min-h-11 items-center gap-2 bg-[#00629B] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#004f7d]" to={`/ticket/${item.registration.ticketId}`}>View ticket <Ticket className="h-4 w-4" /></Link>;
  }
  if (certificate) {
    return <Link className="inline-flex min-h-11 items-center gap-2 bg-[#00629B] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#004f7d]" to={`/c/${certificate.verificationToken}`}>View certificate <Award className="h-4 w-4" /></Link>;
  }
  if (isPublicEventRecord(item)) {
    return <a className="inline-flex min-h-11 items-center gap-2 bg-[#00629B] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#004f7d]" href={`/events/${item.event.slug}/calendar.ics`}>Add to calendar <CalendarPlus className="h-4 w-4" /></a>;
  }
  return null;
}

function CancellationDialog({ item, pending, onClose, onSubmit }: {
  item: MyEventItem | null;
  pending: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => void;
}) {
  const refund = item?.cancellation.mode === "refund_request";
  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{refund ? "Request cancellation and refund" : "Cancel registration"}</DialogTitle>
          <DialogDescription>
            {refund
              ? "This sends a request to the event finance team. Your paid registration stays valid until a refund is actually completed."
              : "This releases your place immediately. An unpaid payment session, if any, will be closed."}
          </DialogDescription>
        </DialogHeader>
        {item?.cancellation.deadline && <p className="text-xs text-black/58">Available until {formatDateTime(item.cancellation.deadline)}.</p>}
        {refund && item?.cancellation.refundPolicy && (
          <div className="border-l-2 border-[#00629B] pl-3 text-sm leading-6 text-black/60">
            <strong className="text-black/75">Refund policy:</strong> {item.cancellation.refundPolicy}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>Keep registration</Button>
          <Button variant="destructive" disabled={pending} onClick={() => onSubmit("")}>
            {pending ? "Saving…" : refund ? "Send refund request" : "Cancel registration"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function WaitlistSection({ items, leavingId, onLeave }: {
  items: MyEventWaitlistItem[];
  leavingId: string;
  onLeave: (eventId: string) => void;
}) {
  if (!items.length) return null;
  return (
    <section className="mt-14">
      <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#00629B]">Waiting for a place</p>
      <h2 className="mt-2 text-4xl font-semibold tracking-[-0.055em]">Waitlist.</h2>
      <div className="mt-6 border-t border-black/15">
        {items.map((item) => {
          const offered = item.entry.status === "offered";
          return (
            <article key={item.entry.id} className="grid gap-5 border-b border-black/12 py-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div>
                <p className={`text-[9px] font-bold uppercase tracking-[0.18em] ${offered ? "text-emerald-700" : "text-black/58"}`}>
                  {offered ? "A seat is reserved for you" : item.entry.position > 0 ? `Position ${item.entry.position}` : "Waiting"}
                </p>
                <Link to={`/events/${item.event.slug}`} className="mt-2 block text-2xl font-semibold tracking-[-0.04em] transition hover:text-[#00629B]">{item.event.title}</Link>
                <p className="mt-2 text-xs text-black/58">{formatDate(item.event.date)}{item.event.venue ? ` · ${item.event.venue}` : ""}</p>
                {offered && item.entry.offerExpiresAt && <p className="mt-3 text-sm font-semibold text-emerald-800">Claim by {formatDateTime(item.entry.offerExpiresAt)}.</p>}
              </div>
              <div className="flex flex-wrap gap-3 sm:justify-end">
                {offered && <Link to={`/register/${item.event.id}`} className="inline-flex min-h-11 items-center gap-2 bg-[#00629B] px-4 py-3 text-sm font-bold text-white">Claim seat <ArrowRight className="h-4 w-4" /></Link>}
                <button type="button" disabled={leavingId === item.event.id} onClick={() => onLeave(item.event.id)} className="min-h-11 px-2 text-xs font-bold text-black/58 transition hover:text-rose-700 disabled:opacity-40">
                  {leavingId === item.event.id ? "Leaving…" : "Leave waitlist"}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function EventArtwork({ item }: { item: MyEventItem }) {
  if (item.event.bannerUrl) {
    return <img src={item.event.bannerUrl} alt="" className="h-full w-full object-cover" loading="lazy" />;
  }
  return <div className="flex h-full w-full items-end bg-[#07121f] p-4 text-xs font-bold uppercase tracking-[0.18em] text-white/50">IEEE Sahrdaya</div>;
}
function EventCard({ item, onManageCancellation }: { item: MyEventItem; onManageCancellation: (item: MyEventItem) => void }) {
  const issue = financialException(item);
  const cancelled = item.event.status === "cancelled" || item.registration.status === "cancelled";
  return (
    <article className="grid overflow-hidden border-t border-black/15 py-6 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-6">
      {isPublicEventRecord(item) ? (
        <Link to={`/events/${item.event.slug}`} className="mb-5 aspect-[4/3] overflow-hidden bg-[#07121f] sm:mb-0"><EventArtwork item={item} /></Link>
      ) : (
        <div className="mb-5 aspect-[4/3] overflow-hidden bg-[#07121f] sm:mb-0"><EventArtwork item={item} /></div>
      )}
      <div className="min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#00629B]">{item.event.society?.name || "IEEE Sahrdaya"}</p>
            {isPublicEventRecord(item) ? (
              <Link to={`/events/${item.event.slug}`} className="mt-2 block text-2xl font-semibold leading-[1] tracking-[-0.04em] transition hover:text-[#00629B] sm:text-3xl">{item.event.title}</Link>
            ) : (
              <h3 className="mt-2 text-2xl font-semibold leading-[1] tracking-[-0.04em] sm:text-3xl">{item.event.title}</h3>
            )}
          </div>
          <span className={`text-[9px] font-bold uppercase tracking-[0.16em] ${cancelled ? "text-rose-700" : needsAction(item) ? "text-amber-700" : "text-black/58"}`}>
            {cancelled ? "Cancelled" : paymentLabel(item)}
          </span>
        </div>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-black/48">
          <span>{formatDate(item.event.date)} · {formatEventTime(item.event.date, item.event.timeTbc)}</span>
          <span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{eventLocation(item)}</span>
        </div>
        {(item.ended || item.event.isArchived || item.event.status === "completed") && (
          <div className="mt-4 flex flex-wrap items-center gap-3 text-xs font-semibold text-black/55">
            <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-emerald-700" />{attendanceLabel(item)}</span>
            {item.certificates.length > 0 && <span>{item.certificates.length} certificate{item.certificates.length === 1 ? "" : "s"}</span>}
          </div>
        )}
        {item.registration.manualReview && (
          <div className="mt-4 flex gap-2 border-l-2 border-amber-500 pl-3 text-sm leading-6 text-amber-900">
            <Clock3 className="mt-1 h-4 w-4 shrink-0" />
            <p>An organiser is reviewing this payment. Do not register or pay again.</p>
          </div>
        )}
        {issue && (
          <div className="mt-4 flex gap-2 border-l-2 border-amber-500 pl-3 text-sm leading-6 text-amber-900">
            <AlertTriangle className="mt-1 h-4 w-4 shrink-0" />
            <p>This registration is cancelled but still recorded as paid. An organiser needs to resolve the financial record.</p>
          </div>
        )}
        {item.privateAccess?.joinInstructions && (
          <div className="mt-4 border-l-2 border-[#00629B] pl-3 text-sm leading-6 text-black/60">
            {item.privateAccess.joinInstructions}
          </div>
        )}
        {item.cancellation.request?.status === "open" && (
          <div className="mt-4 flex gap-2 border-l-2 border-amber-500 pl-3 text-sm leading-6 text-amber-900">
            <Clock3 className="mt-1 h-4 w-4 shrink-0" />
            <p>Your refund request is awaiting an organiser decision. Your paid registration remains active in the meantime.</p>
          </div>
        )}
        {item.cancellation.request?.status === "accepted" && (
          <div className="mt-4 flex gap-2 border-l-2 border-emerald-600 pl-3 text-sm leading-6 text-emerald-900">
            <CheckCircle2 className="mt-1 h-4 w-4 shrink-0" />
            <p>Your refund request was accepted. Your registration closes only when the refund is actually recorded.</p>
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <PrimaryAction item={item} />
          {isPublicEventRecord(item) && (
            <Link to={`/events/${item.event.slug}`} className="inline-flex min-h-11 items-center gap-1.5 px-1 text-xs font-bold text-black/48 transition hover:text-[#00629B]">
              Event details <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
          {isPublicEventRecord(item) && (
            <a href={`/events/${item.event.slug}/calendar.ics`} className="inline-flex min-h-11 items-center gap-1.5 px-1 text-xs font-bold text-black/48 transition hover:text-[#00629B]">
              Calendar <CalendarPlus className="h-3.5 w-3.5" />
            </a>
          )}
          {item.registration.ticketId && (item.privateAccess?.virtualJoinUrl || item.certificates.length > 0) && (
            <Link to={`/ticket/${item.registration.ticketId}`} className="inline-flex min-h-11 items-center gap-1.5 px-1 text-xs font-bold text-black/48 transition hover:text-[#00629B]">
              Ticket <Ticket className="h-3.5 w-3.5" />
            </Link>
          )}
          {item.certificates[0] && !(item.ended || item.event.isArchived || item.event.status === "completed" || item.event.status === "cancelled") && (
            <Link to={`/c/${item.certificates[0].verificationToken}`} className="inline-flex min-h-11 items-center gap-1.5 px-1 text-xs font-bold text-black/48 transition hover:text-[#00629B]">
              Certificate <Award className="h-3.5 w-3.5" />
            </Link>
          )}
          {item.registration.receiptAvailable && (
            <a href={`/registrations/${item.registration.id}/receipt.pdf`} download className="inline-flex min-h-11 items-center gap-1.5 px-1 text-xs font-bold text-black/48 transition hover:text-[#00629B]">
              Receipt <ReceiptText className="h-3.5 w-3.5" />
            </a>
          )}
          {item.cancellation.allowed && !item.cancellation.request && !cancelled && (
            <button type="button" onClick={() => onManageCancellation(item)} className="inline-flex min-h-11 items-center gap-1.5 px-1 text-xs font-bold text-black/58 transition hover:text-rose-700">
              {item.cancellation.mode === "refund_request" ? "Request cancellation" : "Cancel registration"}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function EventSection({ title, eyebrow, items, onManageCancellation }: { title: string; eyebrow: string; items: MyEventItem[]; onManageCancellation: (item: MyEventItem) => void }) {
  if (!items.length) return null;
  return (
    <section className="mt-14">
      <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#00629B]">{eyebrow}</p>
      <h2 className="mt-2 text-4xl font-semibold tracking-[-0.055em]">{title}</h2>
      <div className="mt-6">{items.map((item) => <EventCard key={`${item.event.id}-${item.registration.id}`} item={item} onManageCancellation={onManageCancellation} />)}</div>
    </section>
  );
}
export default function MyEventsPage() {
  const { authenticated, data } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<{ ok: boolean; message?: string; error?: string }>();
  const [cancellationItem, setCancellationItem] = useState<MyEventItem | null>(null);
  const pending = fetcher.state !== "idle";

  const items = data?.items || [];
  const waitlist = data?.waitlist || [];
  const offeredWaitlist = waitlist.filter((item) => item.entry.status === "offered");
  const action = items.filter(needsAction);
  const actionIds = new Set(action.map((item) => item.registration.id));
  const upcoming = items.filter((item) => !item.ended && !item.event.isArchived && item.event.status !== "completed" && item.event.status !== "cancelled" && item.registration.status !== "cancelled" && !actionIds.has(item.registration.id));
  const past = items.filter((item) => (item.ended || item.event.isArchived || item.event.status === "completed" || item.event.status === "cancelled" || item.registration.status === "cancelled") && !actionIds.has(item.registration.id));

  const submit = (fields: Record<string, string>) => {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) body.set(key, value);
    fetcher.submit(body, { method: "post" });
  };

  return (
    <>
      <Navbar />
      <main className="min-h-screen bg-[#f4f2ed] text-[#111315] selection:bg-[#00629B] selection:text-white">
      <section className="border-b border-black/10 bg-[#07121f] text-white">
        <div className="mx-auto max-w-[1200px] px-5 pb-12 pt-16 sm:px-8 sm:pt-20 md:pt-24 lg:px-12 lg:pb-16 lg:pt-32">
          <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#58c6ff]">Attendee record</p>
          <h1 className="mt-4 max-w-4xl text-5xl font-semibold leading-[0.9] tracking-[-0.065em] sm:text-7xl">Your events, in one place.</h1>
          <p className="mt-6 max-w-2xl text-sm leading-6 text-white/50 sm:text-base">Tickets, payments, attendee access, attendance and certificates stay available after you leave an event page.</p>
        </div>
      </section>
      <div className="mx-auto max-w-[1200px] px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
        {fetcher.data?.error && (
          <p role="alert" className="mb-6 border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{fetcher.data.error}</p>
        )}
        {fetcher.data?.ok && fetcher.data.message && (
          <p className="mb-6 border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">{fetcher.data.message}</p>
        )}
        {!authenticated ? (
          <div className="border-y border-black/15 py-14">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#00629B]">Sign in required</p>
            <h2 className="mt-3 max-w-2xl text-4xl font-semibold tracking-[-0.055em]">Use your Sahrdaya account to open your attendee record.</h2>
            <p className="mt-4 max-w-xl text-sm leading-6 text-black/58">Sign in from the navigation above. Only registrations linked to your account are shown here.</p>
          </div>
        ) : items.length === 0 && waitlist.length === 0 ? (
          <div className="border-y border-black/15 py-14">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#00629B]">No registrations yet</p>
            <h2 className="mt-3 text-4xl font-semibold tracking-[-0.055em]">Your first event will appear here.</h2>
            <Link to="/events" className="mt-7 inline-flex min-h-11 items-center gap-2 font-bold text-[#00629B]">Browse events <ArrowRight className="h-4 w-4" /></Link>
          </div>
        ) : (
          <>
            <div className="grid gap-4 border-b border-black/10 pb-8 sm:grid-cols-2 lg:grid-cols-4">
              <div><p className="text-[9px] font-bold uppercase tracking-[0.18em] text-black/58">Action needed</p><p className="mt-2 text-3xl font-semibold tracking-[-0.05em]">{action.length + offeredWaitlist.length}</p></div>
              <div><p className="text-[9px] font-bold uppercase tracking-[0.18em] text-black/58">Waitlist</p><p className="mt-2 text-3xl font-semibold tracking-[-0.05em]">{waitlist.length}</p></div>
              <div><p className="text-[9px] font-bold uppercase tracking-[0.18em] text-black/58">Upcoming</p><p className="mt-2 text-3xl font-semibold tracking-[-0.05em]">{upcoming.length}</p></div>
              <div><p className="text-[9px] font-bold uppercase tracking-[0.18em] text-black/58">Past</p><p className="mt-2 text-3xl font-semibold tracking-[-0.05em]">{past.length}</p></div>
            </div>
            <WaitlistSection items={waitlist} leavingId={pending ? "" : ""} onLeave={(eventId) => submit({ intent: "leave-waitlist", eventId })} />
            <EventSection eyebrow="Needs your attention" title="Action needed." items={action} onManageCancellation={setCancellationItem} />
            <EventSection eyebrow="What’s ahead" title="Upcoming." items={upcoming} onManageCancellation={setCancellationItem} />
            <EventSection eyebrow="Your history" title="Past events." items={past} onManageCancellation={setCancellationItem} />
          </>
        )}
      </div>
      <CancellationDialog
        item={cancellationItem}
        pending={pending}
        onClose={() => setCancellationItem(null)}
        onSubmit={(reason) => {
          if (!cancellationItem) return;
          submit({ intent: "cancel", registrationId: cancellationItem.registration.id, reason });
          setCancellationItem(null);
        }}
      />
      </main>
      <Footer />
    </>
  );
}
