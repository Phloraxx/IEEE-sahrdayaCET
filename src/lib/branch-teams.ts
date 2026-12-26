/** Public sections from the pre-merger Execom directory. Never infer publication
 * from a free-text role, or treat every unassigned member as a branch officer. */
export const branchTeams = new Map([
  ["core", "Core team"],
  ["tech", "Technical"],
  ["epd", "Event Proposal & Drafting"],
  ["media", "Media"],
  ["ec", "Event coordination"],
  ["design", "Design"],
  ["content", "Content & Documentation"],
  ["documentation", "Documentation"],
  ["doc", "Documentation"],
  ["qrt", "Quick Response Team"],
]);
export const isBranch = (slug: string) => ["ieee-sb", "ieee-student-branch"].includes(slug.toLowerCase());
export const teamAnchor = (id: string) => (id === "core" ? "core-team" : id === "doc" ? "documentation" : id);
