import { publicMeta } from "@/lib/public-meta";
import { useLoaderData } from "react-router";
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
    bio: undefined,
    summary: chapterSummary(society.bio),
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
