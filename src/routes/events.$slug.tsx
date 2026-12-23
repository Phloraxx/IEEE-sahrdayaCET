import { BUSINESS_INFO } from "@/lib/business-info";
import "@/features/ticket/journey.css";
import { publicMeta } from "@/lib/public-meta";
import { isPastEvent } from "@/lib/event-lifecycle";
import { useEffect, useState } from "react";
import { Link, redirect, useFetcher, useLoaderData, useRevalidator, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  CalendarPlus,
  CheckCircle2,
  ExternalLink,
  Clock3,
  ReceiptText,
  XCircle,
} from "lucide-react";
import Navbar from "@/components/Navbar";
import { EventArtworkPreview } from "@/components/events/EventArtworkPreview";
import { useAuth } from "@/lib/auth-context";
import type { EventWaitlistResponse } from "@/server/registration/attendee-types";
import { getMyRegistration, toMyEventRegistration } from "@/server/registration/status";
import { getWaitlistState, joinWaitlist, leaveWaitlist } from "@/server/registration/attendee-surfaces";
import { getSessionUser } from "@/server/auth/session.server";
import { AppError } from "@/server/http/errors";
import type { MyEventRegistration } from "@/lib/registration-state";
import Footer from "@/components/Footer";
import { APP_URL } from "@/lib/constants";
import { htmlToPlainText } from "@/lib/rich-text";
import { sanitizeRichHtml } from "@/lib/rich-text.server";
import { Toaster } from "@/components/ui/sonner";
import { formatAppDateISO, formatDate, formatDay, formatEventTime, formatMonth, formatWeekdayShort, formatYear } from "@/lib/dates";
import { eventTitleSize } from "@/lib/motion";
import type { EventAvailabilityKind } from "@/lib/event-availability";
import { getEventLifecycleSnapshot } from "@/lib/event-lifecycle-snapshot";
import { programmeLabel } from "@/lib/academic-options";
import { memberPrice } from "@/lib/event-requirements";
import {
  getEventSocietySlug,
  resolveEventArtwork,
  resolveEventSocialImagePath,
} from "@/lib/event-artwork";
import {
  getSchemaAttendanceMode,
  getSchemaEventStatus,
} from "@/lib/event-presentation";
import {
  fetchEventBySlug,
  type SerializableEvent,
} from "@/server/public/events.server";

type EventDetailData = {
  event: SerializableEvent;
  myRegistration: MyEventRegistration | null;
  waitlist: EventWaitlistResponse | null;
};

export async function loader({
  request,
  params,
}: LoaderFunctionArgs): Promise<EventDetailData> {
  if (!params.slug) throw new Response("Event not found", { status: 404 });
  // Slugs are lowercase by construction. An uppercase spelling that resolves
  // to the same public event redirects to the canonical slug instead of 404ing
  // or duplicating the document.
  if (params.slug !== params.slug.toLowerCase()) {
    const canonical = await fetchEventBySlug(params.slug.toLowerCase());
    if (canonical) throw redirect(`/events/${canonical.slug}`, 301);
  }
  const event = await fetchEventBySlug(params.slug);
  if (!event) throw new Response("Event not found", { status: 404 });
  const clean = { ...event, description: sanitizeRichHtml(event.description) };

  // Attendee state is resolved here, from the session cookie. Anonymous
  // documents stay shared-cacheable (the cache middleware only caches
  // cookie-less responses); a signed-in attendee's document is never shared.
  const context = await getSessionUser(request);
  if (!context || event.externalFormUrl) {
    return { event: clean, myRegistration: null, waitlist: null };
  }
  const actor = { id: context.user.id, role: context.user.role };
  const [rawRegistration, waitlist] = await Promise.all([
    getMyRegistration(event.id, actor.id).catch(() => null),
    event.waitlistEnabled && event.registrationMode === "internal"
      ? getWaitlistState(actor, event.id).catch(() => null)
      : Promise.resolve(null),
  ]);
  return { event: clean, myRegistration: toMyEventRegistration(rawRegistration), waitlist };
}

