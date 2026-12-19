import { latestBackupMs } from "@/server/jobs/backup";
import { query, withTransaction } from "@/lib/db.server";
import { audit } from "@/server/audit";
import { requireWorkspace } from "./guard";
import { fail } from "@/server/http/errors";

export async function requireRecords(request: Request) {
  const { actor } = await requireWorkspace(request);
  if (actor.role !== "admin")
    throw new Response("Branch administrators only", {
      status: 403,
      headers: { "Cache-Control": "no-store" },
    });
  return actor;
}
// Fixed projections: no arbitrary SQL, authentication columns, tokens or unfiltered audit payloads.
const sources = {
  members: `SELECT u.id,coalesce(nullif(u.display_name,''),u.name,u.email) label,u.email detail,u.role state,u.created_at stamp,u.display_name original FROM users u`,
  events: `SELECT id,title label,venue detail,status state,date stamp FROM events WHERE is_deleted=0`,
  registrations: `SELECT r.id,r.user_name label,e.title detail,r.registration_status state,r.created_at stamp,r.event_id event FROM registrations r JOIN events e ON e.id=r.event_id`,
  certificates: `SELECT id,recipient_name_snapshot label,event_title_snapshot detail,status state,issued_at stamp,event_id event FROM certificates`,
  activity: `SELECT a.id,a.action label,coalesce(u.display_name,u.name,u.email,'System') detail,a.outcome state,a.created_at stamp,a.event_id event FROM admin_audit_log a LEFT JOIN users u ON u.id=a.actor_id`,
  mail: `SELECT n.id,n.recipient label,coalesce(a.subject,e.title,'Branch') detail,n.status state,n.created_at stamp,n.kind kind,n.announcement_id announcement,coalesce(n.event_id,r.event_id) event,n.registration_id registration,n.attempts attempts FROM notification_outbox n LEFT JOIN registrations r ON r.id=n.registration_id LEFT JOIN events e ON e.id=coalesce(n.event_id,r.event_id) LEFT JOIN announcements a ON a.id=n.announcement_id`,
};
export type Collection = keyof typeof sources;
type Row = {
  id: string;
  label: string;
  detail: string;
  state: string;
  stamp: string;
  original?: string | null;
  event?: string;
  kind?: string;
  registration?: string;
  attempts?: number;
  announcement?: string | null;
};
export async function records(
  request: Request,
  view: "mail" | "database" = "database",
) {
  await requireRecords(request);
  const url = new URL(request.url),
    params = url.searchParams;
  const key = params.get("table") || "members";
  const table: Collection =
    view === "mail"
      ? "mail"
      : Object.hasOwn(sources, key) && key !== "mail"
        ? (key as Collection)
        : "members";
  const q = (params.get("q") || "").trim().slice(0, 100);
  const event = table === "mail" ? params.get("event") || "" : "";
  const announcement = table === "mail" ? params.get("announcement") || "" : "";
  const state = table === "mail" ? params.get("state") || "" : "";
  const conditions: string[] = [],
    values: string[] = [];
  if (q) {
    conditions.push(
      "(instr(lower(label),lower(?)) OR instr(lower(detail),lower(?)) OR id=? OR state=?)",
    );
    values.push(q, q, q, q);
  }
  if (event) {
    conditions.push("event=?");
    values.push(event);
  }
  if (announcement) {
    conditions.push("announcement=?");
    values.push(announcement);
  }
  if (state) {
    conditions.push("state=?");
    values.push(state);
  }
  const from = `FROM (${sources[table]}) ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""}`;
  const total =
    (await query<{ n: number }>(`SELECT COUNT(*) n ${from}`, values)).rows[0]
      ?.n || 0;
  const size = 20,
    pages = Math.max(1, Math.ceil(total / size)),
    page = Math.min(
      pages,
      Math.max(1, Math.floor(Number(params.get("page")) || 1)),
    );
  const rows = (
    await query<Row>(
      `SELECT * ${from} ORDER BY stamp DESC,id DESC LIMIT ? OFFSET ?`,
      [...values, size, (page - 1) * size],
    )
  ).rows;
  const title = event
    ? (
        await query<{ title: string }>("SELECT title FROM events WHERE id=?", [
          event,
        ])
      ).rows[0]?.title
    : null;
  const report = announcement
    ? (
        await query<{
          subject: string;
          body: string;
          total: number;
          sent: number;
          waiting: number;
          simulated: number;
          failed: number;
        }>(
          `SELECT a.subject,a.body,count(*) total,sum(n.status='sent') sent,
        sum(n.status IN ('pending','sending')) waiting,sum(n.status='stubbed') simulated,sum(n.status='failed') failed
      FROM announcements a JOIN notification_outbox n ON n.announcement_id=a.id
      WHERE a.id=? AND (?='' OR a.event_id=?) GROUP BY a.id`,
          [announcement, event, event],
        )
      ).rows[0]
    : null;
  return {
    report,
    announcement,
    table,
    q,
    event,
    title,
    state,
    total,
    page,
    pages,
    rows,
    backup: table === "mail" ? 0 : latestBackupMs(),
  };
}
export async function editName(request: Request) {
  const actor = await requireRecords(request);
  const body = await request.formData(),
    id = String(body.get("id") || ""),
    name = String(body.get("name") || "").trim(),
    original = String(body.get("original") || "");
  if (
    body.get("intent") !== "rename" ||
    !name ||
    name.length > 100 ||
    /\p{C}/u.test(name)
  )
    fail(400, "INVALID_NAME", "Enter a display name of 1–100 characters.");
  return withTransaction(async () => {
    const before = (
      await query<{ display_name: string | null }>(
        "SELECT display_name FROM users WHERE id=?",
        [id],
      )
    ).rows[0];
    if (!before || original !== (before.display_name ?? ""))
      fail(409, "CONFLICT", "This record changed. Reload before editing.");
    if (name !== original) {
      await query("UPDATE users SET display_name=?,updated_at=? WHERE id=?", [
        name,
        new Date().toISOString(),
        id,
      ]);
      await audit({
        actorId: actor.id,
        entityType: "user",
        entityId: id,
        action: "member.display_name",
        before: before.display_name,
        after: name,
      });
    }
    return { id, notice: "Display name saved." };
  });
}
