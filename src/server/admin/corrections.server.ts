import { knownReferral } from "@/server/festival/referrals.server";
import { query, withTransaction } from "@/lib/db.server";
import { evaluateAudienceEligibility } from "@/lib/event-audience";
import { parseJsonStringArray } from "@/lib/json";
import { claimError, festivalPhone } from "@/lib/festival-claim";
import { audit } from "@/server/audit";
import type { Actor } from "@/server/authz/capabilities";
import { fail } from "@/server/http/errors";
import {
  getEdition,
  tracks,
  readyTrack,
} from "@/server/festival/edition.server";
import { isValidEmail } from "@/server/mail/policy";
import { getRegistration } from "./service-registrations";

function field(form: FormData, key: string, max = 150) {
  const raw = form.get(key);
  if (typeof raw !== "string" || raw.length > max || /[\r\n\0]/.test(raw))
    fail(400, "INVALID_FIELD", `Check ${key}.`);
  return raw.trim();
}
function contact(form: FormData) {
  const name = field(form, "name");
  const email = field(form, "email", 254).toLowerCase();
  if (!name || !isValidEmail(email))
    fail(400, "INVALID_CONTACT", "Enter a name and a valid email.");
  return { name, email };
}
function admin(actor: Actor) {
  if (actor.role !== "admin")
    fail(403, "FORBIDDEN", "Administrator access required.");
}
function current(form: FormData, version: string) {
  if (field(form, "version") !== version)
    fail(409, "STALE", "This record changed. Reopen it before saving.");
}
export async function editMember(actor: Actor, form: FormData) {
  admin(actor);
  const id = field(form, "userId");
  const { name, email } = contact(form);
  return withTransaction(async () => {
    const row = (
      await query<{
        email: string;
        google_sub: string | null;
        role: string;
        updated_at: string;
        email_verified: number;
      }>(
        `SELECT email,google_sub,role,updated_at,email_verified FROM users WHERE id=?`,
        [id],
      )
    ).rows[0];
    if (!row) fail(404, "NOT_FOUND", "Member not found.");
    current(form, row.updated_at);
    const changed = row.email.toLowerCase() !== email;
    // An unlinked account with appointments is still a sign-in identity. Never transfer its privileges via profile edits.
    if (changed) {
      if (
        row.google_sub !== null ||
        row.email_verified ||
        row.role !== "user" ||
        (
          await query(
            "SELECT 1 FROM organization_assignments WHERE user_id=? LIMIT 1",
            [id],
          )
        ).rows.length
      )
        fail(
          409,
          "LINKED",
          "Change the contact email on the registration, not the sign-in address.",
        );
      if (
        (await query("SELECT 1 FROM users WHERE lower(email)=?", [email])).rows
          .length
      )
        fail(409, "DUPLICATE", "That email belongs to another member.");
    }
    await query(
      `UPDATE users SET display_name=?,email=?,updated_at=? WHERE id=?`,
      [name, changed ? email : row.email, new Date().toISOString(), id],
    );
    await audit({
      actorId: actor.id,
      action: "user.edit",
      entityType: "user",
      entityId: id,
      after: { fields: changed ? ["display_name", "email"] : ["display_name"] },
    });
  });
}
export async function editAttendee(actor: Actor, id: string, form: FormData) {
  admin(actor);
  const { name, email } = contact(form),
    phone = field(form, "phone", 32),
    college = field(form, "college", 240),
    semester = field(form, "semester"),
    programmeCode = field(form, "programmeCode"),
    branch = field(form, "branch");
  if (phone && !/^\+?[0-9 ()-]+$/.test(phone))
    fail(400, "INVALID_PHONE", "Check the phone number.");
  return withTransaction(async () => {
    const { registration: r } = await getRegistration(actor, id);
    current(form, r.updatedAt!);
    const edition = await getEdition(r.eventId);
    const event = (
      await query<{
        eligible_semesters: string;
        eligible_programmes: string;
        attendance_qualification_locked: number;
      }>(
        `SELECT eligible_semesters,eligible_programmes,attendance_qualification_locked FROM events WHERE id=?`,
        [r.eventId],
      )
    ).rows[0]!;
    const academic = evaluateAudienceEligibility(
      {
        eligibleSemesters: parseJsonStringArray(event.eligible_semesters),
        eligibleProgrammes: parseJsonStringArray(event.eligible_programmes),
      },
      { semester, programmeCode, branch },
    );
    if (
      !academic.eligible ||
      academic.semester !== semester ||
      academic.programmeCode !== programmeCode
    )
      fail(
        400,
        "ACADEMICS",
        academic.message || "Check the semester and programme.",
      );
    if (edition ? !festivalPhone(phone) : phone && !/^\d{10,15}$/.test(phone.replace(/\D/g, "")))
      fail(400, "PHONE", "Enter a phone number with 10–15 digits.");
    if (edition && !college) fail(400, "COLLEGE", "Enter the college.");
    const oldEmail = r.userEmail.toLowerCase();
    if (
      email !== oldEmail &&
      (
        await query(
          `SELECT 1 FROM registrations WHERE event_id=? AND id<>? AND lower(trim(user_email))=? AND registration_status!='cancelled'`,
          [r.eventId, id, email],
        )
      ).rows.length
    )
      fail(409, "DUPLICATE", "This email already has a registration.");
    if (
      (
        await query(
          `SELECT 1 FROM notification_outbox WHERE registration_id=? AND kind IN ('ticket','receipt') AND status='sending'`,
          [id],
        )
      ).rows.length
    )
      fail(409, "SENDING", "Email is being sent. Try again shortly.");
    const answers: Record<string, unknown> = {
      ...r.formResponses,
      name,
      email,
      phone,
      college,
      semester,
      programmeCode,
      branch,
    };
    const now = new Date().toISOString();
    let memberId = r.ieeeMemberId;
    if (edition) {
      const referral = field(form, "referralCode", 32);
      if (r.ieeeMember) memberId = field(form, "ieeeMembershipId", 9);
      const problem = claimError(memberId, referral);
      if (problem || (r.ieeeMember && !memberId))
        fail(
          400,
          "MEMBERSHIP",
          problem || "A member pass needs a membership ID.",
        );
      if (
        memberId &&
        (
          await query(
            `SELECT 1 FROM registrations WHERE event_id=? AND id<>? AND ieee_member_id=? AND registration_status!='cancelled'`,
            [r.eventId, id, memberId],
          )
        ).rows.length
      )
        fail(409, "DUPLICATE", "This membership ID already has a pass.");
      if (referral !== r.formResponses?.referralCode && !(await knownReferral(r.eventId, referral)))
        fail(400, "REFERRAL", "Referral code not found. Check the code or leave it blank.");
      answers.referralCode = referral;
      if (memberId) answers.ieeeMembershipId = memberId;
      const assignment = (
        await query<{ session_id: string }>(
          "SELECT session_id FROM festival_assignments WHERE registration_id=?",
          [id],
        )
      ).rows[0];
      if (assignment) {
        const target = field(form, "workshop");
        if (target !== assignment.session_id) {
          const track = (await tracks(edition.id)).find(
            (t) => t.session_id === target,
          );
          if (
            !track ||
            !readyTrack(track) ||
            track.used >= track.capacity ||
            Date.parse(track.starts_at) <= Date.now() ||
            r.checkedIn ||
            r.registrationStatus === "cancelled" ||
            event.attendance_qualification_locked ||
            (
              await query(
                "SELECT 1 FROM attendance_records WHERE registration_id=? LIMIT 1",
                [id],
              )
            ).rows.length
          )
            fail(
              409,
              "WORKSHOP",
              "Choose an available workshop before check-in.",
            );
          await query(
            "UPDATE festival_assignments SET session_id=?,assigned_at=? WHERE registration_id=?",
            [target, now, id],
          );
          await audit({
            actorId: actor.id,
            eventId: r.eventId,
            registrationId: id,
            action: "festival.reassign",
            before: assignment.session_id,
            after: target,
          });
        }
        answers.workshop = target;
      }
    }
    await query(
      `UPDATE registrations SET user_name=?,user_email=?,user_phone=?,programme_code=?,semester=?,form_responses=?,ieee_member_id=?,updated_at=? WHERE id=?`,
      [
        name,
        email,
        phone,
        programmeCode || null,
        semester || null,
        JSON.stringify(answers),
        memberId || null,
        now,
        id,
      ],
    );
    if (email !== oldEmail)
      await query(
        `UPDATE notification_outbox SET recipient=?,updated_at=? WHERE registration_id=? AND status IN ('pending','failed') AND kind IN ('ticket','receipt')`,
        [email, now, id],
      );
    await audit({
      actorId: actor.id,
      eventId: r.eventId,
      registrationId: id,
      action: "registration.edit",
      after: {
        fields: Object.keys(answers).filter(
          (k) => answers[k] !== r.formResponses?.[k],
        ),
      },
    });
  });
}
