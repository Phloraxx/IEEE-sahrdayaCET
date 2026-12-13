import { useFetcher, useSearchParams } from "react-router";
import { useState } from "react";
import { Plus, RefreshCw, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EventCancelDialog } from "@/components/admin/event-cancel-dialog";
import { EventWorkflowPanel } from "@/features/admin/events/event-workflow-panel";
import { EventCloseoutPanel } from "@/features/admin/events/event-closeout-panel";
import { ManualRegistrationDialog, type ManualFormState } from "@/features/admin/events/event-operations-components";
import type { AdminEventOperations, EventCloseoutSummary } from "@/server/admin/operations-types";

export function RecomputeButton() {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  return (
    <fetcher.Form method="post">
      <input type="hidden" name="intent" value="recompute" />
      <Button
        type="submit"
        variant="outline"
        className="w-full justify-start gap-3"
        disabled={fetcher.state !== "idle"}
      >
        <RefreshCw className="h-4 w-4" />
        {fetcher.state !== "idle" ? "Reconciling…" : "Recompute counters"}
      </Button>
      {fetcher.data?.error && <p className="mt-2 text-xs text-destructive">{fetcher.data.error}</p>}
    </fetcher.Form>
  );
}

export function WorkflowPanel({
  eventId,
  event,
  permissions,
}: {
  eventId: string;
  event: AdminEventOperations["event"];
  permissions: Record<string, boolean>;
}) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const canView = Boolean(
    permissions["events.edit"] ||
    permissions["events.publish"] ||
    permissions["events.cancel"] ||
    permissions["events.archive"] ||
    permissions["events.complete"],
  );
  if (!canView) return null;
  return (
    <div>
      <input type="hidden" value={eventId} readOnly />
      <EventWorkflowPanel
        event={event}
        permissions={permissions}
        pending={fetcher.state !== "idle"}
        onAction={(action) => {
          if (
            action === "unpublish" &&
            !window.confirm(`Return ${event.title} to draft? It will disappear from the public calendar.`)
          )
            return;
          if (
            action === "complete" &&
            !window.confirm(`Complete ${event.title}? Registration and scanning will close.`)
          )
            return;
          const body = new FormData();
          body.set("intent", "workflow");
          body.set("action", action);
          fetcher.submit(body, { method: "post" });
        }}
      />
      {fetcher.data?.error && <p className="mt-2 text-xs text-destructive">{fetcher.data.error}</p>}
    </div>
  );
}

export function CancelEvent({ title, canCancel }: { title: string; canCancel: boolean }) {
  const fetcher = useFetcher<{ ok: boolean; error?: string; manualRefundRequired?: number }>();
  const [open, setOpen] = useState(false);
  if (!canCancel) return null;
  return (
    <>
      <Button variant="destructive" size="sm" className="gap-2" onClick={() => setOpen(true)}>
        <XCircle className="h-4 w-4" />
        Cancel event
      </Button>
      <EventCancelDialog
        open={open}
        onOpenChange={setOpen}
        eventTitle={title}
        pending={fetcher.state !== "idle"}
        onConfirm={() => {
          const body = new FormData();
          body.set("intent", "cancel");
          fetcher.submit(body, { method: "post" });
          setOpen(false);
        }}
      />
      {fetcher.data?.error && <p className="mt-2 text-xs text-destructive">{fetcher.data.error}</p>}
    </>
  );
}

export function CloseoutTab({ closeout, canArchive }: { closeout: EventCloseoutSummary; canArchive: boolean }) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const [, setSearchParams] = useSearchParams();
  return (
    <>
      <EventCloseoutPanel
        closeout={closeout}
        canArchive={canArchive}
        archivePending={fetcher.state !== "idle"}
        onOpenArea={(area) => setSearchParams({ tab: area }, { replace: true })}
        onArchive={() => {
          const body = new FormData();
          body.set("intent", "archive");
          fetcher.submit(body, { method: "post" });
        }}
      />
      {fetcher.data?.error && <p className="mt-2 text-xs text-destructive">{fetcher.data.error}</p>}
    </>
  );
}

/** Manual registration is a command, available from the overview. */
export function ManualAdd({
  eventId,
  event,
  eventFull,
  canManage,
  eventRegistrationActive,
}: {
  eventId: string;
  event: AdminEventOperations["event"];
  eventFull: boolean;
  canManage: boolean;
  eventRegistrationActive: boolean;
}) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const [open, setOpen] = useState(false);
  if (!canManage || !eventRegistrationActive) return null;
  return (
    <>
      <Button size="sm" className="gap-2" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" />
        Add attendee
      </Button>
      <ManualRegistrationDialog
        open={open}
        onOpenChange={setOpen}
        eventPrice={Number(event.price ?? 0)}
        eventFull={eventFull}
        eligibleSemesters={event.eligibleSemesters ?? []}
        eligibleProgrammes={event.eligibleProgrammes ?? []}
        pending={fetcher.state !== "idle"}
        onSubmit={(form: ManualFormState) => {
          const body = new FormData();
          body.set("intent", "manual");
          body.set(
            "payload",
            JSON.stringify({
              name: form.name.trim(),
              email: form.email.trim(),
              phone: form.phone.trim() || undefined,
              formResponses: {
                programmeCode: form.programmeCode,
                branch: form.branch.trim(),
                semester: form.semester,
              },
              paymentMode: form.paymentMode,
              paymentReference: form.paymentReference.trim() || undefined,
              amountOverride: form.amountOverride === "" ? undefined : Number(form.amountOverride),
              capacityOverride: form.capacityOverride,
              note: form.note.trim() || undefined,
            }),
          );
          fetcher.submit(body, { method: "post" });
          setOpen(false);
        }}
      />
      <input type="hidden" name="eventId" value={eventId} />
      {fetcher.data?.error && (
        <p
          role="alert"
          className="fixed bottom-24 right-6 z-40 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {fetcher.data.error}
        </p>
      )}
    </>
  );
}
