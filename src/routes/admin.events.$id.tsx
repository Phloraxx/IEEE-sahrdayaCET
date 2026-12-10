/**
 * `/admin/events/:id` — one event, all of its operations.
 *
 * The workspace answers one question per tab and nothing more: the loader reads
 * the tab that was asked for, and every write is a named command on this route's
 * action. Certificates and attendance remain islands because their DOM is
 * genuinely imperative (a template canvas, a scanner) — they keep their own
 * endpoints, and the tab that hosts them is a link.
 */
import { Link, redirect, useFetcher, useLoaderData, useParams, useSearchParams } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { lazy, Suspense, useState } from "react";
import {
  AlertTriangle, ArrowUpRight, BadgeCheck, Banknote, CalendarDays, CheckCircle2, ClipboardList,
  Download, History, Plus, RefreshCw, Settings2, UserCheck, Users, WalletCards, XCircle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { PanelHeader } from "@/components/admin/panel-header";
import { SearchField } from "@/components/admin/search-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EventCancelDialog } from "@/components/admin/event-cancel-dialog";
import { EventTeamPanel } from "@/features/admin/events/event-team-panel";
import { EventWorkflowPanel } from "@/features/admin/events/event-workflow-panel";
import { EventCloseoutPanel } from "@/features/admin/events/event-closeout-panel";
import {
  CancellationDecisionDialog, type CancellationDecisionState, ManualRegistrationDialog, type ManualFormState,
  OperationRow, OpsMetric, ProviderPill, RefundActions, ResolutionDialog, type ResolutionState, money,
} from "@/features/admin/events/event-operations-components";
import { formatDateTime } from "@/lib/dates";
import { adminMeta } from "@/lib/admin-meta";
import { AppError } from "@/server/http/errors";
import { requireWorkspace, withAppErrors } from "@/server/admin/guard";
import {
  createManualRegistration, decideCancellationRequest, getEventOperations, runRegistrationCommand,
} from "@/server/admin/operations";
import { cancelEvent, recomputeEvent, archiveEvent, listRegistrations } from "@/server/admin/service";
import { runEventWorkflow } from "@/server/workspace/service";
import { saveEventFromEditor } from "@/server/admin/events";
import { getEventForEditor } from "@/server/admin/events";
import { getPrivateDetails } from "@/server/registration/attendee-surfaces";
import type { Coupon } from "@/types";
import type {
  AdminCancellationRequest, AdminEventOperations, AdminRegistrationOperationRow, EventCloseoutSummary, EventFinanceSummary,
} from "@/server/admin/operations-types";
import { parseEventPrivateDetails, parseEventSavePayload } from "@/server/admin/boundary-schemas";
import { listSocietyOptions } from "@/server/admin/directory";

// Tab-only panels are lazy: each mounts only when its `?tab=` is active, so
// the overview first paint should not download/parse the certificate studio
// (template editor + issuance + delivery), the attendance console, or the
// full event editor. They hang off the same route loader/action; only the
// component code splits.
const CertificateTemplatePanel = lazy(() =>
  import("@/features/admin/events/certificate-template-panel").then((m) => ({ default: m.CertificateTemplatePanel })),
);
const AttendanceSessionPanel = lazy(() =>
  import("@/features/admin/events/attendance-session-panel").then((m) => ({ default: m.AttendanceSessionPanel })),
);
const EventForm = lazy(() =>
  import("@/features/admin/events/event-form").then((m) => ({ default: m.EventForm })),
);
const tabPanelFallback = (
  <div role="status" className="rounded-lg border border-border p-6 text-sm text-muted-foreground">Loading…</div>
);

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "closeout", label: "Closeout" },
  { id: "attendees", label: "Attendees" },
  { id: "attendance", label: "Attendance" },
  { id: "payments", label: "Payments" },
  { id: "coupons", label: "Coupons" },
  { id: "certificates", label: "Certificates" },
  { id: "team", label: "Team" },
  { id: "activity", label: "Activity" },
  { id: "settings", label: "Settings" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function allowedTabs(permissions: Record<string, boolean>, closeoutApplicable: boolean): Tab[] {
  return [
    "overview",
    ...(closeoutApplicable ? (["closeout"] as Tab[]) : []),
    ...(permissions["registrations.view"] ? (["attendees"] as Tab[]) : []),
    ...(permissions["events.edit"] || permissions["checkin.manage"] ? (["attendance"] as Tab[]) : []),
    ...(permissions["finance.view"] || permissions["finance.manage"] ? (["payments"] as Tab[]) : []),
    ...(permissions["events.edit"] ? (["coupons", "settings"] as Tab[]) : []),
    ...(permissions["certificates.view"] ? (["certificates"] as Tab[]) : []),
    ...(permissions["assignments.manage"] ? (["team"] as Tab[]) : []),
    ...(permissions["reports.view"] ? (["activity"] as Tab[]) : []),
  ];
}

export const loader = ({ request, params }: LoaderFunctionArgs) => withAppErrors(async () => {
  const { actor } = await requireWorkspace(request, "events.view");
  const eventId = params.id ?? "";
  const url = new URL(request.url);

  let operations;
  try {
    operations = await getEventOperations(actor, eventId);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) throw new Response("Event not found", { status: 404 });
    throw error;
  }

  const permissions = operations.permissions;
  const closeout = operations.closeout;
  const tabs = allowedTabs(permissions, Boolean(closeout?.applicable));
  const requested = url.searchParams.get("tab");
  const tab: Tab = tabs.includes(requested as Tab) ? (requested as Tab) : "overview";
  // A tab the caller may not open is not a tab. Rewriting the URL keeps a
  // shared link honest about what it actually shows.
  if (requested && requested !== tab) {
    const canonical = new URL(url);
    canonical.searchParams.delete("tab");
    canonical.searchParams.delete("registration");
    throw redirect(`${canonical.pathname}${canonical.search}`, 302);
  }

  const extra: {
    attendees?: Awaited<ReturnType<typeof listRegistrations>>;
    editor?: { event: NonNullable<Awaited<ReturnType<typeof getEventForEditor>>>; coupons: Coupon[]; privateDetails: Awaited<ReturnType<typeof getPrivateDetails>>; societies: Awaited<ReturnType<typeof listSocietyOptions>> };
    filters?: { q: string; status: string; payment: string; page: number };
    registration?: string;
  } = { registration: url.searchParams.get("registration") ?? "" };

  if (tab === "attendees") {
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
    extra.attendees = await listRegistrations(actor, {
      eventId,
      page,
      perPage: 40,
      q: url.searchParams.get("q")?.trim() || undefined,
      status: url.searchParams.get("status") || undefined,
      paymentStatus: url.searchParams.get("payment") || undefined,
    });
    extra.filters = {
      q: url.searchParams.get("q") ?? "",
      status: url.searchParams.get("status") ?? "",
      payment: url.searchParams.get("payment") ?? "",
      page,
    };
  }

  if (tab === "settings") {
    const editor = await getEventForEditor(eventId);
    if (!editor) throw new Response("Event not found", { status: 404 });
    const [privateDetails, societies] = await Promise.all([getPrivateDetails(actor, eventId), listSocietyOptions()]);
    extra.editor = {
      event: editor,
      coupons: (operations.coupons ?? []).map((coupon) => ({ ...coupon, event: eventId })),
      privateDetails,
      societies,
    };
  }

  return { event: operations, tabs, tab, ...extra };
});

