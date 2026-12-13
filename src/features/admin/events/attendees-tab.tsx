import { useFetcher, useSearchParams } from "react-router";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Register } from "@/features/admin/registrations/register";
import { RegistrationDetailDialog } from "@/features/admin/registrations/registration-detail";
import type { loadRegistrationDetail } from "@/server/admin/registration-detail.server";
import { PanelHeader } from "@/components/admin/panel-header";
import { SearchField } from "@/components/admin/search-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { listRegistrations } from "@/server/admin/service";

export function AttendeesTab({
  eventId,
  page,
  filters,
  eventStatus,
  manage,
  finance,
  detail,
}: {
  eventId: string;
  page: Awaited<ReturnType<typeof listRegistrations>>;
  filters: { q: string; status: string; payment: string; page: number };
  eventStatus: string;
  manage: boolean;
  finance: boolean;
  detail: Awaited<ReturnType<typeof loadRegistrationDetail>>;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(filters.q);
  const detailFetcher = useFetcher<{ ok: boolean; message?: string; error?: string }>();
  const openDetail = (id: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("tab", "attendees");
    params.set("registration", id);
    setSearchParams(params, { replace: true });
  };
  const closeDetail = () => {
    const id = detail?.registration.id;
    const params = new URLSearchParams(searchParams);
    params.delete("registration");
    setSearchParams(params, { replace: true });
    void id; // focus restored by the effect below
  };
  const detailUrl = detail ? `/admin/registrations/${detail.registration.id}` : undefined;
  const detailCommand = (actionName: string) => {
    if (!detailUrl) return;
    const body = new FormData();
    body.set("intent", actionName);
    detailFetcher.submit(body, { method: "post", action: detailUrl });
  };
  const detailResend = (kind: "ticket" | "receipt") => {
    if (!detailUrl) return;
    const body = new FormData();
    body.set("intent", "resend");
    body.set("kind", kind);
    detailFetcher.submit(body, { method: "post", action: detailUrl });
  };

  const wasDetailRef = useRef<string | null>(null);
  useEffect(() => {
    if (detail) wasDetailRef.current = detail.registration.id;
    else if (wasDetailRef.current) {
      const id = wasDetailRef.current;
      wasDetailRef.current = null;
      document.querySelector<HTMLElement>(`[data-registration-row="${CSS.escape(id)}"]`)?.focus();
    }
  }, [detail]);
  const update = (next: Partial<typeof filters>) => {
    const merged = { ...filters, ...next };
    const params = new URLSearchParams();
    params.set("tab", "attendees");
    if (merged.q) params.set("q", merged.q);
    if (merged.status && merged.status !== "all") params.set("status", merged.status);
    if (merged.payment && merged.payment !== "all") params.set("payment", merged.payment);
    if (merged.page > 1) params.set("page", String(merged.page));
    setSearchParams(params, { replace: true });
  };

  return (
    <Card>
      <CardContent className="p-6">
        <PanelHeader
          eyebrow="Attendee register"
          title="Registrations"
          description="Open a registration to review its ticket and available actions."
        />
        <div className="mt-5 grid gap-3 md:grid-cols-[1fr_170px_170px]">
          <SearchField
            label="Search event registrations"
            value={query}
            onChange={(value) => {
              setQuery(value);
              update({ q: value, page: 1 });
            }}
            placeholder="Search name, email, phone or ticket"
          />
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
          {finance && (
            <Select
              value={filters.payment || "all"}
              onValueChange={(value) => update({ payment: value, page: 1 })}
            >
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
        </div>
        <div className="my-4">
          <a
            className="text-primary text-sm"
            href={`/admin/events/registrations.csv?${new URLSearchParams({ event: eventId, status: filters.status, q: filters.q, payment: filters.payment })}`}
            download
          >
            Export matching registrations
          </a>
          {!page.total ? (
            <p className="py-8">No attendees match. Try another name or clear the filters.</p>
          ) : (
            <Register
              rows={page.registrations}
              manage={manage}
              bulkScopeLabel={`attendees of this event matching the current filters (page ${filters.page}, max 40 per send)`}
              onOpen={(row) => openDetail(row.id)}
            />
          )}
        </div>
        {page.total > page.perPage && (
          <div className="mt-4 flex items-center justify-between border-t border-border pt-4">
            <span className="text-xs text-muted-foreground">
              Page {page.page} · {page.total} registrations
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page.page <= 1}
                onClick={() => update({ page: page.page - 1 })}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!page.hasMore}
                onClick={() => update({ page: page.page + 1 })}
              >
                Next
              </Button>
            </div>
          </div>
        )}
        {eventStatus === "cancelled" && (
          <p className="mt-4 text-xs text-muted-foreground">
            This event is cancelled; registrations are historical.
          </p>
        )}
      </CardContent>
      <RegistrationDetailDialog
        detail={detail}
        onClose={closeDetail}
        onCommand={detailCommand}
        onResend={detailResend}
        pending={detailFetcher.state !== "idle"}
        message={detailFetcher.state === "idle" && detailFetcher.data?.ok ? detailFetcher.data.message : undefined}
        error={detailFetcher.data?.error}
      />
    </Card>
  );
}