export async function action({ request }: ActionFunctionArgs) {
  const context = await getSessionUser(request);
  if (!context) return { ok: false, error: "Sign in required" };
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const eventId = String(form.get("eventId") ?? "");
  const actor = { id: context.user.id, role: context.user.role };
  try {
    if (intent === "waitlist-join") {
      await joinWaitlist(actor, eventId, {});
      return { ok: true, message: "You joined the waitlist" };
    }
    if (intent === "waitlist-leave") {
      await leaveWaitlist(actor, eventId);
      return { ok: true, message: "You left the waitlist" };
    }
    return { ok: false, error: `Unknown command: ${intent}` };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message };
    throw error;
  }
}

function resolveEventImage(event: SerializableEvent): string {
  const imagePath = resolveEventSocialImagePath(event);
  return imagePath.startsWith("http") ? imagePath : `${APP_URL}${imagePath}`;
}

const workshopSnippets = new Map([
  ["risimide-workshop-2026", {
    title: "Risimide Circuit Simulation Workshop 2026",
    description: "Explore circuit design, simulation and analysis with Risimide in this hands-on IEEE Sahrdaya CASS workshop recap, including a guided mini project.",
  }],
  ["eda-workshop-2026", {
    title: "EDA Workshop 2026 – EasyEDA and PCB Fabrication",
    description: "See how participants went from component libraries and EasyEDA layouts to PCB etching, soldering and assembly at IEEE Sahrdaya’s two-day PES workshop.",
  }],
]);

export const meta = ({ data }: { data?: EventDetailData }) => {
  const event = data?.event;
  if (!event)
    return [
      { title: "Event not found | IEEE Sahrdaya" },
      { name: "robots", content: "noindex" },
    ];

  const workshop = workshopSnippets.get(event.slug);
  // The archive preserves the announcement and the post-event report at
  // separate stable URLs for this workshop. Distinguish them in search and shares.
  const title = event.slug === "machine-learning-workshop-z7ojkh"
    ? `${event.title} Recap (2024)`
    : event.slug === "machine-learning-workshop" ? `${event.title} (2024) · Announcement` : event.title;
  const description = event.slug === "sustainx"
    ? "SustainX: From Street to Smart City — 14 teams, three phases and practical SDG 11 ideas at IEEE Sahrdaya on 20 August 2026."
    : eventPreview(event) || `${event.title} at IEEE Sahrdaya Student Branch.`;
  return publicMeta({
    path: `/events/${event.slug}`,
    title: `${workshop?.title ?? title} | IEEE Sahrdaya`,
    description: workshop?.description ?? description,
    socialTitle: workshop?.title ?? title,
    image: resolveEventImage(event),
    imageAlt: resolveEventArtwork(event) ? `Programme artwork for ${event.title}` : "IEEE Women in Engineering",
    parent: { name: "Events", path: "/events" },
  });
};

function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

/** Imported timestamps used a space separator; schema.org expects ISO-8601. */
function toSchemaDate(value: string): string {
  return value.trim().replace(/^(\d{4}-\d{2}-\d{2})\s+/, "$1T");
}

function hasPublishedEnd(event: SerializableEvent) {
  return Date.parse(event.endDate) > Date.parse(event.date);
}

function physicalLocation(event: SerializableEvent) {
  const venue = event.venue.trim();
  const address = event.locationAddress.trim();
  if (!venue && !address) return undefined;
  const atSahrdaya = /sahrdaya college/i.test(venue);
  return {
    "@type": "Place",
    name: venue || address,
    ...(address
      ? { address }
      : atSahrdaya
        ? {
            address: {
              "@type": "PostalAddress",
              streetAddress: "Sahrdaya College of Engineering & Technology",
              addressLocality: "Kodakara",
              addressRegion: "Kerala",
              postalCode: "680684",
              addressCountry: "IN",
            },
          }
        : {}),
  };
}

function eventPreview(event: SerializableEvent) {
  const text = htmlToPlainText(event.description);
  if (isPastEvent(event) && /\bhackathons?\b/i.test(text)) {
    return `Event archive · ${formatDate(event.date)}. This IEEE Sahrdaya programme has ended. Registration is closed.`;
  }
  return text;
}

/**
 * The Event JSON-LD document, shared by the generic detail page and the
 * SustainX story route (which renders the same record through its own
 * register). Returns the escaped JSON string for the script tag.
 */
