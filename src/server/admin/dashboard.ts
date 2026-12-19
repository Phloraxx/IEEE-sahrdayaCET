import { query } from "@/lib/db.server";
import { readPreference } from "@/lib/desk";
import { accessibleEventIds, listPayments } from "./service";
import type { WorkspaceContext } from "./guard";

export async function workList(
  { actor, workspace }: WorkspaceContext,
  cookies: string,
) {
  const finance = workspace.branchCapabilities.includes("finance.view");
  const ids = await accessibleEventIds(actor, "registrations.manage");
  const scope =
    ids === null
      ? "1"
      : ids.length
        ? `e.id IN (${ids.map(() => "?").join(",")})`
        : "0";
  const params = ids ?? [];
  const now = new Date().toISOString();
  const events = await query<{
    id: string;
    title: string;
    society_id: string | null;
    date: string;
    venue: string;
    registered_count: number;
    max_capacity: number;
    status: string;
    host: string;
    check_in_enabled: number;
    checked_in_count: number;
  }>(
    `
SELECT e.id,e.title,e.society_id,e.date,e.venue,e.registered_count,e.max_capacity,e.status,s.name AS host,e.check_in_enabled,e.checked_in_count
FROM events e LEFT JOIN societies s ON s.id=e.society_id
 WHERE ${scope} AND e.is_deleted=0 AND (e.status='draft' OR (e.status='published' AND coalesce(nullif(e.end_date,''),e.date)>=?))
 ORDER BY e.status='draft',e.date LIMIT 8`,
    [...params, now],
  );
  const tasks: { label: string; hint: string; to: string; urgent: boolean }[] =
    [];
  if (finance) {
    const ledger = await listPayments(actor, { attention: true, perPage: 1 });
    if (ledger.total)
      tasks.push({
        label: `Review ${ledger.total} flagged payment${ledger.total === 1 ? "" : "s"}`,
        hint: "Check settlement and refund evidence",
        to: "/admin/finance",
        urgent: true,
      });
  }
  const flags = await query<{
    id: string;
    title: string;
    pending: number;
    collision: number;
    failed: number;
  }>(
    `
 SELECT e.id,e.title,
 (SELECT count(*) FROM registrations r WHERE r.event_id=e.id AND r.registration_status='pending' AND coalesce(nullif(r.registration_date,''),r.created_at)<?) pending,
 ${finance ? "(SELECT count(*) FROM registrations r WHERE r.event_id=e.id AND r.registration_status='cancelled' AND r.payment_status='paid')" : "0"} collision,
 (SELECT count(*) FROM notification_outbox n WHERE n.registration_id IN (SELECT id FROM registrations WHERE event_id=e.id) AND n.kind IN ('ticket','receipt') AND n.status='failed' AND n.attempts>=8) failed
 FROM events e WHERE e.is_deleted=0 AND ${scope} AND (pending+collision+failed)>0 ORDER BY collision DESC,failed DESC,pending DESC`,
    [new Date(Date.now() - 600000).toISOString(), ...params],
  );
  for (const row of flags.rows) {
    const path = `/admin/events/${row.id}`;
    if (row.collision)
      tasks.push({
        label: `${row.collision} paid but cancelled`,
        hint: `${row.title} — paid attendees were cancelled, so their payment needs a refund decision before it can be closed.`,
        to: `${path}?tab=payments`,
        urgent: true,
      });
    if (row.failed)
      tasks.push({
        label: `${row.failed} failed deliver${row.failed === 1 ? "y" : "ies"}`,
        hint: `${row.title} — ticket or receipt mail failed repeatedly; those attendees may not have their ticket.`,
        to: `/admin/events/registrations?event=${row.id}&delivery=failed`,
        urgent: false,
      });
    if (row.pending)
      tasks.push({
        label: `${row.pending} pending over 10 minutes`,
        hint: `${row.title} — registrations have been pending over 10 minutes and may need a nudge or a check.`,
        to: `/admin/events/registrations?event=${row.id}&status=pending`,
        urgent: false,
      });
  }
  const recent: { label: string; to: string; detail: string }[] = [];
  for (const to of readPreference(cookies, actor.id, "recent")
    .split(",")
    .slice(0, 5)) {
    const inline =
      to.match(
        /^\/admin\/(?:events\/registrations|finance)\?detail=([\w-]+)$/,
      ) || to.match(/^\/admin\/events\/[\w-]+\?detail=([\w-]+)$/);
    if (inline) {
      const hit = (
        await query<{ label: string }>(
          `SELECT r.user_name label FROM events e JOIN registrations r ON e.id=r.event_id WHERE ${scope} AND r.id=? AND e.is_deleted=0`,
          [...params, inline[1]],
        )
      ).rows[0];
      if (hit)
        recent.push({
          label: hit.label || inline[1]!,
          to,
          detail: "Registration",
        });
      continue;
    }
    const match = to.match(/^\/admin\/(events|registrations)\/([\w-]+)$/);
    if (!match) continue;
    if (match[2] === "registrations" || match[2] === "certificates") continue;
    const reg = match[1] === "registrations";
    const hit = (
      await query<{ label: string }>(
        `SELECT ${reg ? "r.user_name" : "e.title"} label FROM events e ${reg ? "JOIN registrations r ON e.id=r.event_id" : ""} WHERE ${scope} AND ${reg ? "r" : "e"}.id=? AND e.is_deleted=0`,
        [...params, match[2]],
      )
    ).rows[0];
    if (hit)
      recent.push({
        label: hit.label || match[2]!,
        to,
        detail: reg ? "Registration" : "Event",
      });
  }
  const actions = await query<{
    id: string;
    title: string;
    action: string;
    registration_id: string;
  }>(
    `
 SELECT e.id,e.title,l.action,l.registration_id FROM admin_audit_log l JOIN events e ON e.id=l.event_id
 WHERE l.actor_id=? AND ${scope} AND e.is_deleted=0 ORDER BY l.created_at DESC LIMIT 4`,
    [actor.id, ...params],
  );
  for (const row of actions.rows)
    recent.push({
      label: row.title,
      detail: row.action.replace(/[._-]/g, " "),
      to: row.registration_id
        ? `/admin/registrations/${row.registration_id}`
        : `/admin/events/${row.id}`,
    });
  // Waitlist total across the same scoped events (SQL-scoped like the rest).
  const waitlistRows = await query<{ n: number }>(
    `SELECT count(*) AS n FROM event_waitlist w JOIN events e ON e.id = w.event_id
      WHERE w.status = 'waiting' AND ${scope}`,
    params,
  );
  const waitlist = waitlistRows.rows[0]?.n ?? 0;
  // Count the complete authorized scope, independently from the eight agenda slots.
  const counts = (
    await query<{
      liveNow: number;
      checkedIn: number;
      drafts: number;
      registered: number;
    }>(
      `
    SELECT count(*) FILTER (WHERE e.status='published' AND e.date<=? AND e.check_in_enabled=1) liveNow,
      coalesce(sum(e.checked_in_count) FILTER (WHERE e.status='published'),0) checkedIn,
      coalesce(sum(e.registered_count) FILTER (WHERE e.status='published'),0) registered,
      count(*) FILTER (WHERE e.status='draft') drafts
    FROM events e WHERE ${scope} AND e.is_deleted=0 AND
      (e.status='draft' OR (e.status='published' AND coalesce(nullif(e.end_date,''),e.date)>=?))`,
      [now, ...params, now],
    )
  ).rows[0]!;
  const stats = { ...counts, waitlist };
  return {
    tasks: tasks.sort((a, b) => Number(b.urgent) - Number(a.urgent)),
    events: events.rows,
    recent,
    now,
    stats,
  };
}
