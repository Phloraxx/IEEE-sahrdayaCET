import { publicMeta } from "@/lib/public-meta";
import { branchTeams, isBranch } from "@/lib/branch-teams";
import { Navigate, useLoaderData, useLocation } from "react-router";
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

export const meta = () => publicMeta({
  path: "/societies",
  title: "Societies & Affinity Groups | IEEE Sahrdaya Student Branch",
  description,
});

import { htmlToPlainText } from "@/lib/rich-text";

function chapterSummary(value?: string | null) {
  const bio = htmlToPlainText(value || "")
    .replace(/\s+/g, " ")
    .trim();
  const summary =
    bio.match(/^.{1,215}?[.!?](?=\s|$)/)?.[0] ||
    (bio.length > 215 ? `${bio.slice(0, 215).replace(/\s+\S*$/, "")}…` : bio);
  return summary;
}

export async function loader() {
  const [societies, events, roster] = await Promise.all([
    fetchSocieties(),
    fetchEvents(),
    listSocietyTeams().catch((error) =>
      publicDataUnavailable("society-teams", error),
    ),
  ]);
  const now = Date.now();
  const isTeamMember = (row: (typeof roster)[number]) =>
    !row.slug || isBranch(row.slug) || branchTeams.has(row.section_id?.trim().toLowerCase() || "");
  const branchAnchors = roster.filter(isTeamMember).map(row => `#member-${encodeURIComponent(row.id)}`);
  const chapters = societies.filter(s => !isBranch(s.slug)).map((society) => ({
    ...society,
    bio: undefined,
    summary: chapterSummary(society.bio),
    core: false,
    anchor: society.slug,
    members: roster
      .filter(row => row.society_id === society.id && !isTeamMember(row))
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
  return { chapters, branchAnchors };
}
export default function SocietiesPage() {
  const { chapters, branchAnchors } = useLoaderData<typeof loader>();
  const { hash } = useLocation();
  if (hash === "#core-team" || branchAnchors.includes(hash)) return <Navigate replace to={`/teams${hash}`} />;
  return (
    <>
      <CanonicalLink path="/societies" />
      <ErrorBoundary>
        <SocietiesClient chapters={chapters} />
      </ErrorBoundary>
    </>
  );
}
