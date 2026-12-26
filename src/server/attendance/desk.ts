import { query } from "@/lib/db.server";
import { hasEventCapability } from "@/server/authz/capabilities";
import { loadAssignments } from "@/server/workspace/service";
import {
  sessionSummary,
  sessionCounts,
  type SessionRow,
} from "@/server/attendance/service";

import type { Actor } from "@/server/authz/capabilities";
export async function attendanceDesk(actor: Actor) {
  const assignments = await loadAssignments(actor.id);

  const events = await query<{
    id: string;
    date: string;
    end_date: string | null;
    venue: string | null;
    checked_in_count: number;
    title: string | null;
    society_id: string | null;
    status: string | null;
    check_in_enabled: number;
    festival:number;
  }>(
    `SELECT id,date,end_date,venue,checked_in_count,title, society_id, status, check_in_enabled, EXISTS(SELECT 1 FROM festival_editions f WHERE f.id='infinia-3' AND f.event_id=events.id) festival FROM events
			  WHERE is_deleted = 0 AND (? = 1 OR status='published') ORDER BY date DESC`,
    [actor.role === 'admin' ? 1 : 0],
  );

  const allowed = events.rows.filter((event) =>
    hasEventCapability(
      actor,
      "checkin.manage",
      { id: event.id, societyId: event.society_id },
      assignments,
    ),
  );
  const sessions = (
    await query<SessionRow>(
      `SELECT * FROM event_sessions WHERE event_id IN (SELECT value FROM json_each(?))
    ORDER BY event_id,sort_order,starts_at,id`,
      [JSON.stringify(allowed.map((e) => e.id))],
    )
  ).rows;
  const counts = await sessionCounts(sessions.map((s) => s.id));
  const grouped = new Map<string, ReturnType<typeof sessionSummary>[]>();
  for (const row of sessions) {
    const list = grouped.get(row.event_id) ?? [];
    list.push(sessionSummary(row, counts.get(row.id) ?? 0));
    grouped.set(row.event_id, list);
  }
  const visible = [];
  for (const event of allowed) {
    const summaries = grouped.get(event.id) ?? [];
    visible.push({
      id: event.id,
      date: event.date,
      endDate: event.end_date || "",
      venue: event.venue || "",
      checkedInCount: event.checked_in_count,
      title: event.title ?? "",
      status: event.status ?? "",
      checkInEnabled: event.check_in_enabled === 1,
      festival:!!event.festival,
      mode: summaries.length ? ("sessions" as const) : ("legacy" as const),
      sessions: summaries,
    });
  }

  return { events: visible };
}
