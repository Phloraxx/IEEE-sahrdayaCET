import { FLAGSHIPS, FLAGSHIP_TIMELINE } from "@/lib/flagships";
import { INFINIA_LAST_MODIFIED } from "@/lib/infinia";
import { APP_URL } from "@/lib/constants";
import { fetchEvents } from "@/server/public/events.server";
import { isBranch } from "@/lib/branch-teams";
import { fetchSocieties } from "@/server/public/societies.server";

/**
 * A modification time worth asserting, or undefined.
 *
 * Most rows imported at the PocketBase cutover share one `updated_at` (the
 * import instant), which is not a modification time. Emit `lastmod` only when
 * the row was actually modified after it was created.
 */
function modifiedAfterCreation(createdAt: string | undefined, updatedAt: string | undefined): string | undefined {
  if (!createdAt || !updatedAt) return undefined;
  const created = Date.parse(createdAt);
  const updated = Date.parse(updatedAt);
  return Number.isFinite(created) && Number.isFinite(updated) && updated > created ? updatedAt : undefined;
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function urlEntry(path: string, lastmod?: string): string {
  const loc = xmlEscape(`${APP_URL}${path}`);
  let modified = "";
  if (lastmod) {
    const date = new Date(lastmod);
    // An unparseable stored timestamp must not 500 the whole sitemap.
    if (!Number.isNaN(date.getTime())) modified = `<lastmod>${xmlEscape(date.toISOString())}</lastmod>`;
  }
  return `<url><loc>${loc}</loc>${modified}</url>`;
}

export async function loader() {
  if (process.env.DEPLOY_ENV !== "production") {
    return new Response("Not Found", {
      status: 404,
      headers: { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store" },
    });
  }

  const [events, societies] = await Promise.all([
    fetchEvents(),
    fetchSocieties(),
  ]);

  const entries = [
    urlEntry("/"),
    urlEntry("/events"),
    urlEntry("/infinia", INFINIA_LAST_MODIFIED),
    ...FLAGSHIPS.filter(flagship => flagship.slug === "altair").map(flagship => urlEntry(`/flagships/${flagship.slug}`)),
    ...FLAGSHIP_TIMELINE.map(item => urlEntry(item.href)),
    urlEntry("/societies"),
    urlEntry("/teams"),
    urlEntry("/about"),
    urlEntry("/contact"),
    urlEntry("/pricing"),
    urlEntry("/shipping-and-delivery-policy"),
    urlEntry("/terms-and-conditions"),
    urlEntry("/privacy-policy"),
    urlEntry("/refund-and-cancellation-policy"),
    ...events.filter((event) => event.slug).map((event) => urlEntry(`/events/${encodeURIComponent(event.slug)}`, modifiedAfterCreation(event.createdAt, event.updatedAt))),
    ...societies.filter((society) => society.slug && !isBranch(society.slug)).map((society) => urlEntry(`/societies/${encodeURIComponent(society.slug)}`, modifiedAfterCreation(society.createdAt, society.updatedAt))),
  ];

  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join("")}</urlset>`;
  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
