import {
  clock,
  getEdition,
  published,
  readiness,
} from "@/server/festival/edition.server";
import { edition, type Campaign } from "@/lib/festival";

export async function festivalPublic(now = Date.now()) {
  const e = await getEdition();
  const entries = await published(edition, now);
  return { mode: e ? clock(e, now).mode : "teaser", entries };
}
export async function campaign(now = Date.now()): Promise<Campaign> {
  const e = await getEdition();
  if (!e) return { mode: "teaser", open: false, full: false, waitlist: false };
  const { event, open, available } = await readiness(e, now);
  const mode = clock(e, now).mode;
  const noTracks =
    e.selection === "required" && available.every((t) => t.used >= t.capacity);
  const full = Boolean(
    event &&
    (noTracks ||
      event.registered_count + event.waitlist_reserved_count >=
        Number(event.max_capacity)),
  );
  return {
    mode: mode === "registration" && full && open ? "sold out" : mode,
    open,
    full,
    waitlist: !!event?.waitlist_enabled && !noTracks,
    eventId: event?.id,
  };
}
