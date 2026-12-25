import { query } from "@/lib/db.server";
import { edition, instant, launch, localDay } from "@/lib/festival";
import { lineup } from "@/server/festival/lineup.server";
import { tracks, type Edition } from "@/server/festival/edition.server";
import { fail } from "@/server/http/errors";

export async function linkableEvents() {
  return (
    await query<{ id: string; title: string; date: string }>(
      `SELECT id,title,date FROM events WHERE status='draft' AND registration_open=0 AND is_deleted=0 AND lower(title) LIKE '%infinia%' ORDER BY date`,
    )
  ).rows.filter((e) => localDay(e.date) === launch.start);
}
export async function previewLineup(event: string, source = lineup) {
  const sessions = (
    await query<{
      id: string;
      title: string;
      starts_at: string;
      ends_at: string;
      venue: string;
    }>(
      `SELECT id,title,starts_at,ends_at,venue FROM event_sessions WHERE event_id=?`,
      [event],
    )
  ).rows;
  const workshops = source.workshops.map((w) => {
    const matches = sessions.filter((s) => s.title.trim() === w.title.trim());
    return { ...w, session: matches.length === 1 ? matches[0] : null };
  });
  const cutoff = instant(source.switchUntil);
  const complete = Boolean(
    source.terms.trim() &&
    source.eligibility.trim() &&
    (!source.switchUntil || cutoff) &&
    workshops.length === launch.workshops &&
    new Set(workshops.map((w) => w.session?.id)).size === launch.workshops &&
    workshops.every(
      (w) =>
        w.title.trim() &&
        w.prerequisites.trim() &&
        w.instructor.trim() &&
        w.session?.venue?.trim() &&
        localDay(w.session.starts_at) === launch.end &&
        localDay(w.session.ends_at) === launch.end &&
        Date.parse(w.session.ends_at) > Date.parse(w.session.starts_at) &&
        (!cutoff || Date.parse(cutoff) < Date.parse(w.session.starts_at)),
    ),
  );
  return { ...source, workshops, cutoff, complete };
}
// Only called inside the revision-checked, audited edition transaction.
export async function prepare(
  e: Edition,
  actor: string,
  now: string,
  source: typeof lineup,
) {
  if (!e.event_id || e.sales_enabled)
    fail(409, "NOT_CLOSED", "Link a draft and turn off registration first.");
  const plan = await previewLineup(e.event_id, source);
  if (!plan.complete)
    fail(
      409,
      "INCOMPLETE",
      "Check eligibility, six session titles, rooms, times, instructors and requirements.",
    );
  const current = await tracks(edition);
  if (
    current.some(
      (t) =>
        t.used > launch.seats ||
        !plan.workshops.some((w) => w.session!.id === t.session_id),
    ) ||
    (
      await query(
        `SELECT 1 FROM registrations WHERE event_id=? AND registration_status IN ('confirmed','pending') UNION ALL SELECT 1 FROM event_waitlist WHERE event_id=? AND status='offered' LIMIT 1`,
        [e.event_id, e.event_id],
      )
    ).rows.length
  )
    fail(
      409,
      "IN_USE",
      "Review existing workshops, offers and bookings before replacing this setup.",
    );
  await query(
    `UPDATE festival_editions SET selection='required',switch_until=? WHERE id=?`,
    [plan.cutoff, edition],
  );
  for (const w of plan.workshops) {
    await query(
      `INSERT INTO festival_tracks(edition,session_id,instructor,prerequisites,capacity,released) VALUES(?,?,?,?,?,1) ON CONFLICT(session_id) DO UPDATE SET instructor=excluded.instructor,prerequisites=excluded.prerequisites,capacity=excluded.capacity,released=1 WHERE festival_tracks.edition=excluded.edition`,
      [edition, w.session!.id, w.instructor, w.prerequisites, launch.seats],
    );
  }
  for (const [section, copy] of [
    ["Eligibility", plan.eligibility],
    ["Pass terms", plan.terms],
  ] as const) {
    await query(
      `UPDATE festival_content SET state='withdrawn' WHERE edition=? AND section=? AND state IN ('published','scheduled')`,
      [edition, section],
    );
    await query(
      `INSERT INTO festival_content(id,edition,section,editor,source,state,approved_by,visibility,copy,rights,fallback,updated_at) VALUES(?,?,?,?,'lineup.server.ts','published',?,'public',?,'IEEE Sahrdaya','Registration closed',?)`,
      [crypto.randomUUID(), edition, section, actor, actor, copy.trim(), now],
    );
  }
  return { prior: current, detail: plan };
}
