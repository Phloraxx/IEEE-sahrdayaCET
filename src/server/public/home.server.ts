import { isBranch } from "@/lib/branch-teams";
import { buildFileUrl } from "@/lib/records";
import { toListItem, visibleEvent } from "./events.server";
import { fetchExecomData } from "./execom.server";
import { logError } from "@/lib/logger";
import { countPastPublicEvents, listPublicSocieties, listUpcomingEvents, type ListingRow } from "./repo.server";
import type { ExecomMemberDoc } from "@/types/execom";
import type { Society } from "@/types";

export interface HomeEventSummary {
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
  registrationAvailable: boolean;
  society?: { id: string; name: string; slug: string };
}

export interface HomeData {
  upcomingEvents: HomeEventSummary[];
  upcomingCount: number;
  pastCount: number;
  societies: Society[];
  execomCount: number;
  coreTeam: ExecomMemberDoc[];
  unavailable: string[];
}

function mapHomeEvent(row: ListingRow): HomeEventSummary {
  const { id, slug, title, description, date, endDate, timeTbc, venue, price,
    bannerUrl, registrationOpen, society } = toListItem(row);
  return {
    id, slug, title, date, endDate, timeTbc, venue, price, bannerUrl, society,
    registrationAvailable: registrationOpen,
    description: description.length > 400
      ? `${description.slice(0, 400).replace(/\s+\S*$/, "")}…`
      : description,
  };
}

/**
 * Home page data.
 *
 * Each section is fetched independently and failures are reported per section
 * (`unavailable`) rather than failing the whole page — the same behaviour the
 * previous version had, where one rejected promise degraded one section.
 */
export async function fetchHomeData(): Promise<HomeData> {
  const fallback: HomeData = {
    upcomingEvents: [],
    upcomingCount: 0,
    pastCount: 0,
    societies: [],
    execomCount: 0,
    coreTeam: [],
    unavailable: ["programme", "communities", "team"],
  };

  try {
    const [eventsResult, societiesResult, execomResult, pastResult] = await Promise.allSettled([
      listUpcomingEvents(),
      listPublicSocieties(),
      fetchExecomData(),
      countPastPublicEvents(),
    ]);

    const societies: Society[] =
      societiesResult.status === "fulfilled"
        ? societiesResult.value.filter(s => !isBranch(s.slug)).map((row) => ({
            id: row.id,
            name: row.name,
            slug: row.slug,
            logoUrl: row.logo ? buildFileUrl("societies", row.id, row.logo) : undefined,
          }))
        : [];

    const allUpcoming =
      eventsResult.status === "fulfilled"
        ? eventsResult.value.filter(visibleEvent)
        : [];

    /* Past count as a SQL COUNT with the same visibility filter and
       lifecycle rule as /events (see countPastPublicEvents) — no
       whole-table read for one number. */
    const pastCount = pastResult.status === "fulfilled" ? pastResult.value : 0;

    const sections = ["programme", "communities", "team", "programme-count"];
    const results = [eventsResult, societiesResult, execomResult, pastResult];
    const unavailable = results.flatMap((result, index) => {
      if (result.status === "fulfilled") return [];
      logError(`home-${sections[index]}`, result.reason);
      return [sections[index] ?? "content"];
    });

    return {
      coreTeam:
        execomResult.status === "fulfilled"
          ? execomResult.value.filter((member) => member.sectionId === "core")
          : [],
      unavailable,
      upcomingEvents: allUpcoming.slice(0, 4).map(mapHomeEvent),
      upcomingCount: allUpcoming.length,
      pastCount,
      societies,
      execomCount: execomResult.status === "fulfilled" ? execomResult.value.length : 0,
    };
  } catch (error) {
    logError("fetchHomeData", error);
    return fallback;
  }
}
