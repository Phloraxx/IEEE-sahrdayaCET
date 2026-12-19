import { useDelayedSearch } from "@/features/admin/use-delayed-search";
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
import { Archive, Calendar, Download, Plus } from "lucide-react";
import { useState } from "react";

import { SearchField } from "@/components/admin/search-field";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";

import { formatDateCell } from "@/lib/dates";
import { adminMeta } from "@/lib/admin-meta";
import { hasScopedWorkspaceCapability } from "@/lib/workspace-permissions";
import { AppError } from "@/server/http/errors";
import { requireWorkspace, withAppErrors } from "@/server/admin/guard";
import { archiveEvent } from "@/server/admin/service";
import { listEventRows, type EventListRow } from "@/server/admin/events";

export const loader = ({ request }: LoaderFunctionArgs) =>
  withAppErrors(async () => {
    const { actor, workspace } = await requireWorkspace(request, "events.view");
    const url = new URL(request.url);
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
    const events = await listEventRows(actor, {
      search: url.searchParams.get("q") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      page,
      perPage: 8,
    });

    // Which rows may be archived is decided here, not in the browser: loader data
    // is serialised, and a permission is data the page renders, not a predicate.
    const canArchive = events.events
      .filter((event) =>
        hasScopedWorkspaceCapability(workspace, "events.archive", {
          eventId: event.id,
          societyId: event.societyId,
        }),
      )
      .map((event) => event.id);

    return {
      events,
      canCreate:
        workspace.branchCapabilities.includes("events.create") ||
        workspace.assignments.some(
          (a) =>
            a.scopeType === "society" &&
            a.capabilities.includes("events.create"),
        ),
      canArchive,
      filters: {
        q: url.searchParams.get("q") ?? "",
        status: url.searchParams.get("status") ?? "",
        page,
      },
    };
  });

export async function action({ request }: ActionFunctionArgs) {
  const { actor } = await requireWorkspace(request, "events.view");
  const form = await request.formData();
  if (String(form.get("intent")) !== "archive")
    return { ok: false, error: "Unknown command" };
  try {
    await archiveEvent(
      actor,
      String(form.get("eventId") ?? ""),
      String(form.get("note") ?? ""),
    );
    return { ok: true, message: "Event archived" };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message };
    throw error;
  }
}

export default function AdminEvents() {
  const data = useLoaderData<typeof loader>();
  return (
    <Catalogue
      events={data.events}
      filters={data.filters}
      canCreate={data.canCreate}
      canArchive={data.canArchive}
    />
  );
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
  const fetcher = useFetcher<{
    ok: boolean;
    message?: string;
    error?: string;
  }>();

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

  const searchLater = useDelayedSearch((value) =>
    update({ q: value, page: 1 }),
  );
  return (
    <div className="event-catalog space-y-5">
      <div className="title-line">
        <div>
          <h1>Events</h1>
          <small>{events.total} matching events</small>
        </div>
        {canCreate && (
          <Link className="lead" to="/admin/events/new">
            <Plus />
            Create event
          </Link>
        )}
      </div>
      <nav aria-label="Event status" className="tabs">
        {["all", "draft", "published", "completed", "cancelled"].map(
          (status) => (
            <button
              key={status}
              aria-current={
                (filters.status || "all") === status ? "page" : undefined
              }
              onClick={() => update({ status, page: 1 })}
            >
              {status[0]?.toUpperCase()}
              {status.slice(1)}
            </button>
          ),
        )}
      </nav>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchField
          label="Search events"
          placeholder="Search events…"
          value={query}
          onChange={(value) => {
            setQuery(value);
            searchLater(value);
          }}
          className="flex-1"
        />
        <Button variant="outline" size="sm" className="gap-1.5" asChild>
          <a
            href={`/admin/events/export.csv?${new URLSearchParams({ q: filters.q, status: filters.status })}`}
            download
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </a>
        </Button>
      </div>

      {fetcher.data?.error && (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {fetcher.data.error}
        </p>
      )}

      {events.events.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-card/50 px-6 py-16 text-center">
          <Calendar className="h-8 w-8 text-muted-foreground/40" />
          <p className="text-sm font-medium">No events found</p>
          <p className="text-xs text-muted-foreground">
            {filters.q || filters.status
              ? "Clear the search or choose All."
              : canCreate
                ? "Start a draft to plan your first event."
                : "Ask a branch lead to check your assignments."}
          </p>
        </div>
      ) : (
        <div className="event-list divide-y divide-border">
          <div className="event-line event-head">
            <span>Event & host</span>
            <span>Status & date</span>
            <span>Capacity</span>
          </div>
          {events.events.map((event) => (
            <EventRow
              key={event.id}
              event={event}
              canArchive={
                canArchive.includes(event.id) &&
                ["draft", "completed", "cancelled"].includes(event.status)
              }
              pending={fetcher.state !== "idle"}
            />
          ))}
        </div>
      )}

      {events.total > events.perPage && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            Page {events.page} of {Math.ceil(events.total / events.perPage)}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={events.page <= 1}
              onClick={() => update({ page: events.page - 1 })}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!events.hasMore}
              onClick={() => update({ page: events.page + 1 })}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function EventRow({
  event,
  canArchive,
  pending,
}: {
  event: EventListRow;
  canArchive: boolean;
  pending: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();

  return (
    <div className="event-line record">
      <Link
        to={`/admin/events/${event.id}`}
        className="grow font-semibold hover:underline"
      >
        {event.title}
        <small>
          {event.societyName} · {event.venue}
        </small>
      </Link>
      <div>
        <StatusBadge status={event.status} kind="event" />
        <small>{formatDateCell(event.date)}</small>
      </div>
      <div>
        {event.registeredCount}
        {event.maxCapacity > 0 ? ` / ${event.maxCapacity}` : ""} seats
        {event.maxCapacity > 0 && (
          <div className="seat-track">
            <i
              style={{
                width: `${Math.min(100, (100 * event.registeredCount) / event.maxCapacity)}%`,
              }}
            />
          </div>
        )}
        <small>{event.checkedInCount} present</small>
      </div>
      <div>
        {canArchive && !confirming && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Archive ${event.title}`}
            onClick={() => setConfirming(true)}
            className="h-8 w-8"
          >
            <Archive className="h-3.5 w-3.5" />
          </Button>
        )}
        {confirming && (
          <fetcher.Form
            method="post"
            className="flex flex-wrap items-center gap-1"
          >
            <p>
              Archive {event.title}? This hides it from active lists and keeps
              its records.
            </p>
            {fetcher.data?.error && <p role="alert">{fetcher.data.error}</p>}
            <input type="hidden" name="intent" value="archive" />
            <input type="hidden" name="eventId" value={event.id} />
            <Button
              type="submit"
              variant="destructive"
              size="sm"
              disabled={pending || fetcher.state !== "idle"}
            >
              Archive
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
          </fetcher.Form>
        )}
      </div>
    </div>
  );
}

export const meta = () => adminMeta("Events");
