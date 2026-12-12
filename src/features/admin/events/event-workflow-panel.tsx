import { CheckCircle2, CircleAlert, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { AdminEventOperations } from "@/server/admin/operations-types";

type WorkflowAction = "publish" | "unpublish" | "complete";

export function EventWorkflowPanel({ event, permissions, pending, onAction }: {
  event: AdminEventOperations["event"];
  permissions: Record<string, boolean>;
  pending: boolean;
  onAction: (action: WorkflowAction) => void;
}) {
  const status = event.isArchived ? "archived" : event.status || "draft";
  const isTerminal = status === "completed" || status === "cancelled" || status === "archived";

  return <div className="flex flex-wrap gap-3 items-center">
      {status === "draft" && permissions["events.publish"] && <Button size="sm" className="gap-2" disabled={pending} onClick={() => onAction("publish")}><CheckCircle2 className="h-4 w-4" />Publish</Button>}
      {status === "published" && <span className="inline-flex items-center gap-1.5 rounded-md bg-success/10 px-3 py-2 text-xs font-medium text-success"><CheckCircle2 className="h-4 w-4" />Published</span>}
      {status === "published" && permissions["events.complete"] && <Button size="sm" variant="outline" disabled={pending} onClick={() => onAction("complete")}>Complete event</Button>}
      {status === "published" && permissions["events.publish"] && <Button size="sm" variant="outline" className="gap-2" disabled={pending} onClick={() => onAction("unpublish")}><RotateCcw className="h-4 w-4" />Return to draft</Button>}
      {status === "completed" && <span className="inline-flex items-center gap-1.5 rounded-md bg-success/10 px-3 py-2 text-xs font-medium text-success"><CheckCircle2 className="h-4 w-4" />Completed</span>}
      {status === "cancelled" && <span className="inline-flex items-center gap-1.5 rounded-md bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"><CircleAlert className="h-4 w-4" />Cancelled</span>}
      {status === "archived" && <span className="inline-flex items-center gap-1.5 rounded-md bg-muted px-3 py-2 text-xs font-medium text-muted-foreground">Archived</span>}
      {!isTerminal && status !== "published" && !permissions["events.publish"] && <span className="text-sm text-muted-foreground">The event remains in draft until an organizer publishes it.</span>}
    </div>;
}
