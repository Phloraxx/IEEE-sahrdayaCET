import { query } from "@/lib/db.server";
import { edition } from "@/lib/festival";

// Same publication store as the booking disclosures. These switches are internal
// metadata only; participant loaders still explicitly select each public field.
export const displayLabels = {
  prices: "Poster prices",
  seats: "Poster seat counts",
  timetable: "Workshop rooms and times",
  instructors: "Poster instructors",
} as const;
export type DisplayKey = keyof typeof displayLabels;
export async function displaySettings() {
  const flags = {
    prices: false,
    seats: true,
    timetable: false,
    instructors: true,
  };
  const { rows } = await query<{ section: string; state: string }>(
    `SELECT section, state FROM festival_content WHERE edition=? AND source='infinia-desk' AND visibility='internal'`,
    [edition],
  );
  for (const { section, state } of rows) {
    if (Object.hasOwn(flags, section))
      flags[section as DisplayKey] = state === "published";
  }
  return flags;
}
export async function setDisplay(
  key: DisplayKey,
  on: boolean,
  actor: string,
  iso: string,
) {
  await query(
    `INSERT INTO festival_content(id,edition,section,editor,source,state,approved_by,visibility,copy,rights,fallback,updated_at)
  VALUES(?,?,?,?,'infinia-desk',?,?,'internal',?,'','',?)
  ON CONFLICT(id) DO UPDATE SET state=excluded.state,editor=excluded.editor,approved_by=excluded.approved_by,updated_at=excluded.updated_at`,
    [
      `${edition}:display:${key}`,
      edition,
      key,
      actor,
      on ? "published" : "withdrawn",
      actor,
      displayLabels[key],
      iso,
    ],
  );
}
