/**
 * Event reads for the administrative workspaces.
 *
 * The event list used to be a `/api/records/events` call with a filter grammar
 * built in the browser from the caller's own assignment list — the browser was
 * trusted to narrow the scope. The scope is now resolved from the database the
 * same way every other command resolves it, and applied in SQL.
 */
import { query } from "@/lib/db.server";
import type { Actor } from "@/server/authz/capabilities";
import { accessibleEventIds } from "@/server/admin/service";
import { getEdition } from "@/server/festival/edition.server";
import { createCatalogRecord, updateCatalogRecord } from "@/server/admin/catalog";
import { storeImageUpload } from "@/server/uploads/store";
import { savePrivateDetails, syncEventCoupons } from "@/server/registration/attendee-surfaces";
import { fail } from "@/server/http/errors";

export interface EventListRow {
  id: string;
  title: string;
  date: string;
  endDate: string;
  venue: string;
  price: number;
  status: string;
  registrationOpen: boolean;
  maxCapacity: number;
  registeredCount: number;
  checkedInCount: number;
  societyId: string;
  societyName: string;
}

export interface EventListPage {
  events: EventListRow[];
  total: number;
  page: number;
  perPage: number;
  hasMore: boolean;
}

const STATUSES = new Set(["draft", "published", "completed", "cancelled"]);

export async function listEventRows(
  actor: Actor,
  filters: { search?: string; status?: string; page?: number; perPage?: number } = {},
): Promise<EventListPage> {
  const scope = await accessibleEventIds(actor, "events.view");
  if (scope && scope.length === 0) return { events: [], total: 0, page: 1, perPage: filters.perPage ?? 20, hasMore: false };

  const page = Math.max(1, filters.page ?? 1);
  const perPage = Math.min(100, Math.max(1, filters.perPage ?? 20));

  const where: string[] = ["e.is_deleted = 0"];
  const params: unknown[] = [];

  if (filters.search?.trim()) {
    // `instr` rather than LIKE: a search term containing % or _ must stay literal.
    where.push("instr(lower(e.title), ?) > 0");
    params.push(filters.search.trim().toLowerCase());
  }
  if (filters.status && STATUSES.has(filters.status)) {
    where.push("e.status = ?");
    params.push(filters.status);
  }
  if (scope) {
    where.push(`e.id IN (${scope.map(() => "?").join(",")})`);
    params.push(...scope);
  }

  const whereSql = where.join(" AND ");
  const count = await query<{ n: number }>(`SELECT count(*) AS n FROM events e WHERE ${whereSql}`, params);
  const total = Number(count.rows[0]?.n ?? 0);

  const rows = await query<{
    id: string; title: string; date: string; end_date: string | null; venue: string | null;
    price: number | null; status: string; registration_open: number; max_capacity: number | null;
    registered_count: number | null; checked_in_count: number | null;
    society_id: string | null; society_name: string | null;
  }>(
    `SELECT e.id, e.title, e.date, e.end_date, e.venue, e.price, e.status, e.registration_open,
            e.max_capacity, e.registered_count, e.checked_in_count,
            e.society_id, s.name AS society_name
       FROM events e
       LEFT JOIN societies s ON s.id = e.society_id
      WHERE ${whereSql}
      ORDER BY e.date DESC, e.title ASC, e.id
      LIMIT ? OFFSET ?`,
    [...params, perPage, (page - 1) * perPage],
  );

  return {
    events: rows.rows.map((row) => ({
      id: row.id,
      title: row.title,
      date: row.date,
      endDate: row.end_date ?? "",
      venue: row.venue ?? "",
      price: Number(row.price ?? 0),
      status: row.status,
      registrationOpen: row.registration_open === 1,
      maxCapacity: Number(row.max_capacity ?? 0),
      registeredCount: Number(row.registered_count ?? 0),
      checkedInCount: Number(row.checked_in_count ?? 0),
      societyId: row.society_id ?? "",
      societyName: row.society_name ?? "",
    })),
    total,
    page,
    perPage,
    hasMore: page * perPage < total,
  };
}

// ---------------------------------------------------------------------------
// The editor's read
// ---------------------------------------------------------------------------

export interface EditorEvent {
  id: string;
  title: string;
  slug: string;
  description: string;
  date: string;
  endDate: string;
  timeTbc: boolean;
  timezone: string;
  venue: string;
  locationAddress: string;
  attendanceMode: string;
  price: number;
  ieeeMemberDiscountPercent: number;
  maxCapacity: number;
  status: string;
  societyId: string;
  registrationMode: string;
  registrationOpen: boolean;
  registrationStart: string;
  registrationDeadline: string;
  checkInEnabled: boolean;
  collectIeeeMember: boolean;
  eligibleSemesters: string[];
  eligibleProgrammes: string[];
  requirements: string[];
  attendeeNote: string;
  allowSelfCancellation: boolean;
  selfCancellationUntil: string;
  refundRequestUntil: string;
  refundPolicy: string;
  waitlistEnabled: boolean;
  waitlistOfferMinutes: number;
  contactEmail: string;
  contactPhone: string;
  externalLink: string;
  externalFormUrl: string;
  tags: string;
  formTemplate: Array<Record<string, unknown>>;
  banner: string;
}

