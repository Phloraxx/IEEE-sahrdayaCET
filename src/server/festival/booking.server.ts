import { infiniaPilot } from "@/server/payments/paygate";
import { festivalPhone } from "@/lib/festival-claim";
import { displaySettings } from "./display.server";
import { memberFeeINR } from "./lineup.server";
import { query } from "@/lib/db.server";
import { participantTrack, readiness, type Edition } from "./edition.server";
import { parseFormFields } from "@/server/public/event-mapper";
import { createHash } from "node:crypto";

export async function offer(e: Edition, now: number) {
  const { open, event, released, available, full, capacity, occupied } =
    await readiness(e, now);
  const schedule = open && (await displaySettings()).timetable;
  const terms = released
    .filter((x) => ["Eligibility", "Pass terms"].includes(x.section))
    .map((x) => x.copy);
  const pilot = infiniaPilot(event?.id);
  if (!pilot && event?.refund_policy) terms.push(event.refund_policy);
  if (pilot) terms.push("Staging only. This is a real UPI transfer, not a production event pass. Confirm refund arrangements with the organisers before paying.");
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        terms,
        memberFeeINR,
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
    pilot,
    full,
    capacity,
    occupied,
    memberPrice: open ? memberFeeINR : null,
    terms: open ? terms : [],
    revision,
    deferred: e.selection === "deferred",
    choices:
      open && e.selection === "required"
        ? available.map((t) => participantTrack(t, schedule))
        : [],
  };
}
export async function publicOffer(e: Edition, now: number) {
  const { open, pilot, full, memberPrice, terms, revision, deferred, choices } = await offer(e, now);
  return { open, pilot, full, memberPrice, terms, revision, deferred, choices };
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
    await query<{ email: string; email_verified: number }>("SELECT email,email_verified FROM users WHERE id=?", [user])
  ).rows[0];
  if (details.pilot && !owner?.email_verified) return "Sign in with a verified email for a real UPI booking.";
  if (typeof responses.college !== "string" || !responses.college.trim())
    return "College or institution is required.";
  if (
    !owner ||
    responses.email !== owner.email ||
    typeof responses.name !== "string" ||
    !responses.name.trim() ||
    !festivalPhone(responses.phone)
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
      (t) => t.session_id === responses.workshop && t.availability !== "Full",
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
  responses: Record<string, unknown>,
  now: string,
) {
  await query(
    "DELETE FROM festival_interest WHERE edition=? AND user_id=(SELECT user_id FROM registrations WHERE id=?)",
    [e.id, id],
  );
  if (e.selection === "required")
    await query(
      "INSERT INTO festival_assignments(registration_id,session_id,assigned_at) VALUES(?,?,?)",
      [id, responses.workshop, now],
    );
}
