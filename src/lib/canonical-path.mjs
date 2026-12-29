/**
 * One canonical spelling per public document.
 *
 * React Router matches static segments case-insensitively, so `/EVENTS` and
 * `/About` used to answer 200 with the same document, `/Events` redirected to
 * the wrong-case trailing-slash URL, and every trailing-slash variant
 * duplicated its page. Canonicalise before routing: strip trailing slashes
 * and lowercase known static segments, preserving the `.data` suffix data
 * requests carry. Dynamic segments (slugs, tokens, ids) are case-sensitive
 * data and are never touched here; slug casing is handled by the slug
 * loaders, which can check the database.
 *
 * This module is the single implementation. It used to live twice — in
 * `server.mjs` (Express, before React Router's own slash handling) and in
 * `src/root.tsx` (the dev server has no Express) — and the two copies
 * drifted three times (#309/#312/#313). It is plain ESM with no imports so
 * both plain Node (`server.mjs`) and the Vite/TypeScript build (`root.tsx`)
 * can import it unchanged; `canonical-path.d.mts` carries the types.
 * The runtime image copies this file beside `server.mjs` (see Dockerfile).
 */

/** Static first segments whose canonical spelling is lowercase. */
export const CANONICAL_FIRST_SEGMENTS = new Set([
  "events", "societies", "infinia", "flagships", "about", "contact", "pricing",
  "teams", "full-execom", "my-events", "verify", "admin", "register", "payment", "ticket",
  "terms-and-conditions", "privacy-policy", "refund-and-cancellation-policy",
  "shipping-and-delivery-policy",
]);

/**
 * The canonical spelling of `pathname`, or `null` when it is already
 * canonical or exempt from canonicalisation:
 *
 * - the exact `/_/` probe canary (trailing slash and all);
 * - `/api/`, `/files/` and `/auth/` prefixes;
 * - file-looking paths — a dot in the last segment marks an asset
 *   (`/Events/<photo>.jpg` is a static public file whose directory really
 *   is capitalised on disk), not a document.
 *
 * Method gating (GET/HEAD only) stays with the callers, which are the ones
 * that know the request. Query strings are likewise the caller's to append.
 *
 * @param {string} pathname
 * @returns {string | null}
 */
export function canonicalRedirectPath(pathname) {
  if (pathname === "/_/") return null; // probe canary
  if (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/files/") ||
    pathname.startsWith("/auth/")
  ) {
    return null;
  }

  const isData = pathname.endsWith(".data");
  const basePath = isData ? pathname.slice(0, -".data".length) : pathname;
  const lastSegment = basePath.split("/").filter(Boolean).at(-1) ?? "";
  if (lastSegment.includes(".")) return null;

  const segments = basePath.split("/").filter(Boolean);
  const first = segments[0]?.toLowerCase();
  if (first && CANONICAL_FIRST_SEGMENTS.has(first)) segments[0] = first;
  if (segments[0] === "societies" && segments[1]?.toLowerCase() === "wie") segments[1] = "wie";
  if (segments[0] === "flagships" && segments[1]) segments[1] = segments[1].toLowerCase();

  const canonical = `/${segments.join("/")}${isData ? ".data" : ""}`;
  return canonical === pathname ? null : canonical;
}
