/**
 * `/admin/events` — the event catalogue.
 *
 * Reading it is a loader. Archiving is a named command on this route's action,
 * not a PATCH to a record. Cross-event lists that used to be their own pages
 * (registrations, certificates) are tabs of this workspace, addressed with
 * `?view=`.
 */
import { Link, useFetcher, useLoaderData, useSearchParams } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Archive, Calendar, ChevronRight, Download, Plus } from "lucide-react";
import { useState } from "react";

import { PanelHeader } from "@/components/admin/panel-header";
import { SearchField } from "@/components/admin/search-field";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDateCell } from "@/lib/dates";
import { adminMeta } from "@/lib/admin-meta";
import { hasScopedWorkspaceCapability } from "@/lib/workspace-permissions";
import { AppError } from "@/server/http/errors";
import { requireWorkspace, withAppErrors } from "@/server/admin/guard";
import { archiveEvent } from "@/server/admin/service";
import { listEventRows, type EventListRow } from "@/server/admin/events";

export const loader = ({ request }: LoaderFunctionArgs) => withAppErrors(async () => {
  const { actor, workspace } = await requireWorkspace(request, "events.view");
  const url = new URL(request.url);
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
  const events = await listEventRows(actor, {
    search: url.searchParams.get("q") ?? undefined,
    status: url.searchParams.get("status") ?? undefined,
    page,
    perPage: 20,
  });

  // Which rows may be archived is decided here, not in the browser: loader data
  // is serialised, and a permission is data the page renders, not a predicate.
  const canArchive = events.events
    .filter((event) => hasScopedWorkspaceCapability(workspace, "events.archive", { eventId: event.id, societyId: event.societyId }))
    .map((event) => event.id);

  return {
    events,
    canCreate: workspace.capabilities.includes("events.create"),
    canArchive,
    filters: { q: url.searchParams.get("q") ?? "", status: url.searchParams.get("status") ?? "", page },
  };
});

export async function action({ request }: ActionFunctionArgs) {
  const { actor } = await requireWorkspace(request, "events.view");
  const form = await request.formData();
  if (String(form.get("intent")) !== "archive") return { ok: false, error: "Unknown command" };
  try {
    await archiveEvent(actor, String(form.get("eventId") ?? ""), String(form.get("note") ?? ""));
    return { ok: true, message: "Event archived" };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message };
    throw error;
  }
}

export default function AdminEvents() {
  const data = useLoaderData<typeof loader>();
  return <Catalogue events={data.events} filters={data.filters} canCreate={data.canCreate} canArchive={data.canArchive} />;
}

