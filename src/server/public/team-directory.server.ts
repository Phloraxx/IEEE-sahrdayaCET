import { listSocietyTeams } from "./repo.server";
import { branchTeams, isBranch, teamAnchor } from "@/lib/branch-teams";
import { buildFileUrl } from "@/lib/records";

export async function directoryMembers() {
  const rows = await listSocietyTeams();
  return rows.flatMap((row) => {
    const section = row.section_id?.trim().toLowerCase() || "";
    const branch = !row.slug || isBranch(row.slug) || branchTeams.has(section);
    const group = branch ? branchTeams.get(section) : row.society_name;
    if (!group || !row.name.trim()) return [];
    return [
      {
        order: row.sort_order || 0,
        department: row.department || "",
        semester: row.batch || "",
        sectionId: section,
        id: row.id,
        name: row.name.trim(),
        position: row.position || "",
        group,
        team: branch ? teamAnchor(section) : null,
        path: branch ? "/teams" : `/societies/${encodeURIComponent(row.slug!)}`,
        photoUrl: row.photo ? buildFileUrl("execom", row.id, row.photo) : "",
        portfolio: row.portfolio,
        linkedin: row.linkedin,
        instagram: row.instagram,
      },
    ];
  });
}
