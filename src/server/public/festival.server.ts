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
