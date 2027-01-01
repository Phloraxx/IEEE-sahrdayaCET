import { displaySettings } from "./display.server";
import { infiniaPilot } from "@/server/payments/paygate";
import { infiniaLab } from "@/server/payments/infinia-lab.server";
import { pollingMode } from "@/server/payments/polling";
import { workshopSeats, passFeeINR } from "./lineup.server";
import { query } from "@/lib/db.server";
import {
  launch,
  localDay,
  instant,
  edition,
  timeline,
  type Mode,
  type Transition,
} from "@/lib/festival";
import {
  deploymentNamespace,
  getConfig,
  paymentConfigured,
  webhookConfigured,
} from "@/server/payments/paygate";
import type { EventRow } from "@/server/registration/waitlist";

export interface Edition {
  id: string;
  event_id: string | null;
  schedule: string;
  override_mode: Mode | null;
  override_until: string | null;
  sales_enabled: number;
  reservation_pause: string;
  checkout_pause: string;
  selection: "required" | "unresolved" | "deferred";
  switch_until: string | null;
  revision: number;
}
export type FestivalEvent = EventRow & {
  approval_status: string;
  finance_approval_status: string;
  registered_count: number;
  waitlist_reserved_count: number;
  check_in_enabled: number;
  checked_in_count: number;
};
export type Track = {
  attendance_enabled?:number;
  check_in_enabled?:number;
  session_id: string;
  title: string;
  venue: string;
  starts_at: string;
  ends_at: string;
  instructor: string;
  prerequisites: string;
  capacity: number;
  used: number;
  released: number;
};
export async function tracks(id: string) {
  return (
    await query<Track>(
      `SELECT t.*,s.title,s.venue,s.starts_at,s.ends_at,s.attendance_enabled,s.check_in_enabled,
    (SELECT count(*) FROM festival_assignments a JOIN registrations r ON a.registration_id=r.id WHERE a.session_id=s.id AND r.registration_status IN ('pending','confirmed')) used
    FROM festival_tracks t JOIN festival_editions e ON e.id=t.edition JOIN event_sessions s ON s.id=t.session_id AND s.event_id=e.event_id
    WHERE t.edition=? ORDER BY s.starts_at,s.sort_order,s.id`,
      [id],
    )
  ).rows;
}
export function readyTrack(t: Track) {
  return (
    t.released === 1 &&
    t.title.trim() &&
    t.instructor.trim() &&
    t.prerequisites.trim() &&
    Date.parse(t.ends_at) > Date.parse(t.starts_at)
  );
}
export function availability(used: number, capacity: number) {
  if (used >= capacity) return "Full" as const;
  return used >= capacity * 0.7 ? "Filling fast" as const : "Open" as const;
}
// Never serialize the internal session slot or room before the announcement.
export function participantTrack(t: Track, publishWorkshopSchedule = false) {
  return {
    session_id: t.session_id,
    title: t.title,
    instructor: t.instructor,
    prerequisites: t.prerequisites,
    availability: availability(t.used, t.capacity),
    venue: publishWorkshopSchedule ? t.venue : "",
    starts_at: publishWorkshopSchedule ? t.starts_at : "",
    ends_at: publishWorkshopSchedule ? t.ends_at : "",
  };
}
export async function getEdition(eventId?: string) {
  return (
    await query<Edition>(
      eventId === undefined
        ? "SELECT * FROM festival_editions WHERE id=?"
        : "SELECT * FROM festival_editions WHERE event_id=?",
      [eventId ?? edition],
    )
  ).rows[0];
}
async function bookingDisclosures(id: string, now: number) {
  return (
    await query<{ section: string; copy: string }>(
      `SELECT section,copy FROM festival_content WHERE edition=? AND section IN ('Pass terms','Eligibility') AND visibility='public' AND approved_by IS NOT NULL
    AND (state='published' OR (state='scheduled' AND publish_at<=?)) ORDER BY updated_at DESC,id`,
      [id, new Date(now).toISOString()],
    )
  ).rows;
}
export async function readiness(e: Edition, now: number) {
  const event = (
    await query<FestivalEvent>("SELECT * FROM events WHERE id=?", [e.event_id])
  ).rows[0];
  const released = await bookingDisclosures(e.id, now);
  const missing: string[] = [];
  if (!event) missing.push("Link the canonical event");
  else {
    if (
      event.is_deleted ||
      event.status !== "published" ||
      event.approval_status !== "approved"
    )
      missing.push("Approved published event");
    if (event.registration_mode !== "internal" || !event.registration_open)
      missing.push("Internal registration enabled on event");
    if (Number(event.max_capacity) !== launch.workshops * workshopSeats)
      missing.push("Set capacity to 300 passes");
    if (
      localDay(event.date) !== launch.start ||
      localDay(event.end_date) !== launch.end
    )
      missing.push("16–17 January 2027 IST");
    if (event.id === "infinia-3-staging") {
      if (!infiniaLab(event.id) && !infiniaPilot(event.id)) missing.push("Connect the staging collector");
    }
    if (!event.venue?.trim() || !(Date.parse(event.end_date || "") > Date.parse(event.date)))
      missing.push("Confirmed venue and festival dates");
    // Date-only passes are valid before the programme is released. Never
    // substitute made-up event times or allow the internal slots to be shown.
    if (event.time_tbc && (
      event.date !== instant(`${launch.start}T00:00`) ||
      localDay(event.end_date) !== launch.end ||
      Date.parse(event.end_date || "") < Date.parse(instant(`${launch.end}T23:59`)!) ||
      (await displaySettings()).timetable
    )) missing.push("Use full festival dates with a hidden timetable, or confirm event times");
    if (
      !(
        Date.parse(event.registration_start || "") <
          Date.parse(event.registration_deadline || "") &&
        Date.parse(event.registration_deadline || "") <=
          Date.parse(event.end_date || "")
      )
    )
      missing.push("Valid registration window");
    if (!event.refund_policy?.trim()) missing.push("Refund policy");
    if (
      event.finance_approval_status !== "approved" ||
      event.base_fee_paise !== passFeeINR * 100 ||
      Number(event.price) !== passFeeINR
    )
      missing.push(`Finance approval and ₹${passFeeINR} pass price`);
    const config = getConfig();
    if (config.production && (!pollingMode() || deploymentNamespace() !== "production" ||
      !/^https:\/\//.test(config.url) || !["1","true"].includes(process.env.PAYMENTS_ENABLED ?? "") ||
      process.env.JOBS_ENABLED !== "1" || config.webhookSecret))
      missing.push("Enable production PayGate polling and jobs without legacy webhook credentials");
    if (
      !paymentConfigured(config) ||
      (!pollingMode() && !webhookConfigured(config))
    )
      missing.push(
        pollingMode()
          ? "Payment and polling configuration"
          : "Payment and webhook configuration",
      );
  }
  for (const section of ["Pass terms", "Eligibility"])
    if (!released.some((item) => item.section === section && item.copy.trim()))
      missing.push(`Publish ${section}`);
  if (e.selection !== "required") missing.push("Workshop selection policy");
  const configured = await tracks(e.id);
  const available = configured.filter(
    (t) => readyTrack(t) && Date.parse(t.starts_at) > now,
  );
  if (
    configured.length !== launch.workshops ||
    available.length !== launch.workshops ||
    available.some(
      (t) =>
        t.capacity !== workshopSeats ||
        t.used > workshopSeats ||
        localDay(t.starts_at) !== launch.end ||
        localDay(t.ends_at) !== launch.end,
    )
  )
    missing.push("Six 50-seat workshops on 17 January");
  const capacity = blockLimit(
    Number(event?.max_capacity) || 0,
    e.selection,
    available,
  );
  const counts = (
    await query<{ active: number; held: number }>(
      `SELECT
    (SELECT count(*) FROM registrations WHERE event_id=? AND registration_status IN ('pending','confirmed')) active,
    (SELECT count(*) FROM event_waitlist WHERE event_id=? AND status='offered' AND julianday(offer_expires_at)>julianday(?)) held`,
      [e.event_id, e.event_id, new Date(now).toISOString()],
    )
  ).rows[0]!;
  const occupied = counts.active + counts.held;
  if (
    e.selection === "required" &&
    available.some(
      (t) =>
        Date.parse(t.starts_at) < Date.parse(event?.date ?? "") ||
        Date.parse(t.ends_at) > Date.parse(event?.end_date ?? ""),
    )
  )
    missing.push("Workshop times within event");
  if (counts.active !== configured.reduce((n, t) => n + t.used, 0))
    missing.push("Check workshop assignments");
  if (capacity < occupied)
    missing.push("Capacity to cover existing bookings and offers");
  if (e.selection === "required" && !available.length)
    missing.push("Released workshop sessions");
  const open = Boolean(
    event &&
    !missing.length &&
    e.sales_enabled &&
    !e.reservation_pause &&
    (!e.checkout_pause || !event.base_fee_paise) &&
    Date.parse(event.registration_start!) <= now &&
    now < Date.parse(event.registration_deadline!),
  );
  return {
    event,
    missing,
    open,
    available,
    released,
    capacity,
    occupied,
    full: capacity > 0 && occupied >= capacity,
  };
}
export async function reservationsBlocked(eventId: string, now: number) {
  const e = await getEdition(eventId);
  return e ? !(await readiness(e, now)).open : false;
}
export async function checkoutBlocked(eventId: string) {
  return Boolean((await getEdition(eventId))?.checkout_pause);
}
export function clock(e: Edition, now: number) {
  return timeline(
    JSON.parse(e.schedule) as Transition[],
    e.override_mode,
    e.override_until,
    now,
  );
}

/** For one required parallel choice, a pass and a place in the block are
 * inseparable. Active offers reserve a place in the block, not a track. */
export function blockLimit(
  eventLimit: number,
  selection: Edition["selection"],
  available: Track[],
) {
  if (selection !== "required") return eventLimit;
  return Math.min(
    eventLimit,
    available.reduce((n, t) => n + t.capacity, 0),
  );
}

export async function registrationLimit(event: EventRow, now: number) {
  const limit = Number(event.max_capacity) || 0;
  const e = await getEdition(event.id);
  if (e?.selection !== "required") return limit;
  const available = (await tracks(e.id)).filter(
    (t) => readyTrack(t) && Date.parse(t.starts_at) > now,
  );
  return blockLimit(limit, e.selection, available);
}
