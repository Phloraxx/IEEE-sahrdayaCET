import { clock, getEdition, readiness } from "@/server/festival/edition.server";
import { type Campaign } from "@/lib/festival";

export async function campaign(now = Date.now()): Promise<Campaign> {
  const e = await getEdition();
  if (!e) return { mode: "teaser", open: false, full: false, waitlist: false };
  const { event, open, full } = await readiness(e, now);
  const mode = clock(e, now).mode;
  return {
    mode: mode === "registration" && full && open ? "sold out" : mode,
    open,
    full,
    waitlist: !!event?.waitlist_enabled,
    eventId: event?.id,
  };
}