export function buildEventSchemaJson(event: SerializableEvent): string {
  const canonicalUrl = `${APP_URL}/events/${event.slug}`;
  const description =
    event.slug === "sustainx"
      ? "SustainX brought 14 teams together to identify local sustainability challenges, develop practical solutions and present ideas aligned with UN SDG 11."
      : eventPreview(event);
  const eventImageUrl = resolveEventImage(event);
  const virtualLocation = {
    "@type": "VirtualLocation",
    // Private meeting URLs are intentionally excluded from public event data.
    url: canonicalUrl,
  };
  const location =
    event.attendanceMode === "online"
      ? virtualLocation
      : event.attendanceMode === "hybrid"
        ? [physicalLocation(event), virtualLocation].filter(Boolean)
        : physicalLocation(event);
  const registrationAvailable = getEventLifecycleSnapshot(event).registration.available;
  const eventSchema = {
    "@context": "https://schema.org",
    "@type": "Event",
    name: event.title,
    startDate: event.timeTbc ? formatAppDateISO(event.date) : toSchemaDate(event.date),
    ...(hasPublishedEnd(event) ? { endDate: event.timeTbc ? formatAppDateISO(event.endDate) : toSchemaDate(event.endDate) } : {}),
    eventStatus: getSchemaEventStatus(event.status),
    eventAttendanceMode: getSchemaAttendanceMode({ attendanceMode: event.attendanceMode, venue: event.venue }),
    description: description || undefined,
    image: [eventImageUrl],
    url: canonicalUrl,
    location,
    organizer: event.society ? {
      "@type": "Organization",
      name: event.society.name,
      url: event.society.slug ? `${APP_URL}/societies/${event.society.slug}` : undefined,
    } : {
      "@id": `${APP_URL}/#organization`,
      "@type": "Organization",
      name: "IEEE Sahrdaya Student Branch",
      url: APP_URL,
    },
    ...(registrationAvailable
      ? {
          offers: {
            "@type": "Offer",
            url: event.externalFormUrl || `${APP_URL}/register/${event.id}`,
            price: event.price,
            priceCurrency: "INR",
            availability: "https://schema.org/InStock",
          },
        }
      : {}),
  };
  return safeJson(eventSchema);
}

/**
 * The toast host is mounted by the route, not by the root document, so a page
 * that raises no toasts never downloads the toast runtime.
 */
export default function EventDetailRoute() {
  return (
    <>
      <EventDetailPage />
      <Toaster />
    </>
  );
}

