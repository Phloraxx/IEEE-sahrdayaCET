import { z } from "zod";
import { instant, localDay, launch } from "@/lib/festival";
import { query } from "@/lib/db.server";
import { createSession } from "@/server/attendance/service";
import {
  lineup,
  memberFeeINR,
  passFeeINR,
} from "@/server/festival/lineup.server";
import { fail } from "@/server/http/errors";
import { updateCatalogRecord } from "./catalog";
import { prepare } from "./prepare-infinia.server";
import type { Edition } from "@/server/festival/edition.server";

const field = (max: number) => z.string().trim().min(1).max(max);
const workshops = z
  .array(
    z
      .object({
        title: field(180),
        instructor: field(400),
        prerequisites: field(500),
        venue: z.string().trim().max(250).optional(),
      })
      .strict(),
  )
  .length(launch.workshops);

function invalid(message: string): never {
  return fail(400, "FESTIVAL_SETUP", message);
}

// Invoked only by the branch-admin action inside editFestival's transaction.
// No upload, new user, or external database is needed to prepare the lineup.
export async function setupFestival(
  e: Edition,
  actorId: string,
  form: FormData,
  now: string,
) {
  if (!e.event_id || e.sales_enabled)
    invalid("Link the event and close registration first.");
  const id = e.event_id;
  const actor = (
    await query<{ id: string; role: string }>(
      "SELECT id,role FROM users WHERE id=?",
      [actorId],
    )
  ).rows[0];
  if (actor?.role !== "admin") fail(403, "FORBIDDEN", "Branch admin required.");
  const event = (
    await query<{
      registration_open: number;
      base_fee_paise: number;
      is_deleted: number;
      registration_mode: string;
    }>(
      "SELECT registration_open,base_fee_paise,is_deleted,registration_mode FROM events WHERE id=?",
      [id],
    )
  ).rows[0];
  if (
    !event ||
    event.is_deleted ||
    event.registration_open ||
    event.registration_mode !== "internal" ||
    event.base_fee_paise !== passFeeINR * 100
  )
    invalid(
      "Select the linked, closed internal event with the agreed pass price.",
    );
  if (
    (await query("SELECT 1 FROM event_sessions WHERE event_id=? LIMIT 1", [id]))
      .rows.length
  )
    invalid(
      "Sessions already exist. Review them instead of importing another set.",
    );
  const value = (key: string) => String(form.get(key) ?? "").trim();
  const raw = value("workshops");
  if (raw.length > 20000 || value("confirmed") !== "yes")
    invalid("Review and confirm the workshop setup first.");
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    invalid("Paste the private six-workshop JSON array.");
  }
  const parsed = workshops.safeParse(data);
  if (
    !parsed.success ||
    new Set(parsed.data.map((w) => w.title.toLowerCase())).size !==
      launch.workshops
  )
    invalid(
      "Supply six distinct titles, with instructor and prerequisites for each.",
    );
  const start = instant(value("start")),
    deadline = instant(value("deadline"));
  const from = instant(value("eventStart")),
    to = instant(value("eventEnd"));
  const slot = instant(`${launch.end}T${value("workshopStart")}`);
  if (
    !start ||
    !deadline ||
    !from ||
    !to ||
    !slot ||
    localDay(from) !== launch.start ||
    localDay(to) !== launch.end ||
    start >= deadline ||
    deadline > from ||
    deadline <= now
  )
    invalid(
      "Check the IST dates. Close registration after opening and no later than the event start.",
    );
  const end = new Date(Date.parse(slot) + 3 * 3600000).toISOString();
  if (slot < from || end > to || localDay(end) !== launch.end)
    invalid("The three-hour lab must fit inside day two.");
  await updateCatalogRecord(actor, "events", id, {
    date: from,
    endDate: to,
    timeTbc: false,
    registrationStart: start,
    registrationDeadline: deadline,
    ieeeMemberDiscountPercent: (100 * (passFeeINR - memberFeeINR)) / passFeeINR,
  });
  for (const [i, w] of parsed.data.entries()) {
    await createSession(actor, id, {
      title: w.title,
      venue: w.venue ?? "",
      startsAt: slot,
      endsAt: end,
      sortOrder: i,
      attendanceEnabled: false,
      checkInEnabled: false,
      attendanceWeight: 0,
    });
  }
  const result = await prepare(e, actorId, now, {
    ...lineup,
    workshops: parsed.data,
  });
  return {
    ...result,
    detail: { ...result.detail, start, deadline, from, to, slot, end },
  };
}
