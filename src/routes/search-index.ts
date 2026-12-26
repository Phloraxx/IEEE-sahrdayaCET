import { directoryMembers } from "@/server/public/team-directory.server";
import { isBranch } from "@/lib/branch-teams";
import { visibleEvent } from "@/server/public/events.server";
import {
  listPublicEvents,
  listPublicSocieties,

} from "@/server/public/repo.server";
import { formatDateShort } from "@/lib/dates";
import type { Destination } from "@/features/discovery/directory";

// Do not spread a DB row: listings also contain URLs and personal contact fields.
export async function loader() {
  const [events, societies, team] = await Promise.all([
    listPublicEvents(),
    listPublicSocieties(),
    directoryMembers(),
  ]);
  const items: Destination[] = [
    ...events
      .filter((e) => e.slug && visibleEvent(e))
      .reverse()
      .map((e) => ({
        title: e.title,
        href: `/events/${encodeURIComponent(e.slug)}`,
        section: `Event · ${formatDateShort(e.date)}`,
      })),
    ...societies
      .filter(
        (s) => s.slug && !isBranch(s.slug),
      )
      .map((s) => ({
        title: s.name,
        href: `/societies/${encodeURIComponent(s.slug)}`,
        section: "Society",
        aliases: `IEEE ${s.slug} societies chapters ${s.name.replace(/&/g, "and")}`,
      })),
    ...team.map(m => ({
      title:m.name, section:`${m.position || "ExeCom"} · ${m.group}`,
      href:`${m.path}#member-${encodeURIComponent(m.id)}`,
      aliases:`execom executive committee ${m.group} ${m.team ? "team branch" : m.sectionId}`,
    })),
  ];
  return Response.json(items, {
    headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
