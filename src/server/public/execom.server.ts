import { directoryMembers } from "./team-directory.server";
import type { ExecomMemberDoc } from "@/types/execom";

export async function fetchExecomData(): Promise<ExecomMemberDoc[]> {
  const members = await directoryMembers();
  return members.map((row, index) => ({
    id: row.id,
    name: row.name,
    order: row.order,
    slNo: row.order || index + 1,
    department: row.department,
    semester: row.semester,
    position: row.position,
    section: row.group,
    sectionId: row.sectionId,
    photoUrl: row.photoUrl,
    linkedin: row.linkedin || undefined,
    instagram: row.instagram || undefined,
    portfolio: row.portfolio || undefined,
  }));
}
