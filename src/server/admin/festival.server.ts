import { query, withTransaction } from "@/lib/db.server";
import {
  edition,
  instant,
  modes,
  sections,
  states,
  type Transition,
} from "@/lib/festival";
import {
  clock,
  getEdition,
  readiness,
  tracks,
  type Edition,
} from "@/server/festival/edition.server";
import { fail } from "@/server/http/errors";

type Entry = {
  id: string;
  section: string;
  editor: string;
  source: string;
  state: string;
  approved_by: string | null;
  publish_at: string | null;
  visibility: string;
  copy: string;
  rights: string;
  fallback: string;
  updated_at: string;
};
const empty: Edition = {
  id: edition,
  event_id: null,
  schedule: "[]",
  override_mode: null,
  override_until: null,
  sales_enabled: 0,
  reservation_pause: "",
  checkout_pause: "",
  selection: "unresolved",
  switch_until: null,
  revision: 0,
};
export async function dashboard(now = Date.now()) {
  const e = (await getEdition()) ?? empty;
  const { event, missing, open, released, capacity, occupied } =
    await readiness(e, now);
  const events = (
    await query<{ id: string; title: string; slug: string }>(
      `SELECT id,title,slug FROM events WHERE is_deleted=0 AND status IN ('draft','published') ORDER BY date DESC`,
    )
  ).rows;
  const sessions = (
    await query<{ id: string; title: string }>(
      `SELECT id,title FROM event_sessions WHERE event_id=? ORDER BY starts_at`,
      [e.event_id],
    )
  ).rows;
  const content = (
    await query<Entry>(
      "SELECT * FROM festival_content WHERE edition=? ORDER BY updated_at DESC",
      [edition],
    )
  ).rows;
  const history = (
    await query<{
      action: string;
      name: string;
      created_at: string;
      note: string;
    }>(
      `SELECT a.action,coalesce(u.name,'Former operator') name,a.created_at,a.note FROM admin_audit_log a LEFT JOIN users u ON u.id=a.actor_id WHERE a.entity_type='festival' AND a.entity_id=? ORDER BY a.created_at DESC LIMIT 15`,
      [edition],
    )
  ).rows;
  const stats = (
    await query<{
      waiting: number;
      pending: number;
      collected: number;
      refunded: number;
      queued: number;
      review: number;
    }>(
      `SELECT
    (SELECT count(*) FROM event_waitlist WHERE event_id=? AND status IN ('offered','waiting')) waiting,
    (SELECT count(*) FROM registrations WHERE event_id=? AND registration_status='pending') pending,
    (SELECT count(*) FROM notification_outbox WHERE event_id=? AND status IN ('pending','sending','failed')) queued,
    coalesce(sum(collected_paise),0) collected,coalesce(sum(refunded_paise),0) refunded,coalesce(sum(manual_review),0) review FROM payments WHERE event_id=?`,
      Array(4).fill(e.event_id),
    )
  ).rows[0]!;
  return {
    e,
    event,
    events,
    missing,
    capacity,
    occupied,
    open,
    content,
    history,
    released,
    sessions,
    stats,
    tracks: await tracks(edition),
    ...clock(e, now),
    now: new Date(now).toISOString(),
  };
}
function reject(message: string): never {
  return fail(409, "FESTIVAL_CHANGE", message);
}
export async function editFestival(actor: string, form: FormData) {
  const value = (key: string) => String(form.get(key) ?? "").trim();
  const required = (key: string, max = 200) => {
    const text = value(key);
    if (!text || text.length > max)
      reject(`Enter ${key} (up to ${max} characters).`);
    return text;
  };
  const date = (key: string) =>
    instant(value(key)) ?? reject("Enter a valid date and time in IST.");
  const intent = value("intent");
  return withTransaction(async () => {
    const now = Date.now(),
      iso = new Date(now).toISOString();
    await query("INSERT OR IGNORE INTO festival_editions(id) VALUES(?)", [
      edition,
    ]);
    const before = (await getEdition())!;
    if (value("revision") !== String(before.revision))
      reject("Another organiser made a change. Reload before editing.");
    let note = "",
      detail: unknown = null,
      prior: unknown = null;
    switch (intent) {
      case "link": {
        const id = required("event");
        if (
          before.event_id ||
          !(
            await query(
              `SELECT id FROM events WHERE id=? AND is_deleted=0 AND status='draft' AND registration_open=0`,
              [id],
            )
          ).rows.length
        )
          reject("Link a closed draft event once, before publication.");
        await query("UPDATE festival_editions SET event_id=? WHERE id=?", [
          id,
          edition,
        ]);
        note = id;
        break;
      }
      case "schedule": {
        const schedule: Transition[] = modes.flatMap((mode) =>
          value(mode) ? [{ mode, at: date(mode) }] : [],
        );
        if (new Set(schedule.map((t) => t.at)).size !== schedule.length)
          reject("Choose distinct transition times.");
        await query("UPDATE festival_editions SET schedule=? WHERE id=?", [
          JSON.stringify(schedule),
          edition,
        ]);
        note = `${schedule.length} transitions`;
        break;
      }
      case "override":
      case "rollback": {
        const mode = modes.find((m) => m === value("mode"));
        const until = intent === "override" ? date("until") : null;
        if (until && (!mode || until <= iso))
          reject("Select a mode with a future expiry.");
        await query(
          "UPDATE festival_editions SET override_mode=?,override_until=? WHERE id=?",
          [until ? mode : null, until, edition],
        );
        note = until ? `${mode} until ${until}` : "Automatic schedule";
        break;
      }
      case "pause":
      case "resume": {
        const column =
          value("desk") === "checkout" ? "checkout_pause" : "reservation_pause";
        const reason = intent === "pause" ? required("reason") : "";
        await query(`UPDATE festival_editions SET ${column}=? WHERE id=?`, [
          reason,
          edition,
        ]);
        note = `${column}: ${reason || "resumed"}`;
        break;
      }
      case "sales": {
        const enable = value("enable") === "yes";
        const { missing } = await readiness(before, now);
        if (enable && missing.length) reject(missing.join(" · "));
        await query("UPDATE festival_editions SET sales_enabled=? WHERE id=?", [
          Number(enable),
          edition,
        ]);
        note = enable ? "Enabled within event window" : "Disabled";
        break;
      }
      case "policy": {
        const policy = value("selection");
        if (!["required", "deferred"].includes(policy))
          reject("Choose a workshop policy.");
        const until = value("cutoff") ? date("cutoff") : null;
        await query(
          "UPDATE festival_editions SET selection=?,switch_until=? WHERE id=?",
          [policy, until, edition],
        );
        note = policy;
        break;
      }
      case "track": {
        const id = required("session"),
          cap = Number(value("capacity"));
        const session = (
          await query<{
            title: string;
            venue: string;
            starts_at: string;
            ends_at: string;
          }>("SELECT * FROM event_sessions WHERE id=? AND event_id=?", [
            id,
            before.event_id,
          ])
        ).rows[0];
        const all = await tracks(edition),
          current = all.find((t) => t.session_id === id);
        if (
          !session ||
          !session.venue?.trim() ||
          !(Date.parse(session.ends_at) > Date.parse(session.starts_at))
        )
          reject("Set the session room and times first.");
        if (!Number.isSafeInteger(cap) || cap < 1 || cap < (current?.used ?? 0))
          reject("Capacity must cover existing assignments.");
        const released = Number(value("release") === "yes");
        if (current?.used && !released)
          reject(
            "An occupied workshop cannot be withdrawn. Reassign attendees first.",
          );
        const instructor = required("instructor"),
          prerequisites = required("prerequisites", 500);
        await query(
          `INSERT INTO festival_tracks(edition,session_id,instructor,prerequisites,capacity,released) VALUES(?,?,?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET instructor=excluded.instructor, prerequisites=excluded.prerequisites,capacity=excluded.capacity,released=excluded.released WHERE festival_tracks.edition=excluded.edition`,
          [edition, id, instructor, prerequisites, cap, released],
        );
        if (current && (cap < current.capacity || !released)) {
          const { capacity, occupied } = await readiness(before, now);
          if (capacity < occupied)
            reject(
              "Existing passes and active offers need more workshop places.",
            );
        }
        prior = current;
        detail = { id, instructor, prerequisites, cap, released };
        note = `${session.title} · ${cap} seats`;
        break;
      }
      case "content": {
        const id = value("id") || crypto.randomUUID();
        const existing = (
          await query<Entry>(
            "SELECT * FROM festival_content WHERE edition=? AND id=?",
            [edition, id],
          )
        ).rows[0];
        if (value("id") && !existing) reject("Unknown content item.");
        const section = sections.find((s) => s === value("section")),
          state = states.find((s) => s === value("state"));
        if (!state || !section) reject("Check section and release state.");
        const live = state === "published" || state === "scheduled";
        if (live && value("approve") !== "yes")
          reject("Confirm approval and rights before release.");
        const at = state === "scheduled" ? date("publish") : null;
        if (at && at <= iso) reject("Use a future release time.");
        const fields = [
          section,
          required("editor"),
          required("source", 500),
          state,
          live ? actor : null,
          at,
          live ? "public" : "internal",
          required("copy", 2000),
          required("rights"),
          required("fallback"),
          iso,
        ];
        if (existing)
          await query(
            "UPDATE festival_content SET section=?,editor=?,source=?,state=?,approved_by=?,publish_at=?,visibility=?,copy=?,rights=?,fallback=?,updated_at=? WHERE id=? AND edition=?",
            [...fields, id, edition],
          );
        else
          await query(
            "INSERT INTO festival_content(id,edition,section,editor,source,state,approved_by,publish_at,visibility,copy,rights,fallback,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
            [id, edition, ...fields],
          );
        prior = existing;
        detail = (
          await query<Entry>("SELECT * FROM festival_content WHERE id=?", [id])
        ).rows[0];
        note = `${section} · ${state}`;
        break;
      }
      default:
        reject("Unknown change.");
    }
    await query("UPDATE festival_editions SET revision=revision+1 WHERE id=?", [
      edition,
    ]);
    const after = (await getEdition())!;
    await query(
      `INSERT INTO admin_audit_log(id,event_id,actor_id,action,note,before,after,entity_type,entity_id,outcome) VALUES(?,?,?,?,?,?,?,'festival',?,'success')`,
      [
        crypto.randomUUID(),
        after.event_id,
        actor,
        `festival.${intent}`,
        note,
        JSON.stringify({ before, prior }),
        JSON.stringify({ after, detail }),
        edition,
      ],
    );
    return { message: "Changes saved and recorded." };
  });
}
