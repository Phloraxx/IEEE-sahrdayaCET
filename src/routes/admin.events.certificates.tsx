/**
 * `/admin/events/certificates` — the cross-event credential registry.
 *
 * One loader reads the scoped registry; the constraints (which events the caller
 * may see) are applied in SQL inside the registry module, so a forged filter
 * cannot widen the list. The CSV export is a sibling resource route reading the
 * same function.
 */
import { Link, useLoaderData, useSearchParams } from "react-router";
import type { LoaderFunctionArgs } from "react-router";
import { useDelayedSearch } from "@/features/admin/use-delayed-search";
import { useState } from "react";
import { Award, Download, ExternalLink } from "lucide-react";

import { SearchField } from "@/components/admin/search-field";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDateTime } from "@/lib/dates";
import { adminMeta } from "@/lib/admin-meta";
import { requireWorkspace, withAppErrors } from "@/server/admin/guard";
import { registry } from "@/server/certificates/registry";

function statusClasses(status: string) {
  if (status === "active") return "border-success/25 bg-success/8 text-success";
  if (status === "revoked") return "border-danger/25 bg-danger/8 text-danger";
  if (status === "superseded") return "border-warning/25 bg-warning/8 text-warning";
  return "border-border bg-muted/30 text-muted-foreground";
}

function deliveryLabel(status: string) {
  if (status === "missing_email") return "Missing email";
  if (status === "not_active") return "Not active";
  if (status === "not_queued") return "Not queued";
  if (status === "accepted" || status === "sent") return "Accepted";
  if (status === "stubbed") return "Simulated";
  if (status === "pending") return "Queued";
  if (status === "delivered") return "Delivered";
  if (["failed", "bounced", "suppressed", "complained"].includes(status)) return "Delivery issue";
  return status ? status.replace(/_/g, " ") : "Pending";
}

export const loader = ({ request }: LoaderFunctionArgs) =>
  withAppErrors(async () => {
    const { actor } = await requireWorkspace(request, "certificates.view");
    const url = new URL(request.url);
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
    const result = await registry(actor, {
      eventId: url.searchParams.get("event") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      certificateType: url.searchParams.get("type") ?? undefined,
      delivery: url.searchParams.get("delivery") ?? undefined,
      search: url.searchParams.get("q") ?? undefined,
      page,
      perPage: 9,
    });

    if ("forbidden" in result) {
      throw new Response("Forbidden", { status: 403, headers: { "Cache-Control": "no-store" } });
    }

    return {
      result,
      filters: {
        q: url.searchParams.get("q") ?? "",
        event: url.searchParams.get("event") ?? "",
        status: url.searchParams.get("status") ?? "",
        type: url.searchParams.get("type") ?? "",
        delivery: url.searchParams.get("delivery") ?? "",
        page,
      },
    };
  });

