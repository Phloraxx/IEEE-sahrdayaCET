import { useLoaderData } from "react-router";
import { APP_URL } from "@/lib/constants";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import SocietiesClient from "@/features/societies/SocietiesClient";
import { publicDataUnavailable } from "@/server/public/errors.server";
import { listSocietyTeams } from "@/server/public/repo.server";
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
    listSocietyTeams().catch((error) =>
      publicDataUnavailable("society-teams", error),
    ),
  ]);
  const now = Date.now();
  const profile = societies.find((s) =>
    ["ieee-student-branch", "ieee-sb"].includes(s.slug),
  );
  // The main branch profile may be hidden while its independent teams are public.
  const branch: (typeof societies)[number] | undefined =
    profile ??
    (roster.some((row) => !row.society_id)
      ? { id: "branch-teams", slug: "branch-teams", name: "Student Branch" }
      : undefined);
  const ordered = branch
    ? [branch, ...societies.filter((s) => s !== branch)]
    : societies;
  return ordered.map((society) => ({
    ...society,
    core: society === branch,
    anchor: society === branch ? "core-team" : society.slug,
    members: roster
      .filter((row) =>
        society === branch
          ? row.section_id === "core"
          : row.society_id === society.id && row.section_id !== "core",
      )
      .map(
        ({
          id,
          name,
          position,
          photo,
          email,
          phone,
          portfolio,
          linkedin,
          instagram,
        }) => ({
          id,
          name,
          position,
          email: email?.trim(),
          phone: phone?.trim(),
          portfolio,
          linkedin,
          instagram,
          photoUrl: photo ? buildFileUrl("execom", id, photo) : "",
        }),
      ),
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
