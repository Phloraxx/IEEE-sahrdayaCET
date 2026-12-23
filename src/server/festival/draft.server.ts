import { query, withTransaction } from "@/lib/db.server";
import { edition } from "@/lib/festival";
import { getEdition } from "./edition.server";
import { fail } from "@/server/http/errors";

export type Draft = {
  college: string;
  branch: string;
  semester: string;
  workshop: string;
};
export async function readDraft(user: string, now = Date.now()) {
  const row = (
    await query<{ answers: string; version: string; expires_at: string }>(
      "SELECT answers,version,expires_at FROM festival_drafts WHERE edition=? AND user_id=? AND expires_at>?",
      [edition, user, new Date(now).toISOString()],
    )
  ).rows[0];
  return row
    ? {
        answers: JSON.parse(row.answers) as Draft,
        version: row.version,
        expires: row.expires_at,
      }
    : null;
}
export async function saveDraft(
  user: string,
  form: FormData,
  now = Date.now(),
) {
  return withTransaction(async () => {
    const e = await getEdition();
    if (
      !e?.event_id ||
      form.get("eventId") !== e.event_id ||
      form.get("owner") !== user
    )
      fail(403, "ACCOUNT_CHANGED", "Reload this page to continue.");
    const value = (k: string) => String(form.get(k) ?? "").trim();
    const before = await readDraft(user, now);
    if (value("version") !== (before?.version ?? ""))
      fail(409, "STALE", "Draft changed or expired. Reload to resume.");
    await query(
      "DELETE FROM festival_drafts WHERE expires_at<=? OR (edition=? AND user_id=?)",
      [new Date(now).toISOString(), edition, user],
    );
    if (value("intent") === "discard") return { version: "", expires: "" };
    if (
      (
        await query(
          `SELECT 1 FROM registrations WHERE event_id=? AND user_id=? AND registration_status IN ('pending','confirmed')`,
          [e.event_id, user],
        )
      ).rows.length
    )
      fail(409, "BOOKED", "Booking already exists.");
    const answers: Draft = {
      college: value("college"),
      branch: value("branch"),
      semester: value("semester"),
      workshop: value("workshop"),
    };
    if (Object.values(answers).some((v) => v.length > 180))
      fail(400, "INVALID", "Draft field too long.");
    const version = crypto.randomUUID(),
      expires = new Date(now + 7 * 86400000).toISOString();
    await query(
      "INSERT INTO festival_drafts(edition,user_id,answers,version,expires_at) VALUES(?,?,?,?,?)",
      [edition, user, JSON.stringify(answers), version, expires],
    );
    return { version, expires };
  });
}
