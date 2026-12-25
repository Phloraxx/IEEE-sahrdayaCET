import { bookingDay } from "@/server/festival/lineup.server";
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
    const today = localDay(new Date(now).toISOString());
    const before = today < bookingDay;
    const laterToday =
      today === bookingDay &&
      now < Date.parse(status?.event?.registration_start || "");
    const ended =
      today > launch.end || now >= Date.parse(status?.event?.end_date || "");
    const paused = Boolean(e?.reservation_pause || e?.checkout_pause);
    const notice =
      before || laterToday
        ? "Registration coming soon"
        : ended
          ? "Thank you for joining us"
          : paused
            ? "Registration is paused"
            : "Registration is closed";
    return {
      notice,
      workshopState:
        before || laterToday
          ? "soon"
          : ended
            ? "ended"
            : paused
              ? "paused"
              : "closed",
      workshops: [],
    };
  }
  return {
    notice: status.full
      ? "All 300 seats are taken"
      : "Choose your workshop when you register",
    workshopState: "open",
    workshops: status.available.map(participantTrack).map((t) => ({
      id: t.session_id,
      title: t.title,
      instructor: t.instructor,
      prerequisites: t.prerequisites,
      venue: t.venue,
      start: t.starts_at,
      end: t.ends_at,
      left: Math.max(0, t.capacity - t.used),
    })),
  };
}