function jsonArray(value: unknown): string[] {
  if (typeof value !== "string" || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
  } catch {
    return [];
  }
}

/**
 * The stored configuration, shaped for the editor.
 *
 * One read of the row the editor is about to overwrite. It replaced a generic
 * records call plus a private-details call plus a coupon list; the caller now
 * receives everything it must not lose in one object, which is what makes an
 * "edit without touching anything else" round trip safe.
 */
export async function getEventForEditor(eventId: string): Promise<EditorEvent | null> {
  const found = await query<Record<string, unknown>>("SELECT * FROM events WHERE id = ? AND is_deleted = 0", [eventId]);
  const row = found.rows[0];
  if (!row) return null;
  const text = (key: string) => String(row[key] ?? "");
  const flag = (key: string) => Number(row[key] ?? 0) === 1;
  const number = (key: string) => Number(row[key] ?? 0) || 0;

  let formTemplate: Array<Record<string, unknown>> = [];
  try {
    const parsed = row.form_template ? JSON.parse(String(row.form_template)) : [];
    if (Array.isArray(parsed)) formTemplate = parsed as Array<Record<string, unknown>>;
  } catch {
    formTemplate = [];
  }

  return {
    id: String(row.id),
    title: text("title"),
    slug: text("slug"),
    description: text("description"),
    date: text("date"),
    endDate: text("end_date"),
    timeTbc: flag("time_tbc"),
    timezone: text("timezone") || "Asia/Kolkata",
    venue: text("venue"),
    locationAddress: text("location_address"),
    attendanceMode: text("attendance_mode") || (text("venue") ? "onsite" : "online"),
    price: number("price"),
    ieeeMemberDiscountPercent: number("ieee_member_discount_percent"),
    maxCapacity: number("max_capacity"),
    status: text("status") || "draft",
    societyId: text("society_id"),
    registrationMode: text("registration_mode") || "internal",
    registrationOpen: flag("registration_open"),
    registrationStart: text("registration_start"),
    registrationDeadline: text("registration_deadline"),
    checkInEnabled: flag("check_in_enabled"),
    collectIeeeMember: flag("collect_ieee_member"),
    eligibleSemesters: jsonArray(row.eligible_semesters),
    eligibleProgrammes: jsonArray(row.eligible_programmes),
    requirements: jsonArray(row.requirements),
    attendeeNote: text("attendee_note"),
    allowSelfCancellation: flag("allow_self_cancellation"),
    selfCancellationUntil: text("self_cancellation_until"),
    refundRequestUntil: text("refund_request_until"),
    refundPolicy: text("refund_policy"),
    waitlistEnabled: flag("waitlist_enabled"),
    waitlistOfferMinutes: number("waitlist_offer_minutes") || 360,
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    externalLink: text("external_link"),
    externalFormUrl: text("external_form_url"),
    tags: text("tags"),
    formTemplate,
    banner: text("banner"),
  };
}

// ---------------------------------------------------------------------------
// The editor's write
// ---------------------------------------------------------------------------

export interface SaveEventInput {
  eventId?: string;
  /** The editor's payload, already shaped by the form. */
  payload: Record<string, unknown>;
  banner?: File | null;
  removeBanner?: boolean;
  privateDetails?: Record<string, unknown> | null;
}

/**
 * Save everything the event editor owns, in one command.
 *
 * The row, its banner, its coupon set and its private attendee access used to be
 * four browser requests to three endpoints, in an order the page had to know.
 * The order lives here now: the row first (it allocates the id), then the bytes
 * and the child records, all authorised by the same module that owns the rule.
 */
export async function saveEventFromEditor(actor: Actor, input: SaveEventInput): Promise<{ id: string }> {
  // Coupons are a separate child set with their own atomic sync; the catalog
  // deliberately ignores them in the row payload.
  const { coupons, ...row } = input.payload;
  const edition=input.eventId ? await getEdition(input.eventId) : null;
  const festival=edition?.id==="infinia-3" && edition.selection==="required";
  // Never write stale festival controls back from a full-form metadata save.
  if(festival){
    for(const key of ["price","baseFeePaise","ieeeMemberDiscountPercent","checkInEnabled","waitlistEnabled","maxCapacity","registrationMode","registrationOpen","collectIeeeMember"]) delete row[key];
  }
  if (input.removeBanner && !input.banner) row.banner = "";

  const saved = input.eventId
    ? await updateCatalogRecord(actor, "events", input.eventId, row)
    : await createCatalogRecord(actor, "events", row);

  const eventId = String(saved.id ?? input.eventId ?? "");
  if (!eventId) fail(500, "EVENT_NOT_SAVED", "The event could not be saved");

  if (input.banner instanceof File && input.banner.size > 0) {
    await storeImageUpload({ actor, collection: "events", recordId: eventId, field: "banner", file: input.banner });
  }

  if (!festival && Array.isArray(coupons)) {
    await syncEventCoupons(actor, eventId, { coupons });
  }

  if (input.privateDetails && Object.keys(input.privateDetails).length > 0) {
    await savePrivateDetails(actor, eventId, input.privateDetails);
  }

  return { id: eventId };
}
