/**
 * `/events/sustainx` — the bespoke SustainX story on its own static route.
 *
 * This used to be a slug branch inside the generic event detail route, which
 * statically imported the 940-line story (and framer-motion) into every event
 * page. As a static sibling route — the same shape as `societies/wie` — its
 * chunk is only fetched for this slug, and it still server-renders directly
 * (no lazy/Suspense flash). The loader, meta and JSON-LD builder are shared
 * with the generic detail route, which owns the event record.
 */
import { useLoaderData, type LoaderFunctionArgs } from "react-router";

import SustainXEventStory from "@/components/events/SustainXEventStory";
import { Toaster } from "@/components/ui/sonner";
import { APP_URL } from "@/lib/constants";
import { buildEventSchemaJson, loader as eventDetailLoader, meta } from "./events.$slug";

export { meta };

/** The generic detail loader keys off `params.slug`; pin it for this route. */
export async function loader(args: LoaderFunctionArgs) {
  return eventDetailLoader({ ...args, params: { ...args.params, slug: "sustainx" } });
}

export default function SustainXRoute() {
  const { event } = useLoaderData<typeof loader>();
  return (
    <>
      <SustainXEventStory
        event={event}
        canonicalUrl={`${APP_URL}/events/${event.slug}`}
        schemaJson={buildEventSchemaJson(event)}
      />
      <Toaster />
    </>
  );
}