export default function AdminCertificates() {
  const { result, filters } = useLoaderData<typeof loader>();
  const [, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(filters.q);

  const update = (next: Partial<typeof filters>) => {
    const merged = { ...filters, ...next };
    const params = new URLSearchParams();
    if (merged.q) params.set("q", merged.q);
    if (merged.event && merged.event !== "all") params.set("event", merged.event);
    if (merged.status && merged.status !== "all") params.set("status", merged.status);
    if (merged.type && merged.type !== "all") params.set("type", merged.type);
    if (merged.delivery && merged.delivery !== "all") params.set("delivery", merged.delivery);
    if (merged.page > 1) params.set("page", String(merged.page));
    setSearchParams(params, { replace: true });
  };

  const searchLater = useDelayedSearch((q) => update({ q, page: 1 }));
  const [lastQuery, syncQuery] = useState(filters.q);
  if (lastQuery !== filters.q) {
    syncQuery(filters.q);
    setQuery(filters.q);
  }

  const exportParams = new URLSearchParams();
  for (const key of ["q", "event", "status", "type", "delivery"] as const) {
    const value = filters[key];
    if (value && value !== "all") exportParams.set(key === "q" ? "q" : key, value);
  }

  return (
    <div className="space-y-6">
      <div className="title-line">
        <div>
          <h1>Certificate Registry</h1>
          <small role="status">
            {result.total} {result.total === 1 ? "credential" : "credentials"} · {result.summary.active}{" "}
            active
          </small>
        </div>
        {filters.event && result.events.some((item) => item.id === filters.event) && (
          <Link className="lead" to={`/admin/events/${filters.event}?tab=certificates`}>
            Event certificates <ExternalLink size={15} />
          </Link>
        )}
        <a href={`/admin/events/certificates.csv?${exportParams.toString()}`} className="lead" download>
          <Download />
          Export CSV
        </a>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Delivery filters">
        {(
          [
            ["all", "All deliveries", result.summary.total],
            ["accepted", "Accepted", result.summary.accepted],
            ["failed", "Delivery issues", result.summary.failed],
            ["missing_email", "Missing email", result.summary.missingEmail],
          ] as const
        ).map(([value, label, count]) => (
          <Button
            variant="outline"
            key={value}
            aria-pressed={(filters.delivery || "all") === value}
            className="h-auto flex-col items-start gap-2 rounded-xl px-4 py-3 text-left aria-pressed:border-primary aria-pressed:bg-primary/5"
            onClick={() => update({ delivery: value, page: 1 })}
          >
            <span className="text-xs font-medium">{label}</span>
            <strong
              className={`text-2xl tracking-tight tabular-nums ${count > 0 && value === "failed" ? "text-destructive" : count > 0 && value === "accepted" ? "text-emerald-700 dark:text-emerald-400" : ""}`}
            >
              {count}
            </strong>
          </Button>
        ))}
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-2 rounded-2xl border border-border bg-card p-3 md:grid-cols-4 lg:grid-cols-6 [&>button]:w-full [&>button]:min-w-0 [&>button]:h-11 [&>button>span]:truncate [&>:first-child]:col-span-2">
        <SearchField
          label="Search certificates"
          value={query}
          onChange={(value) => {
            setQuery(value);
            searchLater(value);
          }}
          placeholder="Name, email, Credential ID or event"
        />
        <Select value={filters.event || "all"} onValueChange={(value) => update({ event: value, page: 1 })}>
          <SelectTrigger aria-label="Filter by event">
            <SelectValue placeholder="All events" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All events</SelectItem>
            {result.events.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filters.status || "all"} onValueChange={(value) => update({ status: value, page: 1 })}>
          <SelectTrigger aria-label="Filter by state">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All states</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="revoked">Revoked</SelectItem>
            <SelectItem value="superseded">Superseded</SelectItem>
          </SelectContent>
        </Select>
        <Select value={filters.type || "all"} onValueChange={(value) => update({ type: value, page: 1 })}>
          <SelectTrigger aria-label="Filter by type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            <SelectItem value="participation">Participation</SelectItem>
            <SelectItem value="completion">Completion</SelectItem>
            <SelectItem value="achievement">Achievement</SelectItem>
            <SelectItem value="appreciation">Appreciation</SelectItem>
            <SelectItem value="volunteer">Volunteer</SelectItem>
            <SelectItem value="speaker">Speaker</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={filters.delivery || "all"}
          onValueChange={(value) => update({ delivery: value, page: 1 })}
        >
          <SelectTrigger aria-label="Filter by delivery state">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All delivery states</SelectItem>
            <SelectItem value="not_queued">Not queued</SelectItem>
            <SelectItem value="missing_email">Missing email</SelectItem>
            <SelectItem value="accepted">Accepted</SelectItem>
            <SelectItem value="pending">Queued</SelectItem>
            <SelectItem value="sending">Sending</SelectItem>
            <SelectItem value="not_active">Not active</SelectItem>
            <SelectItem value="stubbed">Simulated</SelectItem>
            <SelectItem value="failed">Failed</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">Accepted means the mail server received the message.</p>
        {exportParams.size > 0 && (
          <Button
            variant="link"
            onClick={() => {
              setQuery("");
              searchLater("");
              setSearchParams({});
            }}
          >
            Clear filters
          </Button>
        )}
      </div>
      {result.certificates.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card/50 px-6 py-16 text-center">
          <Award className="h-8 w-8 text-muted-foreground/40" />
          <p className="text-sm font-medium">No certificates match these filters</p>
          <p className="text-xs text-muted-foreground">Try a different search or clear your filters.</p>
        </div>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-2xl border border-border bg-card md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] registry text-sm">
                <thead className="border-b border-border bg-muted/20 text-left text-xs uppercase tracking-[0.14em] text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Recipient</th>
                    <th className="px-4 py-3">Credential</th>
                    <th className="px-4 py-3">Event</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Delivery</th>
                    <th className="px-4 py-3">Issued</th>
                    <th className="px-4 py-3 text-right">Open</th>
                  </tr>
                </thead>
                <tbody>
                  {result.certificates.map((row) => (
                    <tr key={row.id} className="border-b border-border align-top last:border-b-0">
                      <td className="px-4 py-3">
                        <p className="font-medium">{row.recipientName}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {row.recipientEmail || "No email"}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold">{row.credentialId}</p>
                        <p className="mt-1 text-xs uppercase tracking-wider text-muted-foreground">
                          {row.certificateType}
                        </p>
                      </td>
                      <td className="max-w-[280px] px-4 py-3">
                        <p className="line-clamp-2 font-medium">{row.eventTitle}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2 py-1 text-xs font-semibold uppercase tracking-wider ${statusClasses(row.status)}`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium">{deliveryLabel(row.deliveryStatus)}</p>
                        {row.lastError && (
                          <p
                            className="mt-1 line-clamp-2 max-w-[220px] text-xs text-destructive"
                            title={row.lastError}
                          >
                            {row.lastError}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                        {formatDateTime(row.issuedAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs" asChild>
                            <a href={row.verificationUrl} target="_blank" rel="noreferrer">
                              Verify <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </Button>
                          <Button variant="outline" size="sm" className="h-8 text-xs" asChild>
                            <Link to={`/admin/events/${row.eventId}?tab=certificates`}>Event</Link>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-3 md:hidden">
            {result.certificates.map((row) => (
              <article key={row.id} className="rounded-2xl border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words font-medium">{row.recipientName}</p>
                    <p className="mt-1 break-all text-xs text-muted-foreground">
                      {row.recipientEmail || "No email"}
                    </p>
                    <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                      {row.credentialId}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-1 text-[9px] font-semibold uppercase tracking-wider ${statusClasses(row.status)}`}
                  >
                    {row.status}
                  </span>
                </div>
                <div className="mt-4 grid gap-3 border-t border-border pt-3 text-xs">
                  <div>
                    <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Event
                    </p>
                    <p className="mt-1 leading-relaxed">{row.eventTitle}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Type
                      </p>
                      <p className="mt-1 capitalize">{row.certificateType}</p>
                    </div>
                    <div>
                      <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Delivery
                      </p>
                      <p className="mt-1">{deliveryLabel(row.deliveryStatus)}</p>
                    </div>
                  </div>
                  <div>
                    <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Issued
                    </p>
                    <p className="mt-1">{formatDateTime(row.issuedAt)}</p>
                  </div>
                </div>
                <div className="mt-4 flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1 gap-1.5" asChild>
                    <a href={row.verificationUrl} target="_blank" rel="noreferrer">
                      Verify <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </Button>
                  <Button size="sm" className="flex-1" asChild>
                    <Link to={`/admin/events/${row.eventId}?tab=certificates`}>Open event</Link>
                  </Button>
                </div>
              </article>
            ))}
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              Page {result.page} · {result.total.toLocaleString("en-IN")} matching credentials
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={result.page <= 1}
                onClick={() => update({ page: Math.max(1, result.page - 1) })}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!result.hasMore}
                onClick={() => update({ page: result.page + 1 })}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export const meta = () => adminMeta("Certificates");