export async function action({ request, params }: ActionFunctionArgs) {
  const { actor } = await requireWorkspace(request, "events.view");
  const eventId = params.id ?? "";
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const note = String(form.get("note") ?? "");
  const json = (key: string) => {
    const raw = form.get(key);
    return typeof raw === "string" ? (JSON.parse(raw) as Record<string, unknown>) : {};
  };

  try {
    switch (intent) {
      case "save": {
        const payload = parseEventSavePayload(json("payload"));
        const banner = form.get("banner");
        const privateDetails = form.get("privateDetails");
        const saved = await saveEventFromEditor(actor, {
          eventId,
          payload,
          banner: banner instanceof File ? banner : null,
          removeBanner: form.get("removeBanner") === "1",
          privateDetails: typeof privateDetails === "string" ? { ...parseEventPrivateDetails(JSON.parse(privateDetails)) } : null,
        });
        return { ok: true, id: saved.id };
      }
      case "workflow":
        await runEventWorkflow(actor, eventId, String(form.get("action") ?? ""), note);
        return { ok: true, message: "Event lifecycle updated" };
      case "cancel":
        return { ok: true, ...(await cancelEvent(actor, eventId, note)) };
      case "archive":
        await archiveEvent(actor, eventId, note);
        return { ok: true, message: "Event archived" };
      case "recompute":
        await recomputeEvent(actor, eventId);
        return { ok: true, message: "Counters reconciled" };
      case "command": {
        const command = {
          action: String(form.get("action") ?? ""),
          note: String(form.get("commandNote") ?? "") || undefined,
          reference: String(form.get("reference") ?? "") || undefined,
          amountPaise: form.get("amountPaise") ? Number(form.get("amountPaise")) : undefined,
          expectedRefundedPaise: form.get("expectedRefundedPaise") ? Number(form.get("expectedRefundedPaise")) : undefined,
          expectedRefundId: String(form.get("expectedRefundId") ?? "") || undefined,
          capacityOverride: form.get("capacityOverride") === "1",
        };
        await runRegistrationCommand(actor, String(form.get("registrationId") ?? ""), command);
        return { ok: true, message: "Registration updated" };
      }
      case "manual": {
        const input = json("payload");
        return { ok: true, ...(await createManualRegistration(actor, eventId, input)) };
      }
      case "cancellation-decision":
        await decideCancellationRequest(actor, String(form.get("requestId") ?? ""), {
          action: String(form.get("decision") ?? ""),
          note,
          amountPaise: form.get("amountPaise") ? Number(form.get("amountPaise")) : undefined,
        });
        return { ok: true, message: "Refund request decided" };
      default:
        return { ok: false, error: `Unknown command: ${intent}` };
    }
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message };
    throw error;
  }
}

