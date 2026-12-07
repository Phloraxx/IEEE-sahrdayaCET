import { buildFileUrl } from "@/lib/records";
import { canRegisterForEvent, getRegistrationMode, type EventRegistrationMode } from "@/lib/event-lifecycle";
import type { EventAttendanceMode } from "@/lib/event-presentation";
import { isPublicDisplayEvent } from "@/lib/public-event-filter";
import { publicDataUnavailable } from "./errors.server";
import { mapBasePublicEvent, parseJsonStringArray as parseJsonArray } from "./event-mapper";
import {
  getPublicEventBySlug,
  listPublicEvents,
  type EventRow,
} from "./repo.server";

export interface SerializableEvent {
  id: string;
  createdAt: string;
  updatedAt: string;
  title: string;
  slug: string;
  description: string;
  date: string;
  endDate: string;
  timeTbc: boolean;
  venue: string;
  timezone: string;
  attendanceMode: EventAttendanceMode;
  locationAddress: string;
  price: number;
  isPaid: boolean;
  bannerUrl: string;
  status: string;
  registrationOpen: boolean;
  registrationMode: EventRegistrationMode;
  registrationStart: string;
  registrationDeadline: string;
  maxCapacity: number;
  registeredCount: number;
  waitlistEnabled: boolean;
  waitlistReservedCount: number;
  externalFormUrl?: string;
  externalLink?: string;
  collectIeeeMember?: boolean;
  ieeeMemberDiscountPercent?: number;
  eligibleSemesters?: string[];
  requirements?: string[];
  attendeeNote?: string;
  eligibleProgrammes?: string[];
  society?: { id: string; name: string; slug: string; logoUrl: string };
}

function mapEventRow(row: EventRow): SerializableEvent {
  const status = row.status ?? "published";
  const base = mapBasePublicEvent(row);
  const externalFormUrl = row.external_form_url || undefined;
  const registrationMode = getRegistrationMode({
    registrationMode: row.registration_mode ?? "",
    registrationOpen: base.registrationOpen,
    externalFormUrl,
  });

  const society =
    row.society_row_id && row.society_name
      ? {
          id: row.society_row_id,
          name: row.society_name,
          slug: row.society_slug ?? "",
          logoUrl: row.society_logo
            ? buildFileUrl("societies", row.society_row_id, row.society_logo)
            : "",
        }
      : undefined;

  return {
    ...base,
    createdAt: row.created_at ?? "",
    updatedAt: row.updated_at ?? "",
    status,
    registrationOpen: canRegisterForEvent({
      status,
      date: base.date,
      endDate: base.endDate,
      timeTbc: base.timeTbc,
      registrationOpen: base.registrationOpen,
      registrationMode,
      externalFormUrl,
      registrationStart: row.registration_start ?? "",
      registrationDeadline: row.registration_deadline ?? "",
    }),
    registrationMode,
    registrationStart: row.registration_start ?? "",
    registrationDeadline: row.registration_deadline ?? "",
    externalFormUrl,
    externalLink: row.external_link || undefined,
    attendeeNote: base.attendeeNote.trim(),
    society,
  };
}

export async function fetchEvents(): Promise<SerializableEvent[]> {
  try {
    const rows = await listPublicEvents();
    return rows.map(mapEventRow).filter(isPublicDisplayEvent);
  } catch (error) {
    publicDataUnavailable("fetchEvents", error);
  }
}

export async function fetchEventBySlug(
  slug: string,
): Promise<SerializableEvent | null> {
  try {
    const row = await getPublicEventBySlug(slug);
    if (!row) return null;
    const mapped = mapEventRow(row);
    return isPublicDisplayEvent(mapped) ? mapped : null;
  } catch (error) {
    publicDataUnavailable("fetchEventBySlug", error);
  }
}

export { mapEventRow, parseJsonArray };
