import type { RecordModel } from "@/lib/records-client";
import { getRecordsClient } from "@/lib/records-client";
import { uploadFile } from "@/lib/data/upload.client";
import { buildFileUrl, escapeFilterValue } from "@/lib/records";
import { reconcileCoupons } from "@/lib/coupon-service";
import type { Coupon } from "@/types";

export interface AdminEventListItem {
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
  isPaid: boolean;
  societyName: string;
  societyId: string;
}

export interface AdminEventsResponse {
  events: AdminEventListItem[];
  total: number;
  page: number;
  perPage: number;
  hasMore: boolean;
}

export async function listAdminEvents(input: {
  page: number;
  perPage: number;
  search?: string;
  status?: string;
  allowedSocietyIds?: string[];
  allowedEventIds?: string[];
}): Promise<AdminEventsResponse> {
  const client = getRecordsClient();
  const filters = ["isDeleted = false"];
  if (input.search) filters.push(`title ~ ${escapeFilterValue(input.search)}`);
  if (input.status && input.status !== "all") {
    filters.push(`status = ${escapeFilterValue(input.status)}`);
  }
  if (input.allowedSocietyIds || input.allowedEventIds) {
    const scopes = [
      ...(input.allowedSocietyIds ?? []).map((id) => `society = ${escapeFilterValue(id)}`),
      ...(input.allowedEventIds ?? []).map((id) => `id = ${escapeFilterValue(id)}`),
    ];
    filters.push(scopes.length ? `(${scopes.join(" || ")})` : 'id = ""');
  }

  const result = await client.records("events").getList(input.page, input.perPage, {
    filter: filters.join(" && "),
    sort: "-date",
    expand: "society",
    fields:
      "id,title,date,endDate,venue,price,status,registrationOpen,maxCapacity,registeredCount,checkedInCount,society,expand.society.id,expand.society.name",
  });

  const events = result.items.map((record) => {
    const society = record.expand?.society as RecordModel | undefined;
    return {
      id: record.id,
      title: String(record.title || ""),
      date: String(record.date || ""),
      endDate: String(record.endDate || ""),
      venue: String(record.venue || ""),
      price: Number(record.price) || 0,
      status: String(record.status || ""),
      registrationOpen: Boolean(record.registrationOpen),
      maxCapacity: Number(record.maxCapacity) || 0,
      registeredCount: Number(record.registeredCount) || 0,
      checkedInCount: Number(record.checkedInCount) || 0,
      isPaid: Number(record.price) > 0,
      societyName: String(society?.name || ""),
      societyId: String(society?.id || record.societyId || ""),
    } satisfies AdminEventListItem;
  });

  return {
    events,
    total: result.totalItems,
    page: result.page,
    perPage: result.perPage,
    hasMore: result.totalPages > result.page,
  };
}

/**
 * Fields the event editor hydrates from, and therefore writes back on save.
 *
 * The response is camelCase (see `wireKey` in `src/server/records/policy.ts`).
 * If a load ever returns a row without one of these, the editor would fill that
 * field from its own default and write the default back — the read-contract
 * defect that reset capacity, registration state and custom questions. A load
 * that cannot hydrate the form must fail loudly instead.
 */
const REQUIRED_EVENT_FIELDS = [
  "id",
  "title",
  "status",
  "date",
  "maxCapacity",
  "registrationMode",
  "registrationOpen",
  "formTemplate",
  "eligibleSemesters",
  "eligibleProgrammes",
  "ieeeMemberDiscountPercent",
  "waitlistEnabled",
  "societyId",
] as const;

export async function getAdminEvent(id: string) {
  const client = getRecordsClient();
  const event = await client.records("events").getOne(id, { expand: "society" });
  const missing = REQUIRED_EVENT_FIELDS.filter((field) => !(field in event));
  if (missing.length) {
    throw new Error(
      `The event could not be loaded completely (missing ${missing.join(", ")}). Reload before saving; saving now would overwrite stored values with defaults.`,
    );
  }
  return {
    event: {
      ...event,
      bannerUrl: event.banner ? buildFileUrl("events", event.id, String(event.banner)) : null,
    },
  };
}

export interface AdminEventPrivateDetails {
  whatsappGroupUrl: string;
  virtualJoinUrl: string;
  joinInstructions: string;
}

export async function getAdminEventPrivateDetails(eventId: string): Promise<AdminEventPrivateDetails> {
  return getRecordsClient().send(`/api/events/${encodeURIComponent(eventId)}/private-details`, {
    method: "GET",
  }) as Promise<AdminEventPrivateDetails>;
}