export default function EventWorkspace() {
  const data = useLoaderData<typeof loader>();
  const { id = "" } = useParams();
  const [, setSearchParams] = useSearchParams();
  const operations = data.event;
  const permissions = operations.permissions;
  const event = operations.event;
  const summary = operations.summary;
  const canViewFinance = Boolean(permissions["finance.view"] || permissions["finance.manage"]);
  const closeout = operations.closeout;
  const waitlist = operations.waitlist ?? { waiting: 0, offered: 0, reserved: 0 };
  const attendance = operations.attendance;
  const attention: AdminRegistrationOperationRow[] = canViewFinance ? operations.attention ?? [] : [];
  const cancellationRequests: AdminCancellationRequest[] = canViewFinance ? operations.cancellationRequests ?? [] : [];
  const coupons = operations.coupons ?? [];
  const audit = operations.audit ?? [];
  const sessionAttendanceActive = attendance?.mode === "sessions";
  const eventStatus = String(event.status ?? "");
  const eventCheckInActive = eventStatus === "published" && Boolean(event.checkInEnabled);
  const eventRegistrationActive = eventStatus !== "cancelled" && !event.isArchived;
  const maxCapacity = Number(event.maxCapacity ?? 0);
  const activeSeats = Number(summary.active ?? 0);
  const capacityPct = maxCapacity > 0 ? Math.min(100, Math.round((activeSeats / maxCapacity) * 100)) : 0;
  const eventFull = maxCapacity > 0 && activeSeats >= maxCapacity;

  const setTab = (tab: Tab) => {
    const params = new URLSearchParams();
    if (tab !== "overview") params.set("tab", tab);
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="space-y-6">
      <header className="relative overflow-hidden rounded-2xl border border-border bg-card">
        <div className="absolute inset-0 vh-grid-bg opacity-30" aria-hidden="true" />
        <div className="relative p-6 md:p-8">
          <div className="flex flex-col gap-6 xl:flex-row xl:items-start xl:justify-between">
            <div className="min-w-0 max-w-3xl">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={eventStatus} kind="event" />
                {canViewFinance && (
                  <span className="rounded-full border border-border bg-background/60 px-2.5 py-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {Number(event.price ?? 0) > 0 ? `${money(Number(event.price))} · PayGate UPI` : "Free event"}
                  </span>
                )}
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold uppercase tracking-wider ${event.registrationOpen ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}>
                  Registration {event.registrationOpen ? "open" : "closed"}
                </span>
              </div>
              <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">{String(event.title ?? "")}</h1>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-1.5"><CalendarDays className="h-4 w-4" />{formatDateTime(String(event.date ?? ""))}</span>
                <span>{String(event.venue ?? "") || "Venue not set"}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {permissions["registrations.view"] && <Button variant="outline" size="sm" className="gap-2" asChild><a href={`/admin/events/registrations.csv?event=${id}`} download><Download className="h-4 w-4" />Export</a></Button>}
              <Button variant="outline" size="sm" className="gap-2" asChild><Link to={`/events/${String(event.slug ?? "")}`} target="_blank">Public page <ArrowUpRight className="h-4 w-4" /></Link></Button>
              {permissions["events.edit"] && <Button variant="outline" size="sm" className="gap-2" onClick={() => setTab("settings")}><Settings2 className="h-4 w-4" />Settings</Button>}
            </div>
          </div>
          {maxCapacity > 0 && (
            <div className="mt-7 max-w-xl">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-medium text-muted-foreground">Active seats</span>
                <span className="font-mono tabular-nums">{activeSeats}/{maxCapacity}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${capacityPct}%` }} /></div>
            </div>
          )}
        </div>
      </header>

      <div className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1">
        {data.tabs.map((tab) => (
          <button key={tab} type="button" onClick={() => setTab(tab)} aria-current={data.tab === tab ? "page" : undefined}
            className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors ${data.tab === tab ? "bg-foreground text-background shadow-sm" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}>
            {tab === "closeout" && closeout?.blockers.length ? `Closeout · ${closeout.blockers.length}` : TABS.find((entry) => entry.id === tab)?.label ?? tab}
          </button>
        ))}
      </div>

      <div className="space-y-6">
        {data.tab === "overview" && <Overview eventId={id} event={event} summary={summary} permissions={permissions} canViewFinance={canViewFinance} attention={attention} waitlist={waitlist} financeDisclaimer={operations.financeDisclaimer} />}
        {data.tab === "closeout" && closeout && (
          <CloseoutTab closeout={closeout} canArchive={Boolean(permissions["events.archive"])} />
        )}
        {data.tab === "attendees" && data.attendees && <AttendeesTab eventId={id} page={data.attendees} filters={data.filters!} eventStatus={eventStatus} sessionAttendanceActive={sessionAttendanceActive} />}
        {data.tab === "attendance" && (
          <Suspense fallback={tabPanelFallback}>
            <AttendanceSessionPanel eventId={id} eventStart={String(event.date ?? "")} eventEnd={String(event.endDate ?? "")} eventVenue={String(event.venue ?? "")} eventStatus={eventStatus} canManage={Boolean(permissions["events.edit"])} canCheckIn={Boolean(permissions["checkin.manage"])} />
          </Suspense>
        )}
        {data.tab === "payments" && <PaymentsTab eventId={id} summary={summary} attention={attention} requests={cancellationRequests} canManage={Boolean(permissions["finance.manage"])} sessionAttendanceActive={sessionAttendanceActive} eventCheckInActive={eventCheckInActive} eventRegistrationActive={eventRegistrationActive} permissions={permissions} />}
        {data.tab === "coupons" && <CouponsTab eventId={id} coupons={coupons} canManage={Boolean(permissions["events.edit"])} />}
        {data.tab === "certificates" && (
          <Suspense fallback={tabPanelFallback}>
            <CertificateTemplatePanel eventId={id} canView={Boolean(permissions["certificates.view"])} canManage={Boolean(permissions["certificates.manage_templates"])} canIssue={Boolean(permissions["certificates.issue"])} canSend={Boolean(permissions["certificates.send"])} canRevoke={Boolean(permissions["certificates.revoke"])} />
          </Suspense>
        )}
        {data.tab === "team" && <EventTeamPanel eventId={id} societyId={String(event.society ?? "")} canManage={Boolean(permissions["assignments.manage"])} />}
        {data.tab === "activity" && <ActivityTab audit={audit} />}
        {data.tab === "settings" && data.editor && (
          <Suspense fallback={tabPanelFallback}>
            <EventForm mode="edit" eventId={id} initial={data.editor.event} bannerUrl={data.editor.event.banner ? `/files/events/${id}/${data.editor.event.banner}` : undefined} societies={data.editor.societies} coupons={data.editor.coupons} privateDetails={data.editor.privateDetails} allowSocietyTransfer={Boolean(permissions["events.edit"])} />
          </Suspense>
        )}
      </div>

      {data.tab === "overview" && <ManualAdd eventId={id} event={event} eventFull={eventFull} canManage={Boolean(permissions["registrations.manual"])} eventRegistrationActive={eventRegistrationActive} />}
      {data.tab !== "overview" && <ManualAdd eventId={id} event={event} eventFull={eventFull} canManage={false} eventRegistrationActive={eventRegistrationActive} />}
    </div>
  );
}

type OperationRowShape = AdminRegistrationOperationRow;
type CancellationRequestShape = AdminCancellationRequest;
type AuditShape = NonNullable<AdminEventOperations["audit"]>[number];

function Overview({ eventId, event, summary, permissions, canViewFinance, attention, waitlist, financeDisclaimer }: {
  eventId: string;
  event: AdminEventOperations["event"];
  summary: EventFinanceSummary;
  permissions: Record<string, boolean>;
  canViewFinance: boolean;
  attention: OperationRowShape[];
  waitlist: { waiting: number; offered: number; reserved: number };
  financeDisclaimer?: string;
}) {
  const [resolution, setResolution] = useState<ResolutionState | null>(null);
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const run = (row: OperationRowShape, action: string) => {
    const body = new FormData();
    body.set("intent", "command");
    body.set("command", action);
    body.set("action", action);
    body.set("registrationId", row.id);
    fetcher.submit(body, { method: "post" });
  };

  return (
    <div className="space-y-6">
      <div className={`grid gap-4 sm:grid-cols-2 ${canViewFinance ? "xl:grid-cols-4" : "xl:grid-cols-1"}`}>
        <OpsMetric label="Active seats" value={Number(summary.active ?? 0)} detail={`${summary.confirmed ?? 0} confirmed · ${summary.pending ?? 0} pending${waitlist.reserved ? ` · ${waitlist.reserved} waitlist reserved` : ""}`} icon={Users} />
        {canViewFinance && <>
          <OpsMetric label="Recorded collected" value={money(Number(summary.paidAmount ?? 0))} detail={`${summary.paidCount ?? 0} paid records`} icon={Banknote} />
          <OpsMetric label="Manual confirmations" value={money(Number(summary.manualPaidAmount ?? 0))} detail={`${summary.manualPaidCount ?? 0} admin-confirmed`} icon={BadgeCheck} />
          <OpsMetric label="Needs attention" value={attention.length} detail={`${summary.cancelledPaidCount ?? 0} paid + cancelled`} icon={AlertTriangle} />
        </>}
      </div>

      {fetcher.data?.error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{fetcher.data.error}</p>}

      <div className={`grid gap-6 ${canViewFinance ? "xl:grid-cols-[1.4fr_0.8fr]" : ""}`}>
        {canViewFinance && (
          <Card>
            <CardContent className="p-6">
              <PanelHeader eyebrow="Attention queue" title="What needs an organizer" description="Financial or registration states that should not disappear inside a generic list." />
              <div className="mt-5 space-y-2">
                {attention.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">No unresolved registration or payment states.</div>
                ) : attention.slice(0, 8).map((row) => (
                  <OperationRow key={row.id} row={row} permissions={permissions} canViewFinance={canViewFinance} compact pending={fetcher.state !== "idle"} sessionAttendanceActive={false} eventCheckInActive eventRegistrationActive onAction={(action, title) => setResolution({ row, action, title })} onImmediate={(action) => run(row, action)} />
                ))}
              </div>
            </CardContent>
          </Card>
        )}
        <Card>
          <CardContent className="p-6">
            <PanelHeader eyebrow="Controls" title="Event operations" description="Safe recovery actions, all server-side." />
            <div className="mt-5 grid gap-3">
              {permissions["registrations.view"] && <Button variant="outline" className="justify-start gap-3" asChild><Link to={`/admin/events/${eventId}?tab=attendees`}><ClipboardList className="h-4 w-4" />Open attendee register</Link></Button>}
              {(permissions["events.edit"] || permissions["checkin.manage"]) && <Button variant="outline" className="justify-start gap-3" asChild><Link to={`/admin/events/${eventId}?tab=attendance`}><UserCheck className="h-4 w-4" />Open attendance console</Link></Button>}
              {canViewFinance && <Button variant="outline" className="justify-start gap-3" asChild><Link to={`/admin/events/${eventId}?tab=payments`}><WalletCards className="h-4 w-4" />Open payment desk</Link></Button>}
              <Button variant="outline" className="justify-start gap-3" asChild><a href={`/admin/events/registrations.csv?event=${eventId}`} download><Download className="h-4 w-4" />Export registrations CSV</a></Button>
              <RecomputeButton eventId={eventId} />
            </div>
            {canViewFinance && <p className="mt-5 rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">{financeDisclaimer ?? "Recorded collections are an application ledger, not a live bank balance."}</p>}
          </CardContent>
        </Card>
      </div>

      <WorkflowPanel eventId={eventId} event={event} permissions={permissions} />
      <CancelEvent title={String(event.title ?? "")} canCancel={Boolean(permissions["events.cancel"]) && String(event.status) !== "cancelled"} />

      <ResolutionDialog key={resolution ? `${resolution.row.id}:${resolution.action}` : ""} state={resolution} onClose={() => setResolution(null)} pending={fetcher.state !== "idle"} onSubmit={(input) => {
        if (!resolution) return;
        const body = new FormData();
        body.set("intent", "command");
        body.set("registrationId", resolution.row.id);
        body.set("action", resolution.action);
        if (input.note) body.set("commandNote", input.note);
        if (input.reference) body.set("reference", input.reference);
        if (input.amountPaise) body.set("amountPaise", String(input.amountPaise));
        if (input.capacityOverride) body.set("capacityOverride", "1");
        if (resolution.action === "approve-review-refund") body.set("expectedRefundedPaise", String(Math.round((resolution.row.refundedAmount ?? 0) * 100)));
        if (input.expectedRefundId) body.set("expectedRefundId", input.expectedRefundId);
        fetcher.submit(body, { method: "post" });
        setResolution(null);
      }} />
    </div>
  );
}

function RecomputeButton({ eventId: _eventId }: { eventId: string }) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  return (
    <fetcher.Form method="post">
      <input type="hidden" name="intent" value="recompute" />
      <Button type="submit" variant="outline" className="w-full justify-start gap-3" disabled={fetcher.state !== "idle"}>
        <RefreshCw className="h-4 w-4" />{fetcher.state !== "idle" ? "Reconciling…" : "Recompute counters"}
      </Button>
      {fetcher.data?.error && <p className="mt-2 text-xs text-destructive">{fetcher.data.error}</p>}
    </fetcher.Form>
  );
}

function WorkflowPanel({ eventId, event, permissions }: { eventId: string; event: AdminEventOperations["event"]; permissions: Record<string, boolean> }) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const canView = Boolean(permissions["events.edit"] || permissions["events.publish"] || permissions["events.cancel"] || permissions["events.archive"] || permissions["events.complete"]);
  if (!canView) return null;
  return (
    <div>
      <input type="hidden" value={eventId} readOnly />
      <EventWorkflowPanel
        event={event}
        permissions={permissions}
        pending={fetcher.state !== "idle"}
        onAction={(action) => {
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

function CancelEvent({ title, canCancel }: { title: string; canCancel: boolean }) {
  const fetcher = useFetcher<{ ok: boolean; error?: string; manualRefundRequired?: number }>();
  const [open, setOpen] = useState(false);
  if (!canCancel) return null;
  return (
    <>
      <Button variant="destructive" size="sm" className="gap-2" onClick={() => setOpen(true)}><XCircle className="h-4 w-4" />Cancel event</Button>
      <EventCancelDialog open={open} onOpenChange={setOpen} eventTitle={title} pending={fetcher.state !== "idle"} onConfirm={() => {
        const body = new FormData();
        body.set("intent", "cancel");
        fetcher.submit(body, { method: "post" });
        setOpen(false);
      }} />
      {fetcher.data?.error && <p className="mt-2 text-xs text-destructive">{fetcher.data.error}</p>}
    </>
  );
}

function CloseoutTab({ closeout, canArchive }: { closeout: EventCloseoutSummary; canArchive: boolean }) {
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

function AttendeesTab({ eventId, page, filters, eventStatus, sessionAttendanceActive }: { eventId: string; page: Awaited<ReturnType<typeof listRegistrations>>; filters: { q: string; status: string; payment: string; page: number }; eventStatus: string; sessionAttendanceActive: boolean }) {
  const [, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(filters.q);
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();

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

  const command = (registrationId: string, action: string) => {
    const body = new FormData();
    body.set("intent", "command");
    body.set("registrationId", registrationId);
    body.set("action", action);
    fetcher.submit(body, { method: "post" });
  };

  return (
    <Card>
      <CardContent className="p-6">
        <PanelHeader eyebrow="Attendee register" title="Everyone attached to this event" description="Search, filter and act. Payment and refund decisions live in the Payments tab." />
        <div className="mt-5 grid gap-3 md:grid-cols-[1fr_170px_170px]">
          <SearchField label="Search event registrations" value={query} onChange={(value) => { setQuery(value); update({ q: value, page: 1 }); }} placeholder="Search name, email, phone or ticket" />
          <Select value={filters.status || "all"} onValueChange={(value) => update({ status: value, page: 1 })}>
            <SelectTrigger aria-label="Filter by registration state"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All registration states</SelectItem>
              <SelectItem value="confirmed">Confirmed</SelectItem><SelectItem value="pending">Pending</SelectItem><SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filters.payment || "all"} onValueChange={(value) => update({ payment: value, page: 1 })}>
            <SelectTrigger aria-label="Filter by payment state"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All payment states</SelectItem><SelectItem value="paid">Paid</SelectItem><SelectItem value="pending">Pending</SelectItem><SelectItem value="failed">Failed</SelectItem><SelectItem value="not_required">Not required</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {fetcher.data?.error && <p role="alert" className="mt-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{fetcher.data.error}</p>}
        <div className="mt-5 space-y-2">
          {page.registrations.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-4 py-12 text-center text-sm text-muted-foreground">No registrations match these filters.</div>
          ) : page.registrations.map((row) => (
            <div key={row.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border px-4 py-3">
              <div className="min-w-0 flex-1">
                <Link to={`/admin/events/${eventId}?tab=attendees&registration=${row.id}`} className="truncate text-sm font-semibold hover:underline">{row.userName || "Unnamed attendee"}</Link>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">{row.userEmail || "No email"} · {formatDateTime(row.createdAt || row.registrationDate)}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <StatusBadge status={row.registrationStatus} kind="registration" />
                {row.paymentStatus && <StatusBadge status={row.paymentStatus} kind="payment" />}
              </div>
              <div className="flex gap-1">
                {!sessionAttendanceActive && !row.checkedIn && row.registrationStatus === "confirmed" && (
                  <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => command(row.id, "check-in")}>Check in</Button>
                )}
                {row.registrationStatus !== "cancelled" && (
                  <Button type="button" variant="destructive" size="sm" className="h-8 text-xs" onClick={() => command(row.id, "cancel")}>Cancel</Button>
                )}
                <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" asChild>
                  <Link to={`/admin/events/${eventId}?tab=attendees&registration=${row.id}`}>Details</Link>
                </Button>
              </div>
            </div>
          ))}
        </div>
        {page.total > page.perPage && (
          <div className="mt-4 flex items-center justify-between border-t border-border pt-4">
            <span className="text-xs text-muted-foreground">Page {page.page} · {page.total} registrations</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page.page <= 1} onClick={() => update({ page: page.page - 1 })}>Previous</Button>
              <Button size="sm" variant="outline" disabled={!page.hasMore} onClick={() => update({ page: page.page + 1 })}>Next</Button>
            </div>
          </div>
        )}
        {eventStatus === "cancelled" && <p className="mt-4 text-xs text-muted-foreground">This event is cancelled; registrations are historical.</p>}
      </CardContent>
    </Card>
  );
}

function PaymentsTab({ eventId, summary, attention, requests, canManage, permissions }: {
  eventId: string;
  summary: EventFinanceSummary;
  attention: OperationRowShape[];
  requests: CancellationRequestShape[];
  canManage: boolean;
  sessionAttendanceActive: boolean;
  eventCheckInActive: boolean;
  eventRegistrationActive: boolean;
  permissions: Record<string, boolean>;
}) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const [resolution, setResolution] = useState<ResolutionState | null>(null);
  const [decision, setDecision] = useState<CancellationDecisionState | null>(null);
  const providers = summary.providers ?? {};

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <OpsMetric label="Collected" value={money(Number(summary.paidAmount ?? 0))} detail={`${summary.paidCount ?? 0} paid records`} icon={Banknote} />
        <OpsMetric label="Provider confirmed" value={money(Number(summary.providerPaidAmount ?? 0))} detail={`${summary.providerPaidCount ?? 0} online/provider`} icon={CheckCircle2} />
        <OpsMetric label="Manual confirmed" value={money(Number(summary.manualPaidAmount ?? 0))} detail={`${summary.manualPaidCount ?? 0} admin overrides`} icon={BadgeCheck} />
        <OpsMetric label="Pending" value={money(Number(summary.pendingPaymentAmount ?? 0))} detail={`${summary.pendingPaymentCount ?? 0} awaiting payment`} icon={History} />
      </div>

      <Card>
        <CardContent className="p-6">
          <PanelHeader eyebrow="Attendee refund requests" title="Decide requests before moving money" description="Accepting records finance intent only. The registration stays valid until the payment rail confirms or records the refund." />
          <div className="mt-5 space-y-3">
            {requests.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">No active attendee refund requests.</div>
            ) : requests.map((item) => {
              const row = item.registration;
              const request = item.request;
              const accepted = request.status === "accepted";
              return (
                <div key={request.id} className={`rounded-xl border p-4 ${accepted ? "border-emerald-500/25 bg-emerald-500/5" : "border-amber-500/25 bg-amber-500/5"}`}>
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-2 py-1 text-xs font-semibold uppercase tracking-wider ${accepted ? "bg-emerald-500/10 text-emerald-700" : "bg-amber-500/10 text-amber-700"}`}>{accepted ? "Approved · awaiting repayment" : "Needs decision"}</span>
                        {row && <ProviderPill provider={row.provider ?? "unknown"} />}
                        <span className="text-xs text-muted-foreground">Requested {formatDateTime(request.requestedAt)}</span>
                      </div>
                      <p className="mt-3 text-sm font-semibold">{row?.userName || "Attendee"}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{row?.userEmail || "Registration record unavailable"}{row?.amount !== undefined ? ` · ${money(row.amount)}` : ""}</p>
                      {request.reason && <p className="mt-3 max-w-2xl text-sm leading-6 text-foreground/75"><strong>Reason:</strong> {request.reason}</p>}
                    </div>
                    {canManage && row && (
                      <div className="flex shrink-0 flex-wrap gap-2">
                        {!accepted ? (
                          <>
                            <Button size="sm" onClick={() => setDecision({ item, action: "accept" } as CancellationDecisionState)}>Accept</Button>
                            <Button variant="outline" size="sm" onClick={() => setDecision({ item, action: "decline" } as CancellationDecisionState)}>Decline</Button>
                          </>
                        ) : (
                          <RefundActions row={row} disabled={fetcher.state !== "idle"} onAction={(action, title) => setResolution({ row, action, title })} />
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-6">
          <PanelHeader eyebrow="Payment exceptions" title="Resolve money that does not fit the happy path" description="Paid-but-cancelled, manual review and pending-payment records stay visible until resolved." />
          <div className="mt-5 space-y-2">
            {attention.filter((row) => (row.amount ?? 0) > 0).length === 0 ? (
              <div className="rounded-xl border border-dashed border-border px-4 py-12 text-center text-sm text-muted-foreground">No payment exceptions.</div>
            ) : attention.filter((row) => (row.amount ?? 0) > 0).map((row) => (
              <OperationRow key={row.id} row={row} permissions={permissions} canViewFinance pending={fetcher.state !== "idle"} sessionAttendanceActive={false} eventCheckInActive eventRegistrationActive onAction={(action, title) => setResolution({ row, action, title })} onImmediate={(action) => {
                const body = new FormData();
                body.set("intent", "command");
                body.set("registrationId", row.id);
                body.set("action", action);
                fetcher.submit(body, { method: "post" });
              }} />
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-6">
          <PanelHeader eyebrow="Breakdown" title="By payment rail" description="Recorded registration amounts, not a live bank balance." />
          <div className="mt-5 grid gap-3 md:grid-cols-3">
            {Object.keys(providers).length === 0 ? <p className="text-sm text-muted-foreground">No payment records yet.</p> : Object.entries(providers).map(([provider, values]) => (
              <div key={provider} className="rounded-xl border border-border bg-muted/20 p-4">
                <ProviderPill provider={provider} />
                <p className="mt-3 font-mono text-xl font-semibold tabular-nums">{money(values.amount)}</p>
                <p className="mt-1 text-xs text-muted-foreground">{values.paidCount} paid · {values.count} total records</p>
              </div>
            ))}
          </div>
          <p className="mt-5 rounded-xl border border-border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">Recorded collections are an application ledger, not a live bank balance. Refunds are recognised only when the payment rail confirms them.</p>
        </CardContent>
      </Card>

      <input type="hidden" name="eventId" value={eventId} />
      <ResolutionDialog key={resolution ? `${resolution.row.id}:${resolution.action}` : ""} state={resolution} onClose={() => setResolution(null)} pending={fetcher.state !== "idle"} onSubmit={(input) => {
        if (!resolution) return;
        const body = new FormData();
        body.set("intent", "command");
        body.set("registrationId", resolution.row.id);
        body.set("action", resolution.action);
        if (input.note) body.set("commandNote", input.note);
        if (input.reference) body.set("reference", input.reference);
        if (input.amountPaise) body.set("amountPaise", String(input.amountPaise));
        if (resolution.action === "approve-review-refund") body.set("expectedRefundedPaise", String(Math.round((resolution.row.refundedAmount ?? 0) * 100)));
        fetcher.submit(body, { method: "post" });
        setResolution(null);
      }} />
      <CancellationDecisionDialog key={decision?.item.request.id ?? ""} state={decision} onClose={() => setDecision(null)} pending={fetcher.state !== "idle"} onSubmit={(note, amountPaise) => {
        if (!decision) return;
        const body = new FormData();
        body.set("intent", "cancellation-decision");
        body.set("requestId", decision.item.request.id);
        body.set("decision", decision.action);
        body.set("note", note);
        if (amountPaise) body.set("amountPaise", String(amountPaise));
        fetcher.submit(body, { method: "post" });
        setDecision(null);
      }} />
    </div>
  );
}

function CouponsTab({ eventId, coupons, canManage }: { eventId: string; coupons: NonNullable<AdminEventOperations["coupons"]>; canManage: boolean }) {
  return (
    <Card>
      <CardContent className="p-6">
        <PanelHeader eyebrow="Coupons" title="Discount controls" description="Coupon creation and editing stays in Event Settings; usage is derived from active registrations."
          actions={canManage ? <Button variant="outline" size="sm" asChild><Link to={`/admin/events/${eventId}?tab=settings`}>Manage coupons</Link></Button> : undefined} />
        <div className="mt-5 overflow-hidden rounded-xl border border-border">
          {coupons.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-muted-foreground">No coupons configured for this event.</div>
          ) : coupons.map((coupon) => (
            <div key={coupon.id} className="grid gap-3 border-b border-border px-4 py-3 last:border-b-0 md:grid-cols-[1fr_120px_140px_130px] md:items-center">
              <div><p className="font-mono text-sm font-semibold">{coupon.code}</p><p className="mt-0.5 text-xs text-muted-foreground">{coupon.discountPercent}% off</p></div>
              <div className="text-sm">{coupon.usedCount}{coupon.maxUses > 0 ? `/${coupon.maxUses}` : ""}</div>
              <div className="text-xs text-muted-foreground">{coupon.expiresAt ? formatDateTime(coupon.expiresAt) : "No expiry"}</div>
              <div className="md:text-right"><StatusBadge status={coupon.isActive ? "active" : "inactive"} /></div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function ActivityTab({ audit }: { audit: AuditShape[] }) {
  return (
    <Card>
      <CardContent className="p-6">
        <PanelHeader eyebrow="Audit trail" title="Manual operations" description="Admin actions are stored separately from provider and payment truth." />
        <div className="mt-5 space-y-2">
          {audit.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-4 py-12 text-center text-sm text-muted-foreground">No manual audit entries yet.</div>
          ) : audit.map((entry) => (
            <div key={entry.id} className="flex gap-3 rounded-xl border border-border p-4">
              <div className="mt-0.5 rounded-lg bg-muted p-2"><History className="h-4 w-4 text-muted-foreground" /></div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <p className="text-sm font-semibold">{entry.action.replaceAll("_", " ")}</p>
                  <span className="text-xs text-muted-foreground">{formatDateTime(entry.created)}</span>
                </div>
                {entry.note && <p className="mt-1 text-sm text-muted-foreground">{entry.note}</p>}
                <p className="mt-1 font-mono text-xs text-muted-foreground">actor {entry.actor || "system"}{entry.registration ? ` · registration ${entry.registration}` : ""}</p>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/** Manual registration is a command, available from the overview. */
function ManualAdd({ eventId, event, eventFull, canManage, eventRegistrationActive }: { eventId: string; event: AdminEventOperations["event"]; eventFull: boolean; canManage: boolean; eventRegistrationActive: boolean }) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const [open, setOpen] = useState(false);
  if (!canManage || !eventRegistrationActive) return null;
  return (
    <>
      <Button size="sm" className="fixed bottom-6 right-6 z-40 gap-2 shadow-lg" onClick={() => setOpen(true)}><Plus className="h-4 w-4" />Add attendee</Button>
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
          body.set("payload", JSON.stringify({
            name: form.name.trim(),
            email: form.email.trim(),
            phone: form.phone.trim() || undefined,
            formResponses: { programmeCode: form.programmeCode, branch: form.branch.trim(), semester: form.semester },
            paymentMode: form.paymentMode,
            paymentReference: form.paymentReference.trim() || undefined,
            amountOverride: form.amountOverride === "" ? undefined : Number(form.amountOverride),
            capacityOverride: form.capacityOverride,
            note: form.note.trim() || undefined,
          }));
          fetcher.submit(body, { method: "post" });
          setOpen(false);
        }}
      />
      <input type="hidden" name="eventId" value={eventId} />
      {fetcher.data?.error && <p role="alert" className="fixed bottom-24 right-6 z-40 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{fetcher.data.error}</p>}
    </>
  );
}

export const meta = () => adminMeta("Event");
