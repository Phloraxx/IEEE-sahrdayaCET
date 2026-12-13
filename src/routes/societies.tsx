import { useLoaderData } from "react-router";
import { APP_URL } from "@/lib/constants";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import SocietiesClient from "@/features/societies/SocietiesClient";
import { listExecom } from "@/server/public/repo.server";
import { buildFileUrl } from "@/lib/records";
import { fetchSocieties } from "@/server/public/societies.server";
import { isPastEvent } from "@/lib/event-lifecycle";
import { fetchEvents } from "@/server/public/events.server";
import { CanonicalLink } from "@/components/CanonicalLink";

export { shouldRevalidatePublicListing as shouldRevalidate } from "@/lib/public-listing-navigation";

const description =
  "Explore technical societies and affinity groups of IEEE Sahrdaya Student Branch — Computer Society, RAS, WIE, IAS, PES and more.";

export const meta = () => [
  { title: "Societies & Affinity Groups | IEEE Sahrdaya Student Branch" },
  { name: "description", content: description },
  {
    property: "og:title",
    content: "Societies & Affinity Groups | IEEE Sahrdaya Student Branch",
  },
  { property: "og:description", content: description },
  { property: "og:image", content: `${APP_URL}/og.png` },
  { property: "og:url", content: `${APP_URL}/societies` },
  { name: "twitter:card", content: "summary_large_image" },
  {
    name: "twitter:title",
    content: "Societies & Affinity Groups | IEEE Sahrdaya Student Branch",
  },
  { name: "twitter:description", content: description },
  { name: "twitter:image", content: `${APP_URL}/og.png` },
];

export async function loader() {
  const [societies, events, roster] = await Promise.all([
    fetchSocieties(),
    fetchEvents(),
    listExecom(),
  ]);
  const now = Date.now();
  return societies.map((society) => ({
    ...society,
    members: roster
      .filter(
        (row) =>
          row.society_id === society.id ||
          (society.slug === "ieee-student-branch" &&
            !row.society_id &&
            row.section_id === "core"),
      )
      .map(({ id, name, position, photo }) => ({
        id,
        name,
        position,
        photoUrl: photo ? buildFileUrl("execom", id, photo) : "",
      })),
    events: events
      .filter((e) => e.society?.id === society.id)
      .map((e) => ({
        slug: e.slug,
        title: e.title,
        date: e.date,
        past: e.status === "completed" || isPastEvent(e, now),
      }))
      .sort(
        (a, b) =>
          Number(a.past) - Number(b.past) ||
          (a.past ? -1 : 1) * a.date.localeCompare(b.date),
      ),
  }));
}
export default function SocietiesPage() {
  const chapters = useLoaderData<typeof loader>();
  return (
    <>
      <CanonicalLink path="/societies" />
      <ErrorBoundary>
        <SocietiesClient chapters={chapters} />
      </ErrorBoundary>
    </>
  );
}