export async function saveAdminEventPrivateDetails(
  eventId: string,
  details: AdminEventPrivateDetails,
): Promise<AdminEventPrivateDetails> {
  return getRecordsClient().send(`/api/events/${encodeURIComponent(eventId)}/private-details`, {
    method: "PUT",
    body: details,
  }) as Promise<AdminEventPrivateDetails>;
}

export async function listEventCoupons(eventId: string): Promise<{ coupons: Coupon[] }> {
  const client = getRecordsClient();
  const records = await client.records("coupons").getFullList({
    filter: `event = ${escapeFilterValue(eventId)}`,
    sort: "created",
  });
  return {
    coupons: records.map((record) => ({
      id: record.id,
      event: String(record.event || ""),
      code: String(record.code || ""),
      discountPercent: Number(record.discountPercent) || 0,
      maxUses: Number(record.maxUses) || 0,
      usedCount: Number(record.usedCount) || 0,
      expiresAt: record.expiresAt ? String(record.expiresAt) : undefined,
      isActive: Boolean(record.isActive),
      createdAt: record.createdAt ? String(record.createdAt) : undefined,
      updatedAt: record.updatedAt ? String(record.updatedAt) : undefined,
    } satisfies Coupon)),
  };
}

/**
 * The row payload. Files are uploaded separately, after the row exists.
 *
 * `society` is the form's field name for `society_id`. Sending it by itself used
 * to be dropped by the endpoint, which left a new event with no host; the
 * endpoint now accepts the alias, and this keeps the canonical column too so
 * the intent survives either way. `status` is not sent: publishing is the
 * event workspace's `publish` action, and the collection endpoint keeps a new
 * event in `draft` whatever the body asks for.
 */
function eventPayloadToBody(payload: Record<string, unknown>): Record<string, unknown> {
  const { society, status: _status, ...fields } = payload;
  const societyId = typeof society === "string" ? society : "";
  return societyId ? { ...fields, society, society_id: societyId } : fields;
}

export async function saveAdminEvent(input: {
  id?: string;
  payload: Record<string, unknown>;
  bannerFile?: File | null;
  removeBanner?: boolean;
}) {
  const client = getRecordsClient();
  const { coupons = [], ...eventFields } = input.payload;
  if (input.removeBanner && !input.bannerFile) eventFields.banner = "";
  // JSON for the row, then the banner through the upload route — the collections
  // endpoint does not parse multipart, so a FormData body was a 400.
  const body = eventPayloadToBody(eventFields);

  let event: RecordModel;
  if (input.id) {
    event = await client.send<RecordModel>(`/api/admin/events/${encodeURIComponent(input.id)}`, {
      method: "PATCH",
      body,
    });
  } else {
    event = await client.send<RecordModel>("/api/admin/events", {
      method: "POST",
      body,
    });
  }

  if (input.bannerFile) {
    await uploadFile("events", String(event.id), "banner", input.bannerFile);
  }

  try {
    await reconcileCoupons(client, event.id, (coupons as Coupon[]).map((coupon) => ({
      id: coupon.id || undefined,
      code: coupon.code,
      discountPercent: coupon.discountPercent,
      maxUses: coupon.maxUses,
      expiresAt: coupon.expiresAt,
      isActive: coupon.isActive,
    })));
  } catch (error) {
    // The coupon set itself is atomic. On new-event failure we can safely remove
    // the just-created event; on edits, the event update remains and the coupon
    // reconciliation can be retried without partially applying the coupon set.
    if (!input.id) {
      try { await client.send(`/api/admin/events/${encodeURIComponent(event.id)}`, { method: "DELETE" }); } catch { /* best effort */ }
    }
    throw error;
  }

  const persistedCoupons = await listEventCoupons(event.id);
  return { event, coupons: persistedCoupons.coupons };
}

export async function archiveAdminEvent(id: string) {
  return getRecordsClient().send(`/api/admin/events/${encodeURIComponent(id)}/archive`, {
    method: "POST",
  }) as Promise<{ archived: boolean; alreadyArchived: boolean }>;
}

export async function cancelAdminEvent(id: string) {
  return getRecordsClient().send(`/api/admin/events/${encodeURIComponent(id)}/cancel`, {
    method: "POST",
  }) as Promise<{ alreadyCancelled: boolean; cancelled: number; refundReview: number; manualRefundRequired: number; releasedPending: number }>;
}
