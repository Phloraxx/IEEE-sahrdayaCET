import { logError } from "@/lib/logger";
import { buildFileUrl } from "@/lib/records";
import { publicDataUnavailable } from "./errors.server";
import { listPublicSocieties } from "./repo.server";
import type { Society } from "@/types";

export async function fetchSocieties(): Promise<Society[]> {
  try {
    const rows = await listPublicSocieties();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      bio: row.bio || undefined,
      createdAt: row.created_at ?? undefined,
      updatedAt: row.updated_at ?? undefined,
      logoUrl: row.logo ? buildFileUrl("societies", row.id, row.logo) : undefined,
    }));
  } catch (error) {
    publicDataUnavailable("fetchSocieties", error);
  }
}

/**
 * Supporting-content variant for pages that are not about societies.
 *
 * The events cover shows the society colophon, but a database hiccup there
 * must not take the whole programme down: the page continues without the
 * strip instead of answering 503. The society pages still use
 * `fetchSocieties()` and keep the hard failure.
 */
export async function fetchSocietiesFor(page: string): Promise<Society[]> {
  try {
    return await fetchSocieties();
  } catch {
    logError(`societies-optional-${page}`, "societies unavailable; page continues without them");
    return [];
  }
}
