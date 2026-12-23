import { visibleEvent } from "@/server/public/events.server";
import {
  listPublicEvents,
  listPublicSocieties,
  listSocietyTeams,
} from "@/server/public/repo.server";
import { formatDateShort } from "@/lib/dates";
import type { Destination } from "@/features/discovery/directory";

// Do not spread a DB row: listings also contain URLs and personal contact fields.
export async function loader() {
  const [events, societies, team] = await Promise.all([
    listPublicEvents(),
    listPublicSocieties(),
    listSocietyTeams(),
  ]);
  const visible = new Map(societies.map((s) => [s.id, s]));
  const branch = societies.find((s) =>
    ["ieee-sb", "ieee-student-branch"].includes(s.slug),
  );
  const showCore = branch || team.some((m) => !m.society_id);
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
        (s) => s.slug && !["ieee-sb", "ieee-student-branch"].includes(s.slug),
      )
      .map((s) => ({
        title: s.name,
        href: `/societies/${encodeURIComponent(s.slug)}`,
        section: "Society",
        aliases: `IEEE ${s.slug} societies chapters ${s.name.replace(/&/g, "and")}`,
      })),
    ...team
      .filter((m) => {
        if (!m.name?.trim() || (m.society_id && !visible.has(m.society_id)))
          return false;
        return m.section_id === "core"
          ? showCore
          : m.society_id && m.society_id !== branch?.id;
      })
      .map((m) => {
        const chapter =
          m.section_id === "core" ? undefined : visible.get(m.society_id!);
        const code =
          chapter?.slug.replace(/^ieee-/, "").toUpperCase() || "Core team";
        return {
          title: m.name.trim(),
          section: `${m.position || "ExeCom"} · ${code}`,
          href: `/societies#member-${encodeURIComponent(m.id)}`,
          aliases: `execom executive committee ${chapter?.name || "IEEE Sahrdaya student branch"}`,
        };
      }),
  ];
  return Response.json(items, {
    headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
