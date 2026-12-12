/** The queue, export and shared registration detail use the same capability scope. */
import { hasScopedWorkspaceCapability } from "@/lib/workspace-permissions";
import { Link, useLoaderData, useSearchParams } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { useState } from "react";
import { AlertTriangle, ClipboardList, WalletCards } from "lucide-react";

import { SearchField } from "@/components/admin/search-field";
import { Register } from "@/features/admin/registrations/register";
import { resendRegistrationEmail } from "@/server/admin/notification-read";
import { readPreference, remember } from "@/lib/desk";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { adminMeta } from "@/lib/admin-meta";

import { AppError } from "@/server/http/errors";
import { requireWorkspace, withAppErrors } from "@/server/admin/guard";
import { listRegistrations } from "@/server/admin/service";
import { runRegistrationCommand } from "@/server/admin/operations";
import { listEventRows } from "@/server/admin/events";

export const loader = ({ request }: LoaderFunctionArgs) =>
  withAppErrors(async () => {
    const { actor, workspace } = await requireWorkspace(request, "registrations.view");
    const url = new URL(request.url);
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
    const financeAuthorized =
      workspace.branchCapabilities.includes("finance.view") ||
      workspace.branchCapabilities.includes("finance.manage");

    if (!url.search) {
      const saved = readPreference(request.headers.get("Cookie") || "", actor.id, "queue");
      if (/^[a-z_,0-9]+$/.test(saved)) {
        const [status, payment, attention] = saved.split(",");
        if (status) url.searchParams.set("status", status);
        if (financeAuthorized && payment) url.searchParams.set("payment", payment);
        if (financeAuthorized && attention === "1") url.searchParams.set("attention", "1");
      }
    }
    const [registrations, events] = await Promise.all([
      listRegistrations(actor, {
        page,
        perPage: 10,
        deliveryFailed: url.searchParams.get("delivery") === "failed",
        eventId: url.searchParams.get("event") ?? undefined,
        status: url.searchParams.get("status") ?? undefined,
        paymentStatus: financeAuthorized ? (url.searchParams.get("payment") ?? undefined) : undefined,
        source: url.searchParams.get("source") ?? undefined,
        q: url.searchParams.get("q")?.trim() || undefined,
        attention: url.searchParams.get("attention") === "1" ? true : undefined,
      }),
      listEventRows(actor, { perPage: 100 }),
    ]);

    return {
      registrations,
      events: events.events
        .filter((event) =>
          hasScopedWorkspaceCapability(workspace, "registrations.view", {
            eventId: event.id,
            societyId: event.societyId,
          }),
        )
        .map(({ id, title }) => ({ id, title })),
      manage: workspace.capabilities.includes("registrations.manage"),
      actorId: actor.id,
      exportQuery: url.search,
      financeAuthorized,
      filters: {
        q: url.searchParams.get("q") ?? "",
        event: url.searchParams.get("event") ?? "",
        status: url.searchParams.get("status") ?? "",
        payment: url.searchParams.get("payment") ?? "",
        source: url.searchParams.get("source") ?? "",
        attention: url.searchParams.get("attention") === "1",
        page,
      },
    };
  });

export async function action({ request }: ActionFunctionArgs) {
  const { actor } = await requireWorkspace(request, "registrations.view");
  const form = await request.formData();
  const action = String(form.get("command") ?? "");
  const registrationId = String(form.get("registrationId") ?? "");
  try {
    if (action === "tickets") {
      const ids = [...new Set(form.getAll("registrationId").map(String))];
      if (!ids.length || ids.length > 40) return { ok: false, error: "Select up to 40 tickets." };
      const skipped: string[] = [];
      for (const id of ids) {
        try {
          await resendRegistrationEmail(actor, id, "ticket");
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
          skipped.push(id);
        }
      }
      return {
        ok: !skipped.length,
        message: `${ids.length - skipped.length} ticket${ids.length - skipped.length === 1 ? "" : "s"} queued.${skipped.length ? ` Check these registrations before retrying · ${skipped.join(", ")}` : ""}`,
      };
    }
    await runRegistrationCommand(actor, registrationId, { action });
    return { ok: true, message: "Registration updated" };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message };
    throw error;
  }
}

