import { publicMeta } from "@/lib/public-meta";
import { ArrowLeft, ArrowUpRight, CalendarDays } from "lucide-react";
import { Link, useLoaderData } from "react-router";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { CanonicalLink } from "@/components/CanonicalLink";
import { EVENT_SERVICE_DESCRIPTION } from "@/lib/business-info";
import { getEventLifecycleSnapshot } from "@/lib/event-lifecycle-snapshot";
import { formatDate } from "@/lib/dates";
import { fetchEventsForListing } from "@/server/public/events.server";

const title = "Programme Fees & Registration";
const path = "/pricing";
const description = "Check registration fees in INR, discounts and payment information for IEEE Sahrdaya workshops and seminars open for registration.";

export const meta = () => publicMeta({
  path,
  title: `${title} | IEEE Sahrdaya Student Branch`,
  description,
});

export async function loader() {
  const events = await fetchEventsForListing();
  return {
    current: events.filter((event) =>
      /\b(workshops?|seminars?)\b/i.test(event.title) &&
      !/\bhackathons?\b/i.test(event.title) &&
      getEventLifecycleSnapshot(event).registration.available,
    ).sort((a, b) => Date.parse(a.date) - Date.parse(b.date)),
  };
}
function EventPriceCard({ event }: { event: Awaited<ReturnType<typeof fetchEventsForListing>>[number] }) {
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
  const { current } = useLoaderData<typeof loader>();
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
              <div><p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-ieee-blue">Registration Fees</p><h2 className="mt-2 text-2xl font-semibold text-gray-950">Workshops &amp; Seminars</h2></div>
              <Link to="/events" className="inline-flex min-h-11 items-center text-sm font-semibold text-ieee-blue hover:underline">Browse all events</Link>
            </div>
            {current.length ? (
              <div className="mt-5 grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {current.map((event) => <EventPriceCard key={event.id} event={event} />)}
              </div>
            ) : (
              <div className="mt-5 rounded-2xl border border-dashed border-gray-300 bg-white px-5 py-10 text-center text-sm text-gray-600">
                No workshops or seminars are currently open for registration.
              </div>
            )}
          </section>
          <section className="mt-12 rounded-2xl border border-gray-200 bg-white p-6 text-sm leading-7 text-gray-600">
            <h2 className="text-lg font-semibold text-gray-950">Payment Information</h2>
            <p className="mt-2">Fees are in Indian rupees (INR). “Free” means no registration fee. For registrations here, eligible IEEE member discounts and coupons do not combine. The better applicable discount determines your registration fee.</p>
            <p className="mt-2">The gateway fees (inclusive of GST) shown at checkout include a variable amount that helps us match your UPI payment to your registration. Where applicable, the processing fee is 2% of the registration fee, with 18% GST on the processing fee only. Pay the exact checkout total once. We confirm registration after verification. For external forms, follow the organizer’s instructions.</p>
            <p className="mt-2">If you cannot attend, request an approved ticket swap or transfer. Refunds for personal cancellations are at the organisers’ discretion.</p>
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