function EventDetailPage() {
  const { event, myRegistration: loaderRegistration, waitlist: loaderWaitlist } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const waitlistFetcher = useFetcher<{ ok: boolean; error?: string; message?: string }>();
  const { status: authStatus } = useAuth();
  const myRegistration = loaderRegistration;
  const myRegistrationLoading = false;
  const waitlistState = loaderWaitlist;
  const waitlistLoading = false;
  const waitlistBusy = waitlistFetcher.state !== "idle";
  const [compactMobileAction, setCompactMobileAction] = useState(false);

  useEffect(() => {
    const onScroll = () => setCompactMobileAction(window.scrollY > 320);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const data = waitlistFetcher.data;
    if (!data || waitlistFetcher.state !== "idle") return;
    if (data.ok) {
      toast.success(data.message ?? "Waitlist updated");
      void revalidator.revalidate();
    } else {
      toast.error(data.error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per answer
  }, [waitlistFetcher.data, waitlistFetcher.state]);

  const joinWaitlistAction = () => {
    const body = new FormData();
    body.set("intent", "waitlist-join");
    body.set("eventId", event.id);
    waitlistFetcher.submit(body, { method: "post" });
  };
  const leaveWaitlistAction = () => {
    const body = new FormData();
    body.set("intent", "waitlist-leave");
    body.set("eventId", event.id);
    waitlistFetcher.submit(body, { method: "post" });
  };

  const canonicalUrl = `${APP_URL}/events/${event.slug}`;
  const isWieEvent = getEventSocietySlug(event) === "wie";
  const backHref = isWieEvent ? "/societies/wie#activities" : "/events";
  const backLabel = isWieEvent ? "Back to WIE activities" : "All events";
  const registerUrl = event.externalFormUrl || `/register/${event.id}`;
  const eventArtwork = resolveEventArtwork(event);
  const titleSize = eventTitleSize(event.title);
  const stampInitials =
    event.title
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0]?.toUpperCase() ?? "")
      .join("") || "E";
  const lifecycle = getEventLifecycleSnapshot(event);
  const registrationAvailable = lifecycle.registration.available;
  const availability = lifecycle.registration;
  const waitlistEligible = event.waitlistEnabled && lifecycle.registration.mode === "internal" && availability.kind === "full";
  const audienceRestricted = (event.eligibleSemesters?.length || 0) > 0 || (event.eligibleProgrammes?.length || 0) > 0;
  const requirements = event.requirements ?? [];
  const attendeeNote = event.attendeeNote?.trim() || "";
  const memberDiscountPercent = Number(event.ieeeMemberDiscountPercent || 0);
  const ieeeMemberPrice = memberDiscountPercent > 0 ? memberPrice(event.price, memberDiscountPercent) : null;
  const eligibleProgrammeLabels = (event.eligibleProgrammes ?? []).map((code) => programmeLabel(code) || code);
  const waitlistEntry = waitlistState?.state || null;
  const availabilityClass: Record<EventAvailabilityKind, string> = {
    "opening-soon": "text-[#00629B]",
    open: "text-[#00629B]",
    filling: "text-teal-700",
    "filling-fast": "text-amber-700",
    "few-left": "text-orange-700",
    "closing-soon": "text-amber-700",
    full: "text-rose-700",
    closed: "text-black/58",
  };
  const eventEnded = isPastEvent(event);
  const unavailableRegistrationLabel =
    eventEnded ? "Event completed" : availability.kind === "opening-soon"
      ? "Registration opens soon"
      : availability.kind === "full"
        ? "Registration full"
        : "Registration closed";
  const schemaJson = buildEventSchemaJson(event);
  const actionHref = myRegistration?.found
    ? myRegistration.paymentRequired
      ? `/payment/${myRegistration.registrationId}`
      : myRegistration.ticketId
        ? `/ticket/${myRegistration.ticketId}`
        : null
    : registrationAvailable
      ? registerUrl
      : waitlistEligible && waitlistEntry?.status !== "waiting"
        ? registerUrl
        : null;
  const actionLabel = myRegistration?.found
    ? myRegistration.paymentRequired
      ? "Continue payment"
      : myRegistration.ticketId
        ? "View ticket"
        : null
    : registrationAvailable
      ? event.price > 0
        ? `Register · ₹${event.price}`
        : "Register free"
      : waitlistEligible
        ? waitlistEntry?.status === "offered" ? "Claim reserved seat" : "Join waitlist"
        : null;

  return (
    <>
      <link rel="canonical" href={canonicalUrl} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: schemaJson }} />
      <Navbar />

      <main className="min-h-screen journey-paper selection:bg-[#00629B] selection:text-white">

      <section data-testid="event-programme-hero" className="relative overflow-hidden text-[#111315]">
        <div className="relative mx-auto max-w-[1180px] px-5 pb-6 pt-16 sm:px-8 sm:pb-8 sm:pt-20 md:pt-24 lg:pt-28">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link viewTransition to={backHref} className="group inline-flex min-h-11 items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-black/58 transition hover:text-[#00629B]">
              <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" /> {backLabel}
            </Link>
            <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-black/58">{eventEnded ? "Archive" : "Programme"} {formatYear(event.date)}</span>
          </div>

          <div className="mt-7 overflow-hidden rounded-[28px] border-t-[6px] border-[#00629b] bg-white shadow-[0_34px_70px_-38px_rgba(6,17,29,0.5)] ring-1 ring-black/[0.06]">
            <div className="p-6 sm:p-9">
              <div className="flex items-start justify-between gap-6">
                <div className="min-w-0">
                  {event.society ? (
                    <Link viewTransition to={`/societies/${event.society.slug}`} className="inline-flex min-h-6 items-center font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-[#00629B] transition hover:text-[#111315]">
                      {event.society.name}
                    </Link>
                  ) : (
                    <p className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-[#00629B]">IEEE Sahrdaya</p>
                  )}
                  <h1 className={`mt-3 max-w-3xl ${titleSize} break-words font-semibold leading-[0.9] tracking-[-0.06em] text-[#111315]`}>
                    {event.title}
                  </h1>
                </div>

                <div data-testid="event-artwork" className="hidden shrink-0 rounded-[10px] bg-white p-1 shadow-[0_8px_20px_-10px_rgba(6,17,29,0.45)] ring-1 ring-black/[0.06] sm:block">
                  <div className="relative grid h-20 w-16 place-items-center overflow-hidden rounded-[6px] bg-[#0b2239]">
                    {eventArtwork ? (
                      <EventArtworkPreview src={eventArtwork.src} alt={`Programme artwork for ${event.title}`} />
                    ) : (
                      <span aria-hidden="true" className="font-pixel text-[13px] leading-none text-white/85">{stampInitials}</span>
                    )}
                  </div>
                </div>
              </div>

              <div data-testid="event-facts" className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-[auto_12rem_minmax(0,1fr)] sm:items-end">
                <div>
                  <span className="block font-mono text-5xl font-semibold leading-none tracking-[-0.08em] tabular-nums text-[#111315]">{formatDay(event.date)}</span>
                  <span className="mt-1.5 block font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-black/58">{formatMonth(event.date)} · {formatWeekdayShort(event.date)}</span>
                </div>
                <div className="sm:border-l sm:border-black/10 sm:pl-6">
                  <p className="font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-black/58">Time</p>
                  <p className="mt-1.5 text-sm font-semibold leading-6 text-[#111315]">{formatEventTime(event.date, event.timeTbc)}</p>
                </div>
                <div className="col-span-2 sm:col-span-1 sm:border-l sm:border-black/10 sm:pl-6">
                  <p className="font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-black/58">Venue</p>
                  <p className="mt-1.5 text-sm font-semibold leading-6 text-[#111315]">{event.attendanceMode === "online" ? "Online" : event.venue || event.locationAddress || "Venue to be confirmed"}</p>
                </div>
              </div>
            </div>

            <div className="relative flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-dashed border-black/20 px-6 py-4 sm:px-9">
              <span aria-hidden="true" className="absolute -left-3 -top-3 h-6 w-6 rounded-full bg-[#f7fbff] shadow-[inset_0_2px_6px_rgba(6,17,29,0.3)]" />
              <span aria-hidden="true" className="absolute -right-3 -top-3 h-6 w-6 rounded-full bg-[#f7fbff] shadow-[inset_0_2px_6px_rgba(6,17,29,0.3)]" />
              <span className="font-mono text-[11px] font-bold uppercase tracking-[0.15em] text-black/58">{eventEnded ? "Historical fee" : "Registration fee"}</span>
              <span className="font-mono text-sm font-bold text-ieee-blue">
                {event.price > 0 ? `₹${event.price}` : "Free"} · {eventEnded ? "Event completed" : availability.label}
              </span>
              <div aria-hidden="true" className="flex h-7 items-end gap-[1.5px]">
                {[2, 1, 3, 1, 2, 1, 1, 3, 2, 1, 3, 1, 2, 1].map((width, index) => (
                  <span key={index} style={{ width }} className="h-full bg-[#1b1a17]/70" />
                ))}
              </div>
            </div>
          </div>
          <nav aria-label="Event shortcuts" className="mt-4 flex flex-wrap items-center gap-x-6 text-sm font-semibold text-ieee-blue">
            <a className="inline-flex min-h-11 items-center" href="#programme">About the event ↓</a>
            {!eventEnded && (<a href={`/events/${event.slug}/calendar.ics`} className="group inline-flex min-h-11 items-center gap-2 text-sm font-bold text-[#00629B]">
                Add to calendar <CalendarPlus className="h-4 w-4 transition-transform group-hover:-translate-y-0.5" />
              </a>)}
            {!eventEnded && event.attendanceMode !== "online" && /sahrdaya college/i.test(`${event.venue} ${event.locationAddress}`) && <a className="inline-flex min-h-11 items-center" href={BUSINESS_INFO.mapUrl} target="_blank" rel="noopener noreferrer">Campus directions ↗</a>}
            <Link className="inline-flex min-h-11 items-center" viewTransition to="/my-events">My Events</Link>
          </nav>
        </div>
      </section>

      <article id="programme" className="mx-auto scroll-mt-24 max-w-[1180px] px-5 pb-36 sm:px-8 lg:pb-28">
        <div className="grid gap-10 py-6 md:py-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-16 lg:py-10">
          <div className="min-w-0">
            <h2 className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#00629B]">About the event</h2>
            <div className="mt-4 space-y-1 break-words text-sm leading-6 text-slate-700">
              <p><strong>Organizer:</strong> {event.society?.name || "IEEE Sahrdaya Student Branch"}</p>
              {hasPublishedEnd(event) && <p><strong>Ends:</strong> {formatDate(event.endDate)} · {formatEventTime(event.endDate, event.timeTbc)}</p>}
              {event.attendanceMode === "hybrid" && <p>Hybrid programme: on site and online.</p>}
              {event.attendanceMode !== "online" && event.venue && event.locationAddress && <p>{event.locationAddress}</p>}
              {event.price > 0 && <p>The ₹{event.price.toLocaleString("en-IN")} INR registration fee {eventEnded ? "covered" : "covers"} participation and the services listed for this programme.</p>}
              {!eventEnded && event.externalFormUrl && <p>Registration is through an external form. Follow the organizer’s instructions for confirmation and admission.</p>}
              {event.refundPolicy && <p className="whitespace-pre-wrap"><strong>Programme refund policy:</strong> {event.refundPolicy}</p>}
            </div>
            {event.description ? (
              <section className="prose prose-slate mt-6 max-w-3xl prose-headings:font-semibold prose-headings:tracking-[-0.035em] prose-p:text-[1.05rem] prose-p:leading-8 prose-p:text-black/68 prose-a:text-[#00629B]" dangerouslySetInnerHTML={{ __html: event.description }} />
            ) : (
              <p className="mt-6 max-w-2xl text-lg leading-8 text-black/55">Full event details will be added here by the organising society.</p>
            )}

            {(audienceRestricted || requirements.length > 0 || attendeeNote || ieeeMemberPrice !== null) && (
              <section data-testid="event-attendee-guidance" className="mt-10 rounded-[24px] bg-white px-5 py-7 ring-1 ring-black/[0.05] sm:px-7">
                <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#00629B]">Plan your attendance</p>
                <div className="mt-6 grid gap-8 md:grid-cols-2">
                  {audienceRestricted && <div><p className="text-xs font-bold uppercase tracking-[0.14em] text-black/58">Who can attend</p><h2 className="mt-2 text-2xl font-semibold tracking-[-0.04em]">Eligibility</h2><div className="mt-4 space-y-2 text-sm leading-6 text-black/58">{(event.eligibleSemesters?.length || 0) > 0 && <p><span className="font-semibold text-black/75">Semesters:</span> {event.eligibleSemesters?.join(", ")}</p>}{eligibleProgrammeLabels.length > 0 && <p><span className="font-semibold text-black/75">Programmes:</span> {eligibleProgrammeLabels.join(", ")}</p>}</div></div>}
                  {ieeeMemberPrice !== null && <div><p className="text-xs font-bold uppercase tracking-[0.14em] text-black/58">IEEE member price</p><h2 className="mt-2 text-2xl font-semibold tracking-[-0.04em]">₹{ieeeMemberPrice}</h2><p className="mt-3 text-sm leading-6 text-black/55">IEEE members receive {memberDiscountPercent}% off the regular ₹{event.price} fee with a verified membership and Membership ID. Coupons and member pricing do not stack; the better price is used.</p></div>}
                  {(requirements.length > 0 || attendeeNote) && <div className="md:col-span-2"><p className="text-xs font-bold uppercase tracking-[0.14em] text-black/58">Before you attend</p>{requirements.length > 0 && <ol className="mt-4 grid gap-3 sm:grid-cols-2">{requirements.map((item, index) => <li key={`${index}-${item}`} className="flex gap-3 text-sm leading-6 text-black/62"><span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border border-black/15 text-[9px] font-bold text-black/58">{index + 1}</span><span>{item}</span></li>)}</ol>}{attendeeNote && <p className="mt-5 border-l-2 border-[#00629B] pl-4 text-sm leading-6 text-black/58">{attendeeNote}</p>}</div>}
                </div>
              </section>
            )}

            <div className="mt-8 flex flex-wrap items-center gap-5">
              {event.externalLink && (
                <a href={event.externalLink} target="_blank" rel="noopener noreferrer" className="group inline-flex min-h-11 items-center gap-2 text-sm font-bold text-[#00629B]">
                  Open event link <ExternalLink className="h-4 w-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </a>
              )}
            </div>
          </div>

          <aside className="h-fit rounded-[24px] bg-white p-5 ring-1 ring-black/[0.05] sm:p-6 lg:sticky lg:top-28">
            {myRegistrationLoading ? (
              <div className="py-8 text-sm font-semibold text-black/58">Checking your registration…</div>
            ) : myRegistration?.found ? (
              myRegistration.manualReview ? (
                <>
                  <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-amber-700">Your registration</p>
                  <Clock3 className="mt-6 h-8 w-8 text-amber-600" />
                  <h2 className="mt-5 text-3xl font-semibold tracking-[-0.05em]">Payment under review</h2>
                  <p className="mt-3 text-sm leading-6 text-black/58">An organiser is reviewing the payment. Don&apos;t register or pay again.</p>
                </>
              ) : myRegistration.paymentRequired ? (
                <>
                  <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#00629B]">Your registration</p>
                  <h2 className="mt-3 text-4xl font-semibold tracking-[-0.055em]">Almost there.</h2>
                  <p className="mt-3 text-sm leading-6 text-black/58">Your details are saved. Payment is the only step left.</p>
                  <Link viewTransition to={`/payment/${myRegistration.registrationId}`} className="mt-7 hidden w-full items-center justify-center gap-2 rounded-full bg-[#00629B] px-5 py-3.5 text-sm font-bold text-white transition-colors hover:bg-[#111315] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00629B] lg:flex">
                    Continue payment <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </Link>
                </>
              ) : myRegistration.ticketId ? (
                <>
                  <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-emerald-700">Your registration</p>
                  <div className="mt-5 flex items-center gap-2 text-sm font-bold text-emerald-700"><CheckCircle2 className="h-5 w-5" /> You&apos;re registered</div>
                  <h2 className="mt-4 text-4xl font-semibold tracking-[-0.055em]">Your place is confirmed.</h2>
                  <Link viewTransition to={`/ticket/${myRegistration.ticketId}`} className="mt-7 hidden w-full items-center justify-center gap-2 rounded-full bg-[#00629B] px-5 py-3.5 text-sm font-bold text-white transition-colors hover:bg-[#111315] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00629B] lg:flex">
                    View ticket <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </Link>
                  {myRegistration.receiptAvailable && <a href={`/registrations/${myRegistration.registrationId}/receipt.pdf`} download className="mt-4 inline-flex items-center gap-2 text-xs font-bold text-black/58 hover:text-[#00629B]"><ReceiptText className="h-4 w-4" /> Payment receipt</a>}
                </>
              ) : null
            ) : eventEnded ? (
              <>
                <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-black/58">Event status</p>
                <h2 className="mt-3 text-4xl font-semibold tracking-[-0.055em]">Completed.</h2>
                <p className="mt-4 text-sm leading-6 text-black/58">Held on {formatDate(event.date)} and preserved in the programme archive.</p>
              </>
            ) : lifecycle.phase === "cancelled" ? (
              <>
                <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-rose-700">Event status</p>
                <div className="mt-5 flex items-center gap-2 font-bold text-rose-700"><XCircle className="h-5 w-5" /> Event cancelled</div>
              </>
            ) : (
              <>
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-black/58">Registration</p>
                    <p className="mt-2 text-5xl font-semibold tracking-[-0.065em]">{event.price > 0 ? `₹${event.price}` : "Free"}</p>
                  </div>
                  <div className={`mb-1 flex items-center gap-2 text-xs font-semibold ${availabilityClass[availability.kind]}`}><span className="h-1.5 w-1.5 rounded-full bg-current" />{availability.label}</div>
                </div>
                {registrationAvailable ? (
                  event.externalFormUrl ? (
                    <a href={registerUrl} target="_blank" rel="noopener noreferrer" className="mt-7 hidden w-full items-center justify-center gap-2 rounded-full bg-[#00629B] px-5 py-3.5 text-sm font-bold text-white transition-colors hover:bg-[#111315] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00629B] lg:flex">Register externally <ExternalLink className="h-4 w-4" /></a>
                  ) : (
                    <Link viewTransition to={registerUrl} className="mt-7 hidden w-full items-center justify-center gap-2 rounded-full bg-[#00629B] px-5 py-4 text-base font-bold text-white transition-colors hover:bg-[#111315] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00629B] lg:flex">Reserve your place <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" /></Link>
                  )
                ) : waitlistEligible ? (
                  authStatus === "authenticated" && waitlistLoading ? (
                    <div className="mt-7 border-y border-black/12 py-4 text-sm font-semibold text-black/58">Checking waitlist…</div>
                  ) : waitlistEntry?.status === "offered" ? (
                    <div className="mt-7 border-y border-emerald-600/30 py-4">
                      <p className="text-sm font-bold text-emerald-800">A seat is reserved for you.</p>
                      {waitlistEntry.offerExpiresAt && <p className="mt-1 text-xs text-emerald-800/70">Complete registration before the offer expires.</p>}
                      <Link viewTransition to={registerUrl} className="group mt-4 flex items-center justify-between font-bold text-[#00629B]">Claim reserved seat <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></Link>
                    </div>
                  ) : waitlistEntry?.status === "waiting" ? (
                    <div className="mt-7 border-y border-[#00629B]/25 py-4">
                      <p className="text-sm font-bold text-[#00629B]">You’re on the waitlist{waitlistEntry.position > 0 ? ` · position ${waitlistEntry.position}` : ""}.</p>
                      <p className="mt-1 text-xs leading-5 text-black/58">When a place opens, it is temporarily reserved before the next person is considered.</p>
                      <button type="button" disabled={waitlistBusy} onClick={leaveWaitlistAction} className="mt-3 min-h-10 text-xs font-bold text-black/58 transition hover:text-rose-700 disabled:opacity-40">{waitlistBusy ? "Updating…" : "Leave waitlist"}</button>
                    </div>
                  ) : authStatus === "authenticated" ? (
                    <div className="mt-7 border-y border-black/12 py-4">
                      <p className="text-sm font-bold text-black/55">All seats are reserved.</p>
                      <p className="mt-1 text-xs leading-5 text-black/58">{audienceRestricted ? "Confirm your programme and semester before joining this restricted waitlist." : "Join the waitlist and a released seat will be held for you before anyone else can register into it."}</p>
                      {audienceRestricted ? <Link viewTransition to={registerUrl} className="group mt-4 flex w-full items-center justify-between font-bold text-[#00629B]">Continue to waitlist <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></Link> : <button type="button" disabled={waitlistBusy} onClick={joinWaitlistAction} className="group mt-4 flex w-full items-center justify-between font-bold text-[#00629B] disabled:opacity-40">{waitlistBusy ? "Joining…" : "Join waitlist"}{!waitlistBusy && <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />}</button>}
                    </div>
                  ) : (
                    <Link viewTransition to={registerUrl} className="group mt-7 flex w-full items-center justify-between border-y border-[#00629B] py-4 font-bold text-[#00629B]">Sign in to join waitlist <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></Link>
                  )
                ) : <div className="mt-7 border-y border-black/12 py-4 text-sm font-bold text-black/58">{unavailableRegistrationLabel}</div>}
                <p className="mt-5 text-xs leading-5 text-black/58">{waitlistEligible ? "Waitlist offers reserve capacity for one attendee at a time." : event.price > 0 ? "Your place is confirmed only after payment is captured." : "Free registration creates your ticket immediately."}</p>
              </>
            )}
          </aside>
        </div>

      </article>

      {actionHref && actionLabel && !myRegistration?.manualReview && (
        <div
          className={`fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] z-50 border-t border-black/10 bg-[#f7fbff]/95 pl-[calc(1.25rem+env(safe-area-inset-left,0px))] pr-[calc(1.25rem+env(safe-area-inset-right,0px))] backdrop-blur-xl md:bottom-0 lg:hidden ${compactMobileAction ? "py-2" : "py-3"}`}
        >
          <div className="mx-auto flex max-w-lg items-center gap-4">
            {!myRegistration?.found && !compactMobileAction && (
              <div className="min-w-0 flex-1 overflow-hidden">
                <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-black/58">Entry</p><p className="text-lg font-semibold">{event.price > 0 ? `₹${event.price}` : "Free"}</p>
              </div>
            )}
            {event.externalFormUrl && !myRegistration?.found ? (
              <a href={actionHref} target="_blank" rel="noopener noreferrer" className="flex flex-1 items-center justify-center gap-2 rounded-full bg-[#00629B] px-5 py-3.5 text-sm font-bold text-white">{actionLabel}<ExternalLink className="h-4 w-4" /></a>
            ) : (
              <Link viewTransition to={actionHref} className="flex flex-1 items-center justify-center gap-2 rounded-full bg-[#00629B] px-5 py-3.5 text-sm font-bold text-white">{actionLabel}<ArrowRight className="h-4 w-4" /></Link>
            )}
          </div>
        </div>
      )}
      </main>
      <Footer mobileActionClearance />
    </>
  );
}