function Catalogue({
  events,
  filters,
  canCreate,
  canArchive,
}: {
  events: Awaited<ReturnType<typeof listEventRows>>;
  filters: { q: string; status: string; page: number };
  canCreate: boolean;
  canArchive: string[];
}) {
  const [, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(filters.q);
  const fetcher = useFetcher<{ ok: boolean; message?: string; error?: string }>();

  const update = (next: { q?: string; status?: string; page?: number }) => {
    const params = new URLSearchParams();
    const q = next.q ?? filters.q;
    const status = next.status ?? filters.status;
    const page = next.page ?? filters.page;
    if (q) params.set("q", q);
    if (status && status !== "all") params.set("status", status);
    if (page > 1) params.set("page", String(page));
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="space-y-5">
      <PanelHeader
        eyebrow="Events"
        title="Catalogue"
        description={`${events.total} event${events.total === 1 ? "" : "s"}. Archived events leave the catalogue; their records remain.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild><Link to="/admin/events/registrations">Registrations</Link></Button>
            <Button variant="outline" size="sm" asChild><Link to="/admin/events/certificates">Certificates</Link></Button>
            {canCreate && (
              <Button size="sm" className="gap-1.5" asChild>
                <Link to="/admin/events/new"><Plus className="h-3.5 w-3.5" />Create event</Link>
              </Button>
            )}
          </div>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchField
          label="Search events"
          placeholder="Search events…"
          value={query}
          onChange={(value) => {
            setQuery(value);
            update({ q: value, page: 1 });
          }}
          className="flex-1"
        />
        <Select value={filters.status || "all"} onValueChange={(value) => update({ status: value, page: 1 })}>
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="published">Published</SelectItem>
            <SelectItem value="draft">Draft</SelectItem>
            <SelectItem value="completed">Completed</SelectItem>
            <SelectItem value="cancelled">Cancelled</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" className="gap-1.5" asChild>
          <a href="/admin/events/export.csv" download><Download className="h-3.5 w-3.5" />Export CSV</a>
        </Button>
      </div>

      {fetcher.data?.error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{fetcher.data.error}</p>}

      {events.events.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-card/50 px-6 py-16 text-center">
          <Calendar className="h-8 w-8 text-muted-foreground/40" />
          <p className="text-sm font-medium">No events found</p>
          <p className="text-xs text-muted-foreground">{filters.q ? "Try a different search term." : "Create the first event."}</p>
        </div>
      ) : (
        <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          <div className="hidden grid-cols-[1.7fr_1fr_120px_120px_96px_90px] gap-4 px-4 py-2.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground md:grid">
            <span>Title</span><span>Society</span><span>Date</span><span>Status</span><span className="text-right">Regs</span><span className="sr-only">Actions</span>
          </div>
          {events.events.map((event) => (
            <EventRow key={event.id} event={event} canArchive={canArchive.includes(event.id) && ["draft", "completed", "cancelled"].includes(event.status)} pending={fetcher.state !== "idle"} />
          ))}
        </div>
      )}

      {events.total > events.perPage && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">Page {events.page} of {Math.ceil(events.total / events.perPage)}</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={events.page <= 1} onClick={() => update({ page: events.page - 1 })}>Previous</Button>
            <Button variant="outline" size="sm" disabled={!events.hasMore} onClick={() => update({ page: events.page + 1 })}>Next</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function EventRow({ event, canArchive, pending }: { event: EventListRow; canArchive: boolean; pending: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();

  return (
    <div className="grid gap-3 px-4 py-3 transition-colors hover:bg-muted/40 md:grid-cols-[1.7fr_1fr_120px_120px_96px_90px] md:items-center md:gap-4">
      <div className="min-w-0">
        <Link to={`/admin/events/${event.id}`} className="truncate text-sm font-medium hover:underline">{event.title}</Link>
        <p className="mt-0.5 truncate text-xs text-muted-foreground md:hidden">{event.societyName || "—"} · {formatDateCell(event.date)}</p>
      </div>
      <div className="truncate text-xs text-muted-foreground">{event.societyName || "—"}</div>
      <div className="font-mono text-xs tabular-nums text-muted-foreground">{formatDateCell(event.date)}</div>
      <div><StatusBadge status={event.status} kind="event" /></div>
      <div className="font-mono text-sm tabular-nums md:text-right">
        {event.registeredCount}{event.maxCapacity > 0 && <span className="text-muted-foreground">/{event.maxCapacity}</span>}
      </div>
      <div className="flex items-center justify-end gap-1">
        <Link to={`/admin/events/${event.id}`} className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">Open<ChevronRight className="h-3 w-3" /></Link>
        {canArchive && !confirming && (
          <Button type="button" variant="ghost" size="icon" aria-label={`Archive ${event.title}`} onClick={() => setConfirming(true)} className="h-8 w-8">
            <Archive className="h-3.5 w-3.5" />
          </Button>
        )}
        {confirming && (
          <fetcher.Form method="post" className="flex items-center gap-1">
            <input type="hidden" name="intent" value="archive" />
            <input type="hidden" name="eventId" value={event.id} />
            <Button type="submit" variant="destructive" size="sm" disabled={pending || fetcher.state !== "idle"}>Archive</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>Cancel</Button>
          </fetcher.Form>
        )}
      </div>
    </div>
  );
}

export const meta = () => adminMeta("Events");