export default function AdminRegistrations() {
  const { registrations, events, manage, actorId, exportQuery, financeAuthorized, filters } =
    useLoaderData<typeof loader>();
  const [, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(filters.q);

  const update = (
    next: Partial<{
      q: string;
      event: string;
      status: string;
      payment: string;
      source: string;
      attention: boolean;
      page: number;
    }>,
  ) => {
    const merged = { ...filters, ...next };
    const params = new URLSearchParams();
    if (merged.q) params.set("q", merged.q);
    if (merged.event && merged.event !== "all") params.set("event", merged.event);
    if (merged.status && merged.status !== "all") params.set("status", merged.status);
    if (merged.payment && merged.payment !== "all") params.set("payment", merged.payment);
    if (merged.source && merged.source !== "all") params.set("source", merged.source);
    if (merged.attention) params.set("attention", "1");
    if (merged.page > 1) params.set("page", String(merged.page));
    if (next.status !== undefined || next.payment !== undefined || next.attention !== undefined)
      remember(actorId, "queue", [params.get("status"), params.get("payment"), params.get("attention")].join(","));
    if (!params.size) params.set("view", "all");
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="space-y-6">
      <div className="title-line">
        <div>
          <h1>Registrations</h1>
          <small>{registrations.total} matching records</small>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {financeAuthorized && (
            <Button variant="outline" size="sm" className="gap-2" asChild>
              <Link to="/admin/finance">
                <WalletCards className="h-4 w-4" />
                Finance
              </Link>
            </Button>
          )}
          <Button variant="outline" size="sm" asChild>
            <a href={`/admin/events/registrations.csv${exportQuery}`} download>
              Export CSV
            </a>
          </Button>
        </div>
      </div>

      <div className="filters">
        {exportQuery.includes("delivery=failed") && (
          <Link className="text-primary" to="?view=all">
            Failed mail ×
          </Link>
        )}
        <SearchField
          label="Search registrations"
          value={query}
          onChange={(value) => {
            setQuery(value);
            update({ q: value, page: 1 });
          }}
          placeholder="Name, email, phone or ticket"
        />
        <Select value={filters.event || "all"} onValueChange={(value) => update({ event: value, page: 1 })}>
          <SelectTrigger aria-label="Filter by event">
            <SelectValue placeholder="All events" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All events</SelectItem>
            {events.map((event) => (
              <SelectItem key={event.id} value={event.id}>
                {event.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filters.status || "all"} onValueChange={(value) => update({ status: value, page: 1 })}>
          <SelectTrigger aria-label="Filter by registration state">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All registration states</SelectItem>
            <SelectItem value="confirmed">Confirmed</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="cancelled">Cancelled</SelectItem>
          </SelectContent>
        </Select>
        {financeAuthorized && (
          <Select value={filters.payment || "all"} onValueChange={(value) => update({ payment: value, page: 1 })}>
            <SelectTrigger aria-label="Filter by payment state">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All payment states</SelectItem>
              <SelectItem value="paid">Paid</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
              <SelectItem value="not_required">Not required</SelectItem>
            </SelectContent>
          </Select>
        )}
        <Select value={filters.source || "all"} onValueChange={(value) => update({ source: value, page: 1 })}>
          <SelectTrigger aria-label="Filter by source">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All sources</SelectItem>
            <SelectItem value="self_service">Self-service</SelectItem>
            <SelectItem value="admin">Manual/admin</SelectItem>
          </SelectContent>
        </Select>
        {financeAuthorized && (
          <Button
            type="button"
            aria-pressed={filters.attention}
            variant={filters.attention ? "default" : "outline"}
            className="gap-2"
            onClick={() => update({ attention: !filters.attention, page: 1 })}
          >
            <AlertTriangle className="h-4 w-4" /> Attention
          </Button>
        )}
      </div>

      {registrations.registrations.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card/50 px-6 py-16 text-center">
          <ClipboardList className="h-8 w-8 text-muted-foreground/40" />
          <p className="text-sm font-medium">No registrations match these filters</p>
          <p className="text-xs text-muted-foreground">
            <Link
              className="underline text-primary"
              to="?view=all"
              onClick={() => {
                setQuery("");
                remember(actorId, "queue", ",,");
              }}
            >
              Clear filters
            </Link>
          </p>
        </div>
      ) : (
        <Register key={exportQuery} rows={registrations.registrations} manage={manage} />
      )}

      {registrations.total > registrations.perPage && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            Page {registrations.page} of {Math.ceil(registrations.total / registrations.perPage)}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={registrations.page <= 1}
              onClick={() => update({ page: registrations.page - 1 })}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!registrations.hasMore}
              onClick={() => update({ page: registrations.page + 1 })}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export const meta = () => adminMeta("Registrations");
