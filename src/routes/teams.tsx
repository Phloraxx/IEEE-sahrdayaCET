import { useLoaderData } from "react-router";
import { CanonicalLink } from "@/components/CanonicalLink";
import { publicMeta } from "@/lib/public-meta";
import { branchTeams, teamAnchor } from "@/lib/branch-teams";
import { directoryMembers } from "@/server/public/team-directory.server";
import { publicDataUnavailable } from "@/server/public/errors.server";
import { Teams } from "@/features/societies/BranchTeams";

export const meta = () =>
  publicMeta({
    path: "/teams",
    title: "Branch teams | IEEE Sahrdaya",
    description: "Meet the student branch officers and the teams behind IEEE Sahrdaya.",
  });
export async function loader() {
  const people = await directoryMembers().catch((error) => publicDataUnavailable("teams", error));
  return Array.from(new Map([...branchTeams].map(([id, name]) => [teamAnchor(id), name])), ([id, name]) => ({
    id,
    name,
    members: people
      .filter((p) => p.team === id)
      .map(({ id, name, position, photoUrl, portfolio, linkedin, instagram }) => ({
        id,
        name,
        position,
        photoUrl,
        portfolio,
        linkedin,
        instagram,
      })),
  })).filter((group) => group.members.length);
}
export default function TeamsPage() {
  return (
    <>
      <CanonicalLink path="/teams" />
      <Teams groups={useLoaderData<typeof loader>()} />
    </>
  );
}
