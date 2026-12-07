import { canUseInternalRegistration, isPublicEvent } from "@/lib/event-lifecycle";
import { getEventById } from "./repo.server";
import { mapBasePublicEvent, parseFormFields } from "./event-mapper";

export async function fetchEventForRegistration(eventId: string) {
  const row = await getEventById(eventId);
  if (!row) throw new Response("Event not found", { status: 404 });

  const lifecycle = {
    status: row.status ?? "",
    date: row.date ?? "",
    endDate: row.end_date ?? "",
    timeTbc: row.time_tbc === 1,
    registrationOpen: row.registration_open === 1,
    registrationMode: row.registration_mode ?? "",
    externalFormUrl: row.external_form_url ?? "",
    registrationStart: row.registration_start ?? "",
    registrationDeadline: row.registration_deadline ?? "",
    isDeleted: row.is_deleted === 1,
  };

  if (!isPublicEvent(lifecycle)) throw new Response("Event not found", { status: 404 });

  const base = mapBasePublicEvent(row);
  const event = {
    ...base,
    // Completed/past events stay publicly viewable, but this route renders the
    // existing Registration Closed state instead of an active form.
    registrationOpen: canUseInternalRegistration(lifecycle),
    attendeeNote: base.attendeeNote.trim(),
    formFields: parseFormFields(row.form_template),
  };
  return { event };
}
