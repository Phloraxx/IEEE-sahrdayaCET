import { query } from "@/lib/db.server";
import { hasEventCapability } from "@/server/authz/capabilities";
import { loadAssignments } from "@/server/workspace/service";
import { sessionsForEvent, sessionPayload } from "@/server/attendance/service";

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
  }>(
    `SELECT id,date,end_date,venue,checked_in_count,title, society_id, status, check_in_enabled FROM events
			  WHERE is_deleted = 0 ORDER BY date DESC`,
  );

  const visible = [];
  for (const event of events.rows) {
    if (!hasEventCapability(actor, "checkin.manage", { id: event.id, societyId: event.society_id }, assignments)) {
      continue;
    }
    const sessions = await sessionsForEvent(event.id);
    visible.push({
      id: event.id,
      date: event.date,
      endDate: event.end_date || "",
      venue: event.venue || "",
      checkedInCount: event.checked_in_count,
      title: event.title ?? "",
      status: event.status ?? "",
      checkInEnabled: event.check_in_enabled === 1,
      mode: sessions.length ? ("sessions" as const) : ("legacy" as const),
      sessions: await Promise.all(sessions.map(sessionPayload)),
    });
  }

  return { events: visible };
}
