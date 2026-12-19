import { createHash, randomUUID } from "node:crypto";
import { query, withTransaction } from "@/lib/db.server";
import { audit } from "@/server/audit";
import { currentResolution, isValidEmail } from "@/server/mail/policy";
import { smtpSettings } from "@/server/mail/transport.server";
import { fail } from "@/server/http/errors";
import { requireRecords } from "./records";

const choices = ["members", "confirmed", "present", "expected"];
export async function composeOptions(request: Request) {
  await requireRecords(request);
  const events = (
    await query<{ id: string; title: string; date: string }>(
      `SELECT id,title,date FROM events WHERE is_deleted=0 AND status IN ('published','completed') ORDER BY date DESC`,
    )
  ).rows;
  return { events, mode: currentResolution("preview@example.test").mode };
}

export async function announce(request: Request) {
  const actor = await requireRecords(request);
  const form = await request.formData();
  const field = (key: string) => String(form.get(key) ?? "").trim();
  const audience = field("audience"),
    event = audience === "members" ? null : field("event"),
    subject = field("subject"),
    body = field("body"),
    intent = field("intent");
  if (
    !choices.includes(audience) ||
    !["preview", "queue"].includes(intent) ||
    !subject ||
    subject.length > 140 ||
    /[\r\n]/.test(subject) ||
    !body ||
    body.length > 6000
  )
    fail(400, "INVALID_MESSAGE", "Choose an audience, subject and message.");
  const mode = currentResolution("preview@example.test").mode;
  const simulated = mode === "disabled";
  return withTransaction(async () => {
    if (
      audience !== "members" &&
      (!event ||
        !(
          await query(
            `SELECT id FROM events WHERE id=? AND is_deleted=0 AND status IN ('published','completed')`,
            [event],
          )
        ).rows.length)
    )
      fail(400, "BAD_EVENT", "Select a published or completed event.");
    const target = event
      ? (
          await query<{ title: string }>(
            "SELECT title FROM events WHERE id=?",
            [event],
          )
        ).rows[0]?.title
      : "IEEE Sahrdaya";
    const group = {
      members: "All verified accounts",
      present: "Checked in",
      expected: "Not checked in yet",
      confirmed: "Confirmed attendees",
    }[audience];
    const candidates = (
      await query<{ address: string; registration: string | null }>(
        audience === "members"
          ? `SELECT lower(trim(email)) address,NULL registration FROM users WHERE email_verified=1 AND google_sub IS NOT NULL ORDER BY address`
          : `SELECT lower(trim(user_email)) address,id registration FROM registrations WHERE event_id=? AND registration_status='confirmed' AND (?='confirmed' OR checked_in=?) ORDER BY address,id`,
        event ? [event, audience, audience === "present" ? 1 : 0] : [],
      )
    ).rows;
    const seen = new Set<string>();
    const recipients = candidates.filter(({ address }) => {
      if (
        !address ||
        seen.has(address) ||
        !isValidEmail(address) ||
        (!simulated && !currentResolution(address).allowed)
      )
        return false;
      seen.add(address);
      return true;
    });
    const count = recipients.length;
    if (!count)
      fail(
        400,
        "NO_RECIPIENTS",
        "No eligible addresses for this audience and mail mode.",
      );
    if (!simulated && !smtpSettings())
      fail(
        409,
        "NO_TRANSPORT",
        "Mail transport is not configured. No messages queued.",
      );
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify([
          actor.id,
          audience,
          target,
          event,
          subject,
          body,
          recipients,
          mode,
        ]),
      )
      .digest("hex");
    if (intent === "preview")
      return {
        step: "preview" as const,
        id: randomUUID(),
        fingerprint,
        count,
        excluded: candidates.length - count,
        target,
        group,
        sample: recipients.slice(0, 3).map((x) => x.address),
        subject,
        body,
        simulated,
      };
    const id = field("id");
    if (!/^[0-9a-f-]{36}$/.test(id) || fingerprint !== field("fingerprint"))
      fail(
        409,
        "REVIEW_AGAIN",
        "Message, audience or delivery mode changed. Review again.",
      );
    if (
      (await query("SELECT id FROM announcements WHERE id=?", [id])).rows.length
    )
      fail(409, "ALREADY_QUEUED", "This announcement was already recorded.");
    await query(
      "INSERT INTO announcements(id,author_id,event_id,audience,subject,body,fingerprint) VALUES(?,?,?,?,?,?,?)",
      [id, actor.id, event, audience, subject, body, fingerprint],
    );
    await query(
      `INSERT INTO notification_outbox(id,announcement_id,event_id,registration_id,kind,status,recipient,dedupe_key)
 SELECT lower(hex(randomblob(16))),?,?,json_extract(value,'$.registration'),'announcement',?,json_extract(value,'$.address'),? || ':' || key FROM json_each(?)`,
      [
        id,
        event,
        simulated ? "stubbed" : "pending",
        id,
        JSON.stringify(recipients),
      ],
    );
    await audit({
      actorId: actor.id,
      action: "mail.announcement",
      entityType: "announcement",
      entityId: id,
      eventId: event,
      after: { audience, count, mode },
    });
    return { step: "done" as const, count, simulated, event, id };
  });
}
