/**
 * `/admin/settings` — the operational truth of this deployment.
 *
 * What `/healthz` reports without detail, plus the database consistency checks
 * an operator needs when something looks wrong. One loader; no polling loop and
 * no second request for the counts.
 */
import { useLoaderData, useRevalidator } from "react-router";
import type { LoaderFunctionArgs } from "react-router";
import { AlertTriangle, CheckCircle2, DatabaseZap, ExternalLink, RefreshCw } from "lucide-react";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";

import { formatDateTime } from "@/lib/dates";
import { adminMeta } from "@/lib/admin-meta";
import { requireWorkspace, withAppErrors } from "@/server/admin/guard";
import { dataHealth } from "@/server/admin/service";

export const loader = ({ request }: LoaderFunctionArgs) =>
  withAppErrors(async () => {
    const { actor, workspace } = await requireWorkspace(request, "technical.manage", { scope: "branch" });
    const health = await dataHealth(actor);
    return {
      health,
      identity: {
        role: workspace.legacyRole,
        capabilities: workspace.capabilities.length,
      },
    };
  });

export default function AdminSettings() {
  const { health, identity } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const checking = revalidator.state !== "idle";

  const critical = health.issues.filter((issue) => issue.severity === "critical").length;
  const warnings = health.issues.filter((issue) => issue.severity === "warning").length;
  const counts = Object.entries(health.counts ?? {}) as Array<[string, number]>;
  // Loader already severity-sorts; sort defensively so the page contract holds alone.
  const issues = [...health.issues].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "critical" ? -1 : 1));

  return (
    <div className="health-page space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-muted-foreground">
            Technical access · branch {identity.role} · {identity.capabilities} capabilities
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Data health</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Read-only consistency checks across the operational database.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => revalidator.revalidate()}
          disabled={checking}
          className="gap-1.5"
        >
          <RefreshCw className={checking ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
          {checking ? "Checking…" : "Run checks again"}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <strong className={critical ? "text-danger" : ""}>{critical} critical</strong>
        <strong className={warnings ? "text-warning" : ""}>{warnings} warning{warnings === 1 ? "" : "s"}</strong>
        <small>Checked {formatDateTime(health.checkedAt)}</small>
      </div>
      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Findings — critical first</h2>
          <p className="text-xs text-muted-foreground">
            Ordered by severity. Each finding names the affected records and the safe remediation; this page itself
            only reads.
          </p>
        </div>
        {issues.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            <CheckCircle2 className="mx-auto mb-2 h-6 w-6" />
            No inconsistencies found.
          </div>
        ) : (
          issues.map((issue) => (
            <div key={issue.id} className="flex items-start gap-3 border-b border-border p-4 last:border-b-0">
              <div className={issue.severity === "critical" ? "text-destructive" : "text-warning"}>
                {issue.severity === "critical" ? (
                  <DatabaseZap className="h-4 w-4" />
                ) : (
                  <AlertTriangle className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">{issue.title}</span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                      issue.severity === "critical"
                        ? "border-destructive/40 text-destructive"
                        : "border-warning/40 text-warning"
                    }`}
                  >
                    {issue.severity}
                  </span>
                  <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    {issue.category}
                  </span>
                </div>
                <div className="mt-1 text-xs leading-5 text-muted-foreground">{issue.detail}</div>
                {issue.affected && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    <strong className="text-foreground">Affected:</strong> {issue.affected}
                  </p>
                )}
                {issue.remediation && (
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    <strong className="text-foreground">Remediation:</strong> {issue.remediation}
                  </p>
                )}
              </div>
              {issue.href && (
                <Link to={issue.href} className="shrink-0 text-xs font-medium text-primary hover:underline">
                  Open affected records <ExternalLink className="inline h-3 w-3" />
                </Link>
              )}
            </div>
          ))
        )}
      </section>

      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Record counts</h2>
          <p className="text-xs text-muted-foreground">Current database totals.</p>
        </div>
        <div className="record-counts">
          {counts.map(([table, count]) => (
            <div key={table} className="p-4">
              <div className="text-xs text-muted-foreground">{table.replaceAll("_", " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2")}</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
                {count.toLocaleString("en-IN")}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section
        className="overflow-hidden rounded-lg border border-destructive/30 bg-card"
        aria-labelledby="technical-danger-title"
      >
        <div className="border-b border-destructive/20 px-4 py-3">
          <h2 id="technical-danger-title" className="text-sm font-semibold text-destructive">
            Destructive operations — none here, by design
          </h2>
        </div>
        <div className="grid gap-2 px-4 py-3 text-xs leading-5 text-muted-foreground">
          <p>
            This page is read-only: it cannot delete records, rebuild the database, reset the deployment, or rotate
            credentials — so there is nothing here to fat-finger. That separation is deliberate.
          </p>
          <p>
            <strong className="text-foreground">Exact consequences, if you go looking:</strong> backup and restore run
            as host scripts (<span className="font-mono">scripts/ieee-backup-export.sh</span>, restore drills) against
            a verified copy first; schema changes ship only as forward migrations in a reviewed release; deleting the
            frozen legacy PocketBase volume or pointing staging at production data would be an environment-destroying
            act. None of those are triggerable from this browser page — any future destructive control added here must
            first require an exact-consequence confirmation naming the records it will destroy.
          </p>
        </div>
      </section>
    </div>
  );
}

export const meta = () => adminMeta("Settings");
