import type { LoaderFunctionArgs } from "react-router";
import { requireWorkspace } from "@/server/admin/guard";
import { query } from "@/lib/db.server";
import { hasScopedWorkspaceCapability } from "@/lib/workspace-permissions";
import { latestCreditSQL } from "@/server/attendance/service";

// This is a lookup, not an admission command. Never return full ticket codes or contact details.
export async function loader({ request }: LoaderFunctionArgs) {
  const { actor, workspace } = await requireWorkspace(request, "checkin.manage");
  const params = new URL(request.url).searchParams;
  const eventId = params.get("event") || "",
    session = params.get("session") || "";
  const event = (
    await query<{ society_id: string }>(
      `SELECT society_id FROM events WHERE id=? AND is_deleted=0 AND (?=1 OR status='published')`,
      [eventId,actor.role === 'admin' ? 1 : 0],
    )
  ).rows[0];
  const headers = { "Cache-Control": "private, no-store" };
  if (
    !event ||
    !hasScopedWorkspaceCapability(workspace, "checkin.manage", {
      eventId,
      societyId: event.society_id,
    })
  )
    throw new Response("Forbidden", { status: 403, headers });
  const sessions = await query<{ id: string }>(
    "SELECT id FROM event_sessions WHERE event_id=?",
    [eventId],
  );
  if (
    session
      ? !sessions.rows.some((s) => s.id === session)
      : sessions.rows.length > 0
  )
    throw new Response("Select a valid checkpoint", { status: 400, headers });
  const term = (params.get("q") || "").trim().slice(0, 80);
  const size = 12;
  const filter = `r.event_id=? AND r.registration_status='confirmed'${term ? ` AND (instr(lower(r.user_name),lower(?))>0 OR lower(substr(r.ticket_id,-4))=lower(?))` : ""}`;
  const args = term ? [eventId, term, term] : [eventId];
  const total =
    (
      await query<{ n: number }>(
        `SELECT count(*) n FROM registrations r WHERE ${filter}`,
        args,
      )
    ).rows[0]?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(
    pages,
    Math.max(1, Math.trunc(Number(params.get("page")) || 1)),
  );
  const rows = (
    await query<{
      id: string;
      name: string;
      suffix: string | null;
      present: number;
    }>(
      `SELECT r.id,r.user_name name, substr(r.ticket_id,-4) suffix,
    ${session ? latestCreditSQL : "r.checked_in"} present FROM (SELECT id,user_name,ticket_id,checked_in FROM registrations r WHERE ${filter}
    ORDER BY r.user_name COLLATE NOCASE,r.id LIMIT ? OFFSET ?) r`,
      [...(session ? [session] : []), ...args, size, (page - 1) * size],
    )
  ).rows;
  return Response.json({ rows, total, page, pages }, { headers });
}
