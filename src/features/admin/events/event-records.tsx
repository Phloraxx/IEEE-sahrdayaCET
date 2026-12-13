import { Link } from "react-router";
import { History } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { PanelHeader } from "@/components/admin/panel-header";
import { formatDateTime } from "@/lib/dates";
import type { AdminEventOperations } from "@/server/admin/operations-types";

export function CouponsTab({
  eventId,
  coupons,
  canManage,
}: {
  eventId: string;
  coupons: NonNullable<AdminEventOperations["coupons"]>;
  canManage: boolean;
}) {
  return (
    <Card>
      <CardContent className="p-6">
        <PanelHeader
          eyebrow="Coupons"
          title="Discount controls"
          description="Coupon creation and editing stays in Event Settings; usage is derived from active registrations."
          actions={
            canManage ? (
              <Button variant="outline" size="sm" asChild>
                <Link to={`/admin/events/${eventId}?tab=settings&section=fees`}>Manage coupons</Link>
              </Button>
            ) : undefined
          }
        />
        <div className="mt-5 overflow-hidden rounded-xl border border-border">
          {coupons.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-muted-foreground">
              No coupons configured for this event.
            </div>
          ) : (
            coupons.map((coupon) => (
              <div
                key={coupon.id}
                className="grid gap-3 border-b border-border px-4 py-3 last:border-b-0 md:grid-cols-[1fr_120px_140px_130px] md:items-center"
              >
                <div>
                  <p className="font-mono text-sm font-semibold">{coupon.code}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{coupon.discountPercent}% off</p>
                </div>
                <div className="text-sm">
                  {coupon.usedCount}
                  {coupon.maxUses > 0 ? `/${coupon.maxUses}` : ""}
                </div>
                <div className="text-xs text-muted-foreground">
                  {coupon.expiresAt ? formatDateTime(coupon.expiresAt) : "No expiry"}
                </div>
                <div className="md:text-right">
                  <StatusBadge status={coupon.isActive ? "active" : "inactive"} />
                </div>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function ActivityTab({ audit }: { audit: NonNullable<AdminEventOperations["audit"]>[number][] }) {
  return (
    <Card>
      <CardContent className="p-6">
        <PanelHeader
          eyebrow="Audit trail"
          title="Manual operations"
          description="Admin actions are stored separately from provider and payment truth."
        />
        <div className="mt-5 space-y-2">
          {audit.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-4 py-12 text-center text-sm text-muted-foreground">
              No manual audit entries yet.
            </div>
          ) : (
            audit.map((entry) => (
              <div key={entry.id} className="flex gap-3 rounded-xl border border-border p-4">
                <div className="mt-0.5 rounded-lg bg-muted p-2">
                  <History className="h-4 w-4 text-muted-foreground" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <p className="text-sm font-semibold">{entry.action.replaceAll("_", " ")}</p>
                    <span className="text-xs text-muted-foreground">{formatDateTime(entry.created)}</span>
                  </div>
                  {entry.note && <p className="mt-1 text-sm text-muted-foreground">{entry.note}</p>}
                  <p className="mt-1 font-mono text-xs text-muted-foreground">
                    actor {entry.actor || "system"}
                    {entry.registration ? ` · registration ${entry.registration}` : ""}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
}
