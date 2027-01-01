import { infiniaPilot } from "@/server/payments/paygate";
import { infiniaLab } from "@/server/payments/infinia-lab.server";
import { displaySettings } from "@/server/festival/display.server";
import {
  passFeeINR,
  memberFeeINR,
} from "@/server/festival/lineup.server";
import {
  availability,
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
    const start = status?.event?.registration_start;
    const before = start ? now < Date.parse(start) : !e?.sales_enabled && today < launch.start;
    const ended =
      today > launch.end || now >= Date.parse(status?.event?.end_date || "");
    const paused = Boolean(e?.reservation_pause || e?.checkout_pause);
    const notice =
      before
        ? "Registration coming soon"
        : ended
          ? "Thank you for joining us"
          : paused
            ? "Registration is paused"
            : "Registration is closed";
    return {
      notice,
      workshopState:
        before
          ? "soon"
          : ended
            ? "ended"
            : paused
              ? "paused"
              : "closed",
      workshops: [],
    };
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
    availability: availability(status.occupied, status.capacity),
    notice:
      (status.full
        ? status.event?.waitlist_enabled
          ? "Join the waitlist for a chance at a released pass."
          : "Tell us you’re interested in any passes that open up."
        : "Choose one workshop when you register.") +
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
        availability: t.availability,
      })),
  };
}
