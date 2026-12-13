import { buildFileUrl } from "@/lib/records";
import { htmlToPlainText } from "@/lib/rich-text";
import { canRegisterForEvent, getRegistrationMode, type EventRegistrationMode } from "@/lib/event-lifecycle";
import type { EventAttendanceMode } from "@/lib/event-presentation";
import { isPublicDisplayEvent } from "@/lib/public-event-filter";
import { publicDataUnavailable } from "./errors.server";
import { mapBasePublicEvent, parseJsonStringArray as parseJsonArray } from "./event-mapper";
import {
  getPublicEventBySlug,
  listPublicEvents,
  type EventRow,
  type ListingRow,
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
  refundPolicy?: string;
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

export function visibleEvent(row: ListingRow) {
  return isPublicDisplayEvent({ ...row, timeTbc: row.time_tbc });
}

function summary(row: ListingRow) {
  return {
    id: row.id, slug: row.slug, title: row.title, date: row.date, endDate: row.end_date ?? "",
    timeTbc: row.time_tbc === 1, venue: row.venue ?? "", price: row.price ?? 0,
    status: row.status ?? "published",
    society: row.society_row_id && row.society_name
      ? { id: row.society_row_id, name: row.society_name, slug: row.society_slug ?? "" }
      : undefined,
  };
}

export async function fetchEvents() {
  try {
    const rows = await listPublicEvents();
    return rows.filter(visibleEvent).map((row) => ({
      ...summary(row), createdAt: row.created_at, updatedAt: row.updated_at,
    }));
  } catch (error) {
    publicDataUnavailable("fetchEvents", error);
  }
}

/**
 * The `/events` listing projection: exactly the fields the listing UI reads
 * (card/poster/cover/calendar components, availability and registration-mode
 * helpers, and client-side search over title/description/venue/society).
 *
 * The detail shape (`SerializableEvent`) also carries fields no listing
 * surface renders — requirements/audience arrays, attendee note, location
 * address, IEEE-member pricing inputs, timestamps, society logo URL — and
 * the raw-HTML description, which the listing only ever renders as text
 * (line-clamped) or searches. Serializing all of that per event made the
 * listing document carry the full catalogue twice (markup + loader stream).
 * `description` is therefore plain text here; search behaviour is unchanged
 * for real text and stops matching against markup tags/attributes.
 * `registrationOpen` keeps `mapEventRow`'s computed meaning (the
 * `canRegisterForEvent` verdict), which the availability helper consumes.
 */
export interface SerializableEventListItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  date: string;
  endDate: string;
  timeTbc: boolean;
  venue: string;
  price: number;
  bannerUrl: string;
  status: string;
  registrationOpen: boolean;
  registrationMode: EventRegistrationMode;
  registrationStart: string;
  registrationDeadline: string;
  maxCapacity: number;
  registeredCount: number;
  waitlistReservedCount: number;
  externalFormUrl?: string;
  society?: { id: string; name: string; slug: string };
}

export function toListItem(row: ListingRow): SerializableEventListItem {
  const event = {
    ...summary(row),
    registrationOpen: row.registration_open === 1,
    registrationMode: row.registration_mode,
    externalFormUrl: row.external_form_url || undefined,
    registrationStart: row.registration_start ?? "",
    registrationDeadline: row.registration_deadline ?? "",
  };
  return {
    ...event,
    description: htmlToPlainText(row.description ?? ""),
    bannerUrl: row.banner ? buildFileUrl("events", row.id, row.banner) : "",
    registrationMode: getRegistrationMode(event),
    registrationOpen: canRegisterForEvent(event),
    maxCapacity: row.max_capacity ?? 0,
    registeredCount: row.registered_count ?? 0,
    waitlistReservedCount: row.waitlist_reserved_count ?? 0,
  };
}

export async function fetchEventsForListing(): Promise<SerializableEventListItem[]> {
  try {
    const rows = await listPublicEvents();
    return rows.filter(visibleEvent).map(toListItem);
  } catch (error) {
    publicDataUnavailable("fetchEventsForListing", error);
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
