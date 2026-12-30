import { infiniaPilot } from "@/server/payments/paygate";
import { infiniaLab } from "@/server/payments/infinia-lab.server";
import { displaySettings } from "@/server/festival/display.server";
import {
  passFeeINR,
  memberFeeINR,
} from "@/server/festival/lineup.server";
import {
  clock,
  getEdition,
  readiness,
  participantTrack,
} from "@/server/festival/edition.server";
import { launch, localDay, type Campaign } from "@/lib/festival";

export async function campaign(now = Date.now()): Promise<Campaign> {
  const e = await getEdition();
  if (!e) return { mode: "teaser", open: false, full: false, waitlist: false };
  const { event, open, full } = await readiness(e, now);
  const scheduled = clock(e, now).mode;
  const mode =
    scheduled !== "teaser"
      ? scheduled
      : event && now >= Date.parse(event.end_date || "")
        ? "post-event"
        : event && now >= Date.parse(event.date)
          ? "live"
          : open
            ? "registration"
            : "announcement";
  return {
    mode: mode === "registration" && full && open ? "sold out" : mode,
    open,
    full,
    waitlist: !!event?.waitlist_enabled,
    eventId: event?.id,
  };
}

// Explicit allow-list. The no-store session response is the only live surface on
// the cacheable festival poster. Unreleased sessions never reach the browser.
export async function guide(now = Date.now()) {
  const e = await getEdition();
  const status = e ? await readiness(e, now) : null;
  if (!status?.open) {
    // Use the actual booking window, not the original promotional launch date.
    const event = status?.event;
    const start = Date.parse(event?.registration_start || "");
    const end = Date.parse(event?.registration_deadline || "");
    const ended = localDay(new Date(now).toISOString()) > launch.end ||
      now >= Date.parse(event?.end_date || "");
    const empty = { workshops: [] };
    if (ended) return { ...empty, notice: "Thank you for joining us", workshopState: "ended" };
    if (!Number.isFinite(end) || now < end) {
      if (e?.reservation_pause)
        return {
          ...empty,
          notice: "Registration is temporarily paused due to high demand. We’ll reopen soon.",
          workshopState: "paused",
        };
      if (e?.checkout_pause)
        return { ...empty, notice: "Checkout is temporarily paused.", workshopState: "paused" };
      if (!Number.isFinite(start) || now < start)
        return { ...empty, notice: "Registration coming soon", workshopState: "soon" };
    }
    return { ...empty, notice: "Registration is closed", workshopState: "closed" };
  }
  const flags = await displaySettings();
  if (infiniaPilot(e?.event_id)) return { notice: "", workshopState: "soon", workshops: [] };
  if (infiniaLab(e?.event_id)) {
    return {
      notice: `Test registration · No real payments${  flags.prices ? ` · ₹${passFeeINR} standard · ₹${memberFeeINR} IEEE` : ""}`,
      workshopState: "soon", workshops: [],
    };
  }
  return {
    notice:
      (status.full
        ? "All 300 seats are taken"
        : "Choose your workshop when you register") +
      (flags.prices
        ? ` · ₹${passFeeINR} standard · ₹${memberFeeINR} IEEE`
        : ""),
    workshopState: "open",
    workshops: status.available
      .map((t) => participantTrack(t, flags.timetable))
      .map((t) => ({
        id: t.session_id,
        title: t.title,
        instructor: flags.instructors ? t.instructor : "",
        prerequisites: t.prerequisites,
        venue: t.venue,
        start: t.starts_at,
        end: t.ends_at,
        left:
          flags.seats || t.capacity === t.used
            ? Math.max(0, t.capacity - t.used)
            : null,
      })),
  };
}
