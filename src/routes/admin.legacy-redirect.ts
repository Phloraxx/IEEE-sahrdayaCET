import { redirect } from "react-router";
import type { LoaderFunctionArgs } from "react-router";
import { query } from "@/lib/db.server";

/**
 * Legacy workspace addresses.
 *
 * The workspace was rebuilt around seven destinations, so the old pages are
 * redirects rather than parallel implementations. Links from emails, bookmarks
 * and the audit trail keep working; nothing here renders a page of its own.
 */
const STATIC: Record<string, string> = {
  "/admin/payments": "/admin/finance",
  "/admin/data-health": "/admin/settings",
  "/admin/users": "/admin/people",
  "/admin/access": "/admin/people?tab=access",
  "/admin/execom": "/admin/people?tab=execom",
  "/admin/execom/new": "/admin/people?tab=execom&member=new",
  "/admin/registrations": "/admin/events/registrations",
  "/admin/certificates": "/admin/events/certificates",
  "/admin/societies": "/admin/website",
  "/admin/societies/new": "/admin/website?society=new",
};

export async function loader({ request }: LoaderFunctionArgs) {
  const path = new URL(request.url).pathname.replace(/\/+$/, "") || "/admin";

  const known = STATIC[path];
  if (known) return redirect(known, 301);

  // A concrete society or committee member keeps its identity in the tab state.
  const society = /^\/admin\/societies\/([^/]+)\/edit$/.exec(path);
  if (society) return redirect(`/admin/website?society=${encodeURIComponent(society[1]!)}`, 301);

  const member = /^\/admin\/execom\/([^/]+)\/edit$/.exec(path);
  if (member) return redirect(`/admin/people?tab=execom&member=${encodeURIComponent(member[1]!)}`, 301);

  // A registration belongs to one event; resolve it so the redirect lands on the
  // workspace that already owns that attendee.
  const registration = /^\/admin\/registrations\/([^/]+)$/.exec(path);
  if (registration) {
    const found = await query<{ event_id: string }>("SELECT event_id FROM registrations WHERE id = ?", [registration[1]!]);
    const eventId = found.rows[0]?.event_id;
    if (eventId) {
      return redirect(`/admin/events/${encodeURIComponent(eventId)}?tab=attendees&registration=${encodeURIComponent(registration[1]!)}`, 301);
    }
    return redirect("/admin/events/registrations", 301);
  }

  const eventEdit = /^\/admin\/events\/([^/]+)\/edit$/.exec(path);
  if (eventEdit) return redirect(`/admin/events/${encodeURIComponent(eventEdit[1]!)}?tab=settings`, 301);

  return redirect("/admin", 301);
}
