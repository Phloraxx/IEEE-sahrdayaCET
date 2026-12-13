import { useLoaderData } from "react-router";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { APP_URL } from "@/lib/constants";
import { fetchEventsForListing, type SerializableEventListItem } from "@/server/public/events.server";
import { fetchSocietiesFor } from "@/server/public/societies.server";
import EventsPageClient from "@/features/events/EventsPageClient";
import { CanonicalLink } from "@/components/CanonicalLink";
import type { SocietyStripItem } from "@/components/SocietyStrip";

const description = "Explore workshops, hackathons, seminars and conferences organized by IEEE Sahrdaya Student Branch and its IEEE societies at Sahrdaya College.";

export const meta = () => [
  { title: "Events | IEEE Sahrdaya Student Branch" },
  { name: "description", content: description },
  { property: "og:title", content: "Events | IEEE Sahrdaya Student Branch" },
  { property: "og:description", content: description },
  { property: "og:image", content: `${APP_URL}/og.png` },
  { property: "og:url", content: `${APP_URL}/events` },
  { name: "twitter:card", content: "summary_large_image" },
  { name: "twitter:title", content: "Events | IEEE Sahrdaya Student Branch" },
  { name: "twitter:description", content: description },
  { name: "twitter:image", content: `${APP_URL}/og.png` },
];

export interface EventsLoaderData {
  events: SerializableEventListItem[];
  societies: SocietyStripItem[];
}

export async function loader(): Promise<EventsLoaderData> {
  /* Events are the page; societies are supporting content and may fail
     without turning the programme into a 503. The listing projection
     (`fetchEventsForListing`) carries only what the listing renders. */
  const [events, societies] = await Promise.all([fetchEventsForListing(), fetchSocietiesFor("events")]);
  return {
    events,
    societies: societies.map(({ id, name, slug, logoUrl }) => ({ id, name, slug, logoUrl })),
  };
}

export default function EventsPage() {
  const { events: initialEvents, societies } = useLoaderData<typeof loader>();
  const appUrl = APP_URL;
  const itemListSchema =
    initialEvents.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "ItemList",
          itemListElement: initialEvents.slice(0, 50).map((ev, i) => ({
            "@type": "ListItem",
            position: i + 1,
            url: `${appUrl}/events/${ev.slug}`,
            name: ev.title,
          })),
        }
      : null;
  return (
    <>
      <CanonicalLink path="/events" />
    <>
      {itemListSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(itemListSchema)
              .replace(/</g, "\\u003c")
              .replace(/>/g, "\\u003e")
              .replace(/&/g, "\\u0026"),
          }}
        />
      )}
      <ErrorBoundary>
        <EventsPageClient initialEvents={initialEvents} societies={societies} />
      </ErrorBoundary>
    </>
    </>
  );
}

export { shouldRevalidatePublicListing as shouldRevalidate } from "@/lib/public-listing-navigation";
