/**
 * `/admin/settings` — the operational truth of this deployment.
 *
 * What `/healthz` reports without detail, plus the database consistency checks
 * an operator needs when something looks wrong. One loader; no polling loop and
 * no second request for the counts.
 */
import { useLoaderData, useRevalidator } from "react-router";
import type { LoaderFunctionArgs } from "react-router";
import { AlertTriangle, CheckCircle2, DatabaseZap, ExternalLink, RefreshCw, ShieldCheck } from "lucide-react";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatDateTime } from "@/lib/dates";
import { adminMeta } from "@/lib/admin-meta";
import { requireWorkspace, withAppErrors } from "@/server/admin/guard";
import { dataHealth } from "@/server/admin/service";

export const loader = ({ request }: LoaderFunctionArgs) => withAppErrors(async () => {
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
  const { health } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const checking = revalidator.state !== "idle";

  const critical = health.issues.filter((issue) => issue.severity === "critical").length;
  const warnings = health.issues.filter((issue) => issue.severity === "warning").length;
  const counts = Object.entries(health.counts ?? {}) as Array<[string, number]>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Operate</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Settings</h1>
          <p className="mt-1 text-sm text-muted-foreground">Read-only consistency checks across the operational database.</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => revalidator.revalidate()} disabled={checking} className="gap-1.5">
          <RefreshCw className={checking ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
          {checking ? "Checking…" : "Run checks again"}
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="p-4"><div className="flex items-center gap-2 text-xs text-muted-foreground"><DatabaseZap className="h-3.5 w-3.5" />Critical</div><div className={`mt-1 font-mono text-2xl font-semibold ${critical ? "text-destructive" : ""}`}>{critical}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="flex items-center gap-2 text-xs text-muted-foreground"><AlertTriangle className="h-3.5 w-3.5" />Warnings</div><div className={`mt-1 font-mono text-2xl font-semibold ${warnings ? "text-warning" : ""}`}>{warnings}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck className="h-3.5 w-3.5" />Checked</div><div className="mt-1 text-sm font-medium">{formatDateTime(health.checkedAt)}</div></CardContent></Card>
      </div>

      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Findings</h2>
          <p className="text-xs text-muted-foreground">Each finding names the problem and the page that can resolve it.</p>
        </div>
        {health.issues.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            <CheckCircle2 className="mx-auto mb-2 h-6 w-6" />
            No inconsistencies found.
          </div>
        ) : health.issues.map((issue) => (
          <div key={issue.id} className="flex items-start gap-3 border-b border-border p-4 last:border-b-0">
            <div className={issue.severity === "critical" ? "text-destructive" : "text-warning"}>
              {issue.severity === "critical" ? <DatabaseZap className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{issue.title}</div>
              <div className="mt-1 text-xs text-muted-foreground">{issue.detail}</div>
            </div>
            {issue.href && <Link to={issue.href} className="text-xs font-medium">Open <ExternalLink className="inline h-3 w-3" /></Link>}
          </div>
        ))}
      </section>

      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Record counts</h2>
          <p className="text-xs text-muted-foreground">Row counts for the tables an operator is asked about most often.</p>
        </div>
        <div className="grid grid-cols-2 divide-x divide-border sm:grid-cols-4">
          {counts.map(([table, count]) => (
            <div key={table} className="p-4">
              <div className="truncate text-xs text-muted-foreground">{table.replaceAll("_", " ")}</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums">{count.toLocaleString("en-IN")}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export const meta = () => adminMeta("Settings");
