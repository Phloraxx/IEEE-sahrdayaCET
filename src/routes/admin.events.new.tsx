/**
 * `/admin/events/new` — start a draft.
 *
 * The create form posts to this route. It receives the society list from the
 * loader (the only fact it needs before the event exists) and nothing else.
 */
import { redirect, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import { EventForm } from "@/features/admin/events/event-form";
import { adminMeta } from "@/lib/admin-meta";
import { AppError } from "@/server/http/errors";
import { requireWorkspace } from "@/server/admin/guard";
import { listSocietyOptions } from "@/server/admin/directory";
import { saveEventFromEditor } from "@/server/admin/events";

export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace } = await requireWorkspace(request, "events.create");
  const url = new URL(request.url);
  // A link from a society page offers that society; otherwise the caller's first
  // society assignment is the sensible default.
  const requested = url.searchParams.get("society") ?? "";
  const assignments = workspace.assignments.filter(
    (assignment) => assignment.scopeType === "society" && assignment.capabilities.includes("events.create"),
  );
  const societies = (await listSocietyOptions()).filter(
    (s) => workspace.branchCapabilities.includes("events.create") || assignments.some((a) => a.societyId === s.id),
  );
  if (!societies.length && !workspace.branchCapabilities.includes("events.create"))
    throw new Response(null, { status: 403 });
  return {
    societies,
    defaultSociety: societies.find((s) => s.id === requested)?.id || assignments[0]?.societyId || "",
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const { actor } = await requireWorkspace(request, "events.create");
  const form = await request.formData();
  if (String(form.get("intent")) !== "save") return { ok: false, error: "Unknown command" };

  try {
    const payload = JSON.parse(String(form.get("payload") ?? "{}")) as Record<string, unknown>;
    const banner = form.get("banner");
    const privateDetails = form.get("privateDetails");
    const saved = await saveEventFromEditor(actor, {
      payload,
      banner: banner instanceof File ? banner : null,
      removeBanner: form.get("removeBanner") === "1",
      privateDetails:
        typeof privateDetails === "string" ? (JSON.parse(privateDetails) as Record<string, unknown>) : null,
    });
    // A new draft has a new address. Answering with the redirect keeps that
    // transition on the server: the browser lands on the workspace that owns the
    // event, and no client-side navigation can race the fetcher's revalidation.
    throw redirect(`/admin/events/${saved.id}?tab=settings`, 302);
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message };
    throw error;
  }
}

export default function NewEventPage() {
  const { societies, defaultSociety } = useLoaderData<typeof loader>();
  return (
    <div className="mx-auto max-w-4xl">
      <EventForm mode="create" societies={societies} initialSocietyId={defaultSociety} />
    </div>
  );
}

export const meta = () => adminMeta("New event");
