import { ArrowLeft, ArrowUpRight, CalendarDays } from "lucide-react";
import { Link, useLoaderData } from "react-router";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { CanonicalLink } from "@/components/CanonicalLink";
import { EVENT_SERVICE_DESCRIPTION } from "@/lib/business-info";
import { APP_URL } from "@/lib/constants";
import { isPastEvent } from "@/lib/event-lifecycle";
import { formatDate } from "@/lib/dates";
import { fetchEvents } from "@/server/public/events.server";

const title = "Programme Fees & Registration";
const path = "/pricing";
const description = "Find free and paid IEEE Sahrdaya programmes, registration fees in INR, discount rules and payment information.";

export const meta = () => [
  { title: `${title} | IEEE Sahrdaya Student Branch` },
  { name: "description", content: description },
  { property: "og:title", content: `${title} | IEEE Sahrdaya Student Branch` },
  { property: "og:description", content: description },
  { property: "og:url", content: `${APP_URL}${path}` },
  { property: "og:image", content: `${APP_URL}/og.png` },
  { name: "twitter:card", content: "summary_large_image" },
  { name: "twitter:title", content: `${title} | IEEE Sahrdaya Student Branch` },
  { name: "twitter:description", content: description },
  { name: "twitter:image", content: `${APP_URL}/og.png` },
];

export async function loader() {
  const events = await fetchEvents();
  return {
    current: events.filter((event) => !isPastEvent(event)).sort((a, b) => Date.parse(a.date) - Date.parse(b.date)),
    past: events.filter((event) => isPastEvent(event)).sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 12),
  };
}
function EventPriceCard({ event }: { event: Awaited<ReturnType<typeof fetchEvents>>[number] }) {
  const price = event.price > 0 ? `₹${event.price.toLocaleString("en-IN")} INR` : "Free";
  return (
    <Link to={`/events/${event.slug}`} className="group min-w-0 w-full rounded-2xl border border-gray-200 bg-white p-5 transition hover:border-ieee-blue/40 hover:shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="break-words text-base font-semibold leading-6 text-gray-950 group-hover:text-ieee-blue">{event.title}</h3>
          <p className="mt-2 flex items-center gap-2 text-xs text-gray-500"><CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{formatDate(event.date) || "Date to be announced"}</p>
          {event.society?.name && <p className="mt-1 text-xs text-gray-500">{event.society.name}</p>}
        </div>
        <ArrowUpRight className="h-4 w-4 shrink-0 text-gray-600 transition group-hover:text-ieee-blue" />
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-4">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-gray-500">Registration fee</span>
        <span className="inline-flex items-center gap-1 text-sm font-semibold text-gray-950">{price}</span>
      </div>
    </Link>
  );
}
export default function PricingPage() {
  const { current, past } = useLoaderData<typeof loader>();
  return (
    <>
      <CanonicalLink path={path} />
      <div className="min-h-screen bg-gray-50 text-gray-900">
        <Navbar />
        <main className="mx-auto w-full max-w-6xl px-4 pb-20 pt-14 sm:px-6 sm:pt-20 md:pt-32 lg:px-8">
          <Link to="/" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-gray-500 hover:text-ieee-blue">
            <ArrowLeft className="h-4 w-4" /> Back to IEEE Sahrdaya
          </Link>
          <header className="mt-8 max-w-4xl border-b border-gray-200 pb-8">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.24em] text-ieee-blue">IEEE Sahrdaya Student Branch</p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-gray-950 sm:text-5xl">{title}</h1>
            <p className="mt-4 max-w-3xl text-base leading-7 text-gray-600">
              {EVENT_SERVICE_DESCRIPTION} Open a programme to check eligibility, dates and registration instructions.
            </p>
          </header>
          <section className="mt-10">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div><p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-ieee-blue">Registration Fees</p><h2 className="mt-2 text-2xl font-semibold text-gray-950">Upcoming Programmes</h2></div>
              <Link to="/events" className="inline-flex min-h-11 items-center text-sm font-semibold text-ieee-blue hover:underline">Browse all events</Link>
            </div>
            {current.length ? (
              <div className="mt-5 grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {current.map((event) => <EventPriceCard key={event.id} event={event} />)}
              </div>
            ) : (
              <div className="mt-5 rounded-2xl border border-dashed border-gray-300 bg-white px-5 py-10 text-center text-sm text-gray-600">
                No upcoming programmes have been announced.
              </div>
            )}
          </section>
          {past.length > 0 && (
            <section className="mt-12 border-t border-gray-200 pt-10">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-gray-500">Recent programme archive</p>
              <h2 className="mt-2 text-2xl font-semibold text-gray-950">Previous Programmes</h2>
              <div className="mt-5 grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {past.map((event) => <EventPriceCard key={event.id} event={event} />)}
              </div>
            </section>
          )}
          <section className="mt-12 rounded-2xl border border-gray-200 bg-white p-6 text-sm leading-7 text-gray-600">
            <h2 className="text-lg font-semibold text-gray-950">Payment Information</h2>
            <p className="mt-2">Fees are in Indian rupees (INR). “Free” means no registration fee. For registrations here, eligible IEEE member discounts and coupons do not combine. The better applicable discount determines the final amount shown before payment.</p>
            <p className="mt-2">Paid registrations are confirmed after payment verification. For external forms, follow the organizer’s instructions.</p>
            <nav aria-label="Pricing policies" className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
              <Link to="/shipping-and-delivery-policy" className="inline-flex min-h-11 items-center font-semibold text-ieee-blue hover:underline">Shipping & Delivery Policy</Link>
              <Link to="/refund-and-cancellation-policy" className="inline-flex min-h-11 items-center font-semibold text-ieee-blue hover:underline">Refund & Cancellation Policy</Link>
            </nav>
          </section>
        </main>
        <Footer />
      </div>
    </>
  );
}
