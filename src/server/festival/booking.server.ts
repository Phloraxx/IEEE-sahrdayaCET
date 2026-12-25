import { launch } from "@/lib/festival";
import { query, withTransaction } from "@/lib/db.server";
import {
  getEdition,
  readiness,
  tracks,
  readyTrack,
  type Edition,
} from "./edition.server";
import { parseFormFields } from "@/server/public/event-mapper";
import { fail } from "@/server/http/errors";
import { createHash } from "node:crypto";

export async function offer(e: Edition, now: number) {
  const { open, event, released, available, full, capacity, occupied } =
    await readiness(e, now);
  const terms = released
    .filter((x) => ["Eligibility", "Pass terms"].includes(x.section))
    .map((x) => x.copy);
  if (event?.refund_policy) terms.push(event.refund_policy);
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        terms,
        e.selection,
        event?.base_fee_paise,
        event?.date,
        event?.venue,
        event?.end_date,
        event?.eligible_programmes,
        event?.eligible_semesters,
        event?.form_template,
        e.selection === "required"
          ? available.map(
              ({
                session_id,
                title,
                venue,
                starts_at,
                ends_at,
                instructor,
                prerequisites,
              }) => ({
                session_id,
                title,
                venue,
                starts_at,
                ends_at,
                instructor,
                prerequisites,
              }),
            )
          : [],
        event?.registration_deadline,
      ]),
    )
    .digest("hex");
  return {
    open,
    full,
    capacity,
    occupied,
    terms: open ? terms : [],
    revision,
    deferred: e.selection === "deferred",
    choices: open && e.selection === "required" ? available : [],
  };
}
export async function verifyBooking(
  details: Awaited<ReturnType<typeof offer>>,
  template: string | null,
  user: string,
  responses: Record<string, unknown>,
) {
  if (!details.open)
    return "Reservations are closed. Existing tickets remain available.";
  if (responses.termsRevision !== details.revision)
    return "Review the current terms and accept them before continuing.";
  const owner = (
    await query<{ email: string }>("SELECT email FROM users WHERE id=?", [user])
  ).rows[0];
  if (typeof responses.college !== "string" || !responses.college.trim())
    return "College or institution is required.";
  if (
    !owner ||
    responses.email !== owner.email ||
    typeof responses.name !== "string" ||
    !responses.name.trim() ||
    typeof responses.phone !== "string" ||
    !/^\d{10,15}$/.test(responses.phone.replace(/\D/g, ""))
  )
    return "Check your account email, name and phone.";
  for (const field of parseFormFields(template)) {
    const answer = responses[field.id];
    if (!field.required && (answer === undefined || answer === "")) continue;
    if (
      typeof answer !== "string" ||
      !answer.trim() ||
      (field.type === "checkbox" &&
        !(field.required ? ["true"] : ["true", "false"]).includes(answer)) ||
      (field.type === "boolean" && !["yes", "no"].includes(answer)) ||
      (["select", "radio"].includes(field.type) &&
        !field.options?.includes(answer)) ||
      (field.type === "number" && !Number.isFinite(Number(answer)))
    )
      return `Check ${field.label}.`;
  }
  if (
    !details.deferred &&
    !details.choices.some(
      (t) => t.session_id === responses.workshop && t.used < t.capacity,
    )
  )
    return "Choose an available workshop. No seat has been booked.";
  if (details.deferred && responses.workshop)
    return "Workshop selection has been deferred.";
  return null;
}
export async function recordBooking(
  e: Edition,
  id: string,
  user: string,
  responses: Record<string, unknown>,
  now: string,
) {
  if (e.selection === "required")
    await query(
      "INSERT INTO festival_assignments(registration_id,session_id,assigned_at) VALUES(?,?,?)",
      [id, responses.workshop, now],
    );
  await query("DELETE FROM festival_drafts WHERE user_id=? AND edition=?", [
    user,
    e.id,
  ]);
}
export async function switchTrack(
  user: string,
  session: string,
  now = Date.now(),
) {
  return withTransaction(async () => {
    const e = await getEdition();
    if (
      !e ||
      !e.event_id ||
      e.reservation_pause ||
      !(Date.parse(e.switch_until || "") > now)
    )
      fail(409, "CLOSED", "Workshop changes are closed.");
    const r = (
      await query<{ id: string; session_id: string | null }>(
        `SELECT r.id,a.session_id FROM registrations r JOIN events ev ON ev.id=r.event_id LEFT JOIN festival_assignments a ON a.registration_id=r.id WHERE r.event_id=? AND r.user_id=? AND r.registration_status='confirmed' AND r.payment_status IN ('paid','not_required') AND r.checked_in=0 AND ev.status='published' AND ev.is_deleted=0 AND NOT EXISTS(SELECT 1 FROM attendance_records WHERE registration_id=r.id)`,
        [e.event_id, user],
      )
    ).rows[0];
    if (!r)
      fail(409, "INELIGIBLE", "Contact the organisers for a workshop change.");
    if (r.session_id === session) return;
    const all = await tracks(e.id),
      target = all.find((t) => t.session_id === session),
      old = all.find((t) => t.session_id === r.session_id);
    if (
      !target ||
      !readyTrack(target) ||
      target.capacity !== launch.seats ||
      target.used >= target.capacity ||
      !(Date.parse(target.starts_at) > now) ||
      (old && !(Date.parse(old.starts_at) > now))
    )
      fail(
        409,
        "UNAVAILABLE",
        "Workshop unavailable. Your original booking has not changed.",
      );
    await query(
      `INSERT INTO festival_assignments(registration_id,session_id,assigned_at) VALUES(?,?,?) ON CONFLICT(registration_id) DO UPDATE SET session_id=excluded.session_id,assigned_at=excluded.assigned_at`,
      [r.id, session, new Date(now).toISOString()],
    );
    await query(
      `INSERT INTO admin_audit_log(id,event_id,registration_id,actor_id,action,before,after,outcome) VALUES(?,?,?,?,'festival.switch',?,?,'success')`,
      [
        crypto.randomUUID(),
        e.event_id,
        r.id,
        user,
        JSON.stringify({ session: r.session_id }),
        JSON.stringify({ session }),
      ],
    );
  });
}
