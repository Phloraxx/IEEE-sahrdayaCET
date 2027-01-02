import { setupFestival } from "./setup-infinia.server";
import { importReferrals } from "@/server/festival/referrals.server";
import { checkCollector } from "@/server/payments/polling";
import { getConfig, paymentConfigured } from "@/server/payments/paygate";
import { workshopSeats } from "@/server/festival/lineup.server";
import {
  displaySettings,
  displayLabels,
  setDisplay,
  type DisplayKey,
} from "@/server/festival/display.server";
import { lineup } from "@/server/festival/lineup.server";
import { prepare, linkableEvents } from "./prepare-infinia.server";
import { launch } from "@/lib/festival";
import { query, withTransaction } from "@/lib/db.server";
import { edition, instant, modes, type Transition } from "@/lib/festival";
import {
  clock,
  getEdition,
  readiness,
  tracks,
  type Edition,
} from "@/server/festival/edition.server";
import { fail } from "@/server/http/errors";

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
  const { event, missing, open, capacity, occupied } = await readiness(e, now);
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
      confirmed: number;
      checked: number;
      waiting: number;
      pending: number;
      collected: number;
      refunded: number;
      queued: number;
      review: number;
    }>(
      `SELECT
    (SELECT count(*) FROM registrations WHERE event_id=? AND registration_status='confirmed') confirmed,
    (SELECT count(*) FROM registrations WHERE event_id=? AND registration_status='confirmed' AND checked_in=1) checked,
    (SELECT count(*) FROM event_waitlist WHERE event_id=? AND status IN ('offered','waiting')) waiting,
    (SELECT count(*) FROM registrations WHERE event_id=? AND registration_status='pending') pending,
    (SELECT count(*) FROM notification_outbox o LEFT JOIN registrations r ON r.id=o.registration_id WHERE coalesce(o.event_id,r.event_id)=? AND o.status IN ('pending','sending','failed')) queued,
    coalesce(sum(min(collected_paise,final_fee_paise)),0) collected,
    coalesce(sum(min(refunded_paise,final_fee_paise)),0) refunded,
    coalesce(sum(manual_review),0) review FROM payments WHERE event_id=?`,
      Array(6).fill(e.event_id),
    )
  ).rows[0]!;
  return {
    e,
    event,
    missing,
    capacity,
    occupied,
    open,
    history,
    display: await displaySettings(),
    stats,
    tracks: await tracks(edition),
    ...clock(e, now),
    now: new Date(now).toISOString(),
  };
}
function reject(message: string): never {
  return fail(409, "FESTIVAL_CHANGE", message);
}
export async function editFestival(
  actor: string,
  form: FormData,
  source = lineup,
) {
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
  // No network inside the SQLite writer. Never gate an emergency pause.
  const config = getConfig();
  if (config.production && ((intent === "sales" && value("enable") === "yes") || intent === "resume")) {
    if (!config.url.startsWith("https://") || !paymentConfigured(config)) reject("Configure the production payment gateway before resuming.");
    try {
      await checkCollector(fetch, config.url, true, false, config.festivalMerchant
        ? { key: config.apiKey, requireReady: true } : undefined);
    } catch {
      reject("Check gateway merchant access, phone status and receiving capacity. Sales have not changed.");
    }
  }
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
      case "referrals": {
        if (!before.event_id) reject("Link the festival first.");
        const added = await importReferrals(before.event_id, required("roster", 60000));
        detail = { added };
        note = `Added ${added.length} referral codes`;
        break;
      }
      case "link": {
        const id = required("event");
        if (
          before.event_id ||
          !(await linkableEvents()).some((row) => row.id === id) ||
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
      case "setup": {
        ({ prior, detail } = await setupFestival(before, actor, form, iso));
        note = "Approved six workshops and registration window · sales off";
        break;
      }
      case "prepare": {
        ({ prior, detail } = await prepare(before, actor, iso, source));
        note = "Approved pass details and six 50-seat workshops";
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
      case "toggle": {
        const key = required("desk");
        if (!["yes", "no"].includes(value("enable")))
          reject("Choose on or off.");
        const on = value("enable") === "yes";
        const { event } = await readiness(before, now);
        if (!event || event.is_deleted) reject("Event unavailable.");
        if (key === "scanners") {
          const sessions = (await tracks(edition)).filter((t) => t.released);
          if (!sessions.length) reject("Set up workshops first.");
          if (on && (!event.check_in_enabled || event.status !== "published"))
            reject("Enable event entry first.");
          if (
            on &&
            (
              await query(
                "SELECT 1 FROM events WHERE id=? AND attendance_qualification_locked=1",
                [event.id],
              )
            ).rows.length
          )
            reject("Attendance has been locked.");
          const active = sessions.filter(
            (s) => s.attendance_enabled && s.check_in_enabled,
          ).length;
          if (active === (on ? sessions.length : 0))
            reject("Scanner settings changed. Refresh the desk.");
          prior = { key, active };
          await query(
            `UPDATE event_sessions SET check_in_enabled=?,attendance_enabled=CASE WHEN ?=1 THEN 1 ELSE attendance_enabled END WHERE event_id=? AND id IN (SELECT session_id FROM festival_tracks WHERE edition=? AND released=1)`,
            [Number(on), Number(on), event.id, edition],
          );
          note = "Workshop scanners";
        } else if (key === "entry" || key === "waitlist") {
          const entry = key === "entry";
          if (on && event.status !== "published")
            reject("Publish the event first.");
          if (
            !entry &&
            !on &&
            (
              await query(
                `SELECT 1 FROM event_waitlist WHERE event_id=? AND status IN ('waiting','offered') LIMIT 1`,
                [event.id],
              )
            ).rows.length
          )
            reject("Resolve active waitlist entries first.");
          const was = !!(entry
            ? event.check_in_enabled
            : event.waitlist_enabled);
          if (was === on) reject("Setting changed. Refresh the desk.");
          prior = { key, on: was };
          await query(
            `UPDATE events SET ${entry ? "check_in_enabled" : "waitlist_enabled"}=? WHERE id=?`,
            [Number(on), event.id],
          );
          note = entry ? "Entry QR & scanning" : "Waitlist";
        } else if (Object.hasOwn(displayLabels, key)) {
          const name = key as DisplayKey;
          if (name === "timetable" && on) {
            if (event.time_tbc) reject("Confirm event times before releasing the timetable.");
            const list = await tracks(edition);
            if (
              list.length !== launch.workshops ||
              list.some(
                (t) =>
                  !t.released ||
                  !t.venue?.trim() ||
                  !(Date.parse(t.ends_at) > Date.parse(t.starts_at)),
              )
            )
              reject("Set all six rooms and times before publishing.");
          }
          prior = { key, on: (await displaySettings())[name] };
          await setDisplay(name, on, actor, iso);
          note = displayLabels[name];
        } else reject("Unknown control.");
        detail = { key, on };
        note += on ? " on" : " off";
        break;
      }
      case "pause":
      case "resume": {
        const column =
          value("desk") === "checkout" ? "checkout_pause" : "reservation_pause";
        if (!["checkout", "reservation"].includes(value("desk")))
          reject("Unknown service.");
        const reason = intent === "pause" ? "Paused by organiser" : "";
        await query(`UPDATE festival_editions SET ${column}=? WHERE id=?`, [
          reason,
          edition,
        ]);
        note = `${value("desk") === "checkout" ? "Checkout" : "Reservations"} ${reason ? "paused" : "resumed"}`;
        break;
      }
      case "sales": {
        const enable = value("enable") === "yes";
        // A closed event gate must not prevent its own re-opening. Validate all
        // other prerequisites in this transaction before committing either flag.
        if (!["yes", "no"].includes(value("enable")))
          reject("Choose on or off.");
        await query(
          "UPDATE events SET registration_open=? WHERE id=? AND registration_mode='internal' AND status='published' AND is_deleted=0",
          [Number(enable), before.event_id],
        );
        const { missing } = await readiness(before, now);
        if (enable && missing.length) reject(missing.join(" · "));
        await query("UPDATE festival_editions SET sales_enabled=? WHERE id=?", [
          Number(enable),
          edition,
        ]);
        note = enable
          ? "Registration enabled within event window"
          : "Registration off";
        break;
      }
      case "policy": {
        const policy = value("selection");
        if (policy !== "required") reject("Choose a workshop policy.");
        if (value("cutoff")) reject("Workshop choice is final.");
        await query(
          "UPDATE festival_editions SET selection=?,switch_until=NULL WHERE id=?",
          [policy, edition],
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
        if (cap !== workshopSeats || cap < (current?.used ?? 0))
          reject("Each workshop must have exactly 50 seats.");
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
    return { message: intent === "referrals" ? note : "Changes saved and recorded." };
  });
}
