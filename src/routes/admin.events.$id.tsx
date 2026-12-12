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
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ArrowUpRight, BadgeCheck, Banknote, CheckCircle2, History, Plus, RefreshCw, ScanLine, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { RouteSkeleton } from "@/components/admin/route-skeleton";
import { EventForm } from "@/features/admin/events/event-form";
import { Register } from "@/features/admin/registrations/register";
import { RegistrationDetailDialog } from "@/features/admin/registrations/registration-detail";
import { loadRegistrationDetail } from "@/server/admin/registration-detail.server";
import { canRegisterForEvent, isPastEvent } from "@/lib/event-lifecycle";
import { PanelHeader } from "@/components/admin/panel-header";
import { SearchField } from "@/components/admin/search-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EventCancelDialog } from "@/components/admin/event-cancel-dialog";
import { EventTeamPanel } from "@/features/admin/events/event-team-panel";
import { EventWorkflowPanel } from "@/features/admin/events/event-workflow-panel";
import { EventCloseoutPanel } from "@/features/admin/events/event-closeout-panel";
import {
  CancellationDecisionDialog,
  type CancellationDecisionState,
  ManualRegistrationDialog,
  type ManualFormState,
  OperationRow,
  OpsMetric,
  ProviderPill,
  RefundActions,
  ResolutionDialog,
  type ResolutionState,
  money,
} from "@/features/admin/events/event-operations-components";
import { formatDateTime } from "@/lib/dates";
import { adminMeta } from "@/lib/admin-meta";
import { AppError } from "@/server/http/errors";
import { requireWorkspace, withAppErrors } from "@/server/admin/guard";
import {
  createManualRegistration,
  decideCancellationRequest,
  getEventOperations,
  runRegistrationCommand,
} from "@/server/admin/operations";
import { cancelEvent, recomputeEvent, archiveEvent, listRegistrations } from "@/server/admin/service";
import { runEventWorkflow } from "@/server/workspace/service";
import { saveEventFromEditor } from "@/server/admin/events";
import { getEventForEditor } from "@/server/admin/events";
import { getPrivateDetails } from "@/server/registration/attendee-surfaces";
import type { Coupon } from "@/types";
import type {
  AdminCancellationRequest,
  AdminEventOperations,
  AdminRegistrationOperationRow,
  EventCloseoutSummary,
  EventFinanceSummary,
} from "@/server/admin/operations-types";
import { parseEventPrivateDetails, parseEventSavePayload } from "@/server/admin/boundary-schemas";
import { listSocietyOptions } from "@/server/admin/directory";

// Split the certificate studio and scanner. The controlled event editor needs
// to hydrate in the same commit as its route to preserve the first edit.
const CertificateTemplatePanel = lazy(() =>
  import("@/features/admin/events/certificate-template-panel").then((m) => ({
    default: m.CertificateTemplatePanel,
  })),
);
const AttendanceSessionPanel = lazy(() =>
  import("@/features/admin/events/attendance-session-panel").then((m) => ({ default: m.AttendanceSessionPanel })),
);
const tabPanelFallback = <RouteSkeleton />;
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

/**
 * Derived 7-stage lifecycle for the event workspace. Computed in the loader
 * from the event row + registration summary + closeout progress — no stored
 * stage column. Per-stage derivation:
 * - Draft: always the starting point; current while status is "draft".
 * - Published: reached once status is published/completed/cancelled (the
 *   event has left draft and its public page exists).
 * - Registration open: reached when published and (registrations are open
 *   right now via canRegisterForEvent, or anyone has registered/checked in,
 *   or the event is past — it must have been open to get here).
 * - Live: reached when the start time has passed, or anyone has checked in.
 * - Attended: reached only when the event is past/completed AND at least one
 *   check-in is recorded. Past with zero check-ins leaves Attended as the
 *   current stage ("no attendance recorded yet") — the explicit rule that
 *   separates Live from Attended so a finished event with no scans is never
 *   silently marked attended.
 * - Certificated: reached when closeout reports at least one issued
 *   certificate.
 * - Closed: reached when the event is archived (is_deleted).
 * The current stage is the highest reached stage (or Attended in the
 * past-with-no-check-ins case above); earlier stages render complete.
 */
function deriveStageInfo(args: {
  event: AdminEventOperations["event"];
  summary: AdminEventOperations["summary"];
  closeout: AdminEventOperations["closeout"];
  waitlistWaiting: number;
  now: number;
}) {
  const { event, summary, closeout, waitlistWaiting, now } = args;
  const status = String(event.status ?? "");
  const published = status === "published" || status === "completed" || status === "cancelled";
  const past = isPastEvent(event, now) || status === "completed";
  const startMs = Date.parse(String(event.date ?? ""));
  const started = Number.isFinite(startMs) && startMs <= now;
  const checkedIn = Number(summary.checkedIn ?? 0);
  const confirmed = Number(summary.confirmed ?? 0);
  const active = Number(summary.active ?? 0);
  const issued = Number(closeout?.certificateProgress.issuedCertificateCount ?? 0);
  const registrationOpenNow = canRegisterForEvent(event, now);
  const reached = [
    true,
    published,
    published && (registrationOpenNow || active > 0 || confirmed > 0 || checkedIn > 0 || past),
    published && (started || checkedIn > 0),
    past && checkedIn > 0,
    issued > 0,
    Boolean(event.isArchived),
  ];
  let current = reached.reduce((acc, ok, i) => (ok ? i : acc), 0);
  if (past && checkedIn === 0 && !event.isArchived) current = 4; // Attended, awaiting recording
  if (status === "draft") current = 0;
  const labels = ["Draft", "Published", "Registration open", "Live", "Attended", "Certificated", "Closed"];
  const details = [
    status === "draft" ? "Not yet public" : "Created",
    published ? "Public page live" : "Not published",
    registrationOpenNow || confirmed > 0 ? `${confirmed} confirmed` : "—",
    checkedIn > 0 ? `${checkedIn} checked in` : started ? "Started" : "Not started",
    past && checkedIn === 0 ? "No attendance recorded" : checkedIn > 0 ? `${checkedIn} attended` : "—",
    issued > 0 ? `${issued} issued` : "—",
    event.isArchived ? "Archived" : "—",
  ];
  void waitlistWaiting;
  return {
    current,
    stages: labels.map((label, i) => ({
      label,
      detail: details[i]!,
      state: i < current ? "done" : i === current ? "now" : "todo",
    })),
  };
}

export const loader = ({ request, params }: LoaderFunctionArgs) =>
  withAppErrors(async () => {
    const { actor, workspace } = await requireWorkspace(request, "events.view");
    const eventId = params.id ?? "";
    const url = new URL(request.url);

    let operations;
    try {
      operations = await getEventOperations(actor, eventId);
    } catch (error) {
      if (error instanceof AppError && error.status === 404)
        throw new Response("Event not found", { status: 404 });
      throw error;
    }

    const permissions = operations.permissions;
    const closeout = operations.closeout;
    const allowed = allowedTabs(permissions, Boolean(closeout?.applicable));
    const tabs = (
      [
        "overview",
        "settings",
        "team",
        "coupons",
        "attendees",
        "attendance",
        "payments",
        "certificates",
        "closeout",
        "activity",
      ] as Tab[]
    ).filter((tab) => allowed.includes(tab));
    const requested = url.searchParams.get("tab");
    const registration = url.searchParams.get("registration");
    // `?registration=` now opens the shared inline detail over the Attendees
    // tab below (it previously redirected to the standalone page, losing the
    // operator's place). The standalone URL still works for deep links.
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
      editor?: {
        event: NonNullable<Awaited<ReturnType<typeof getEventForEditor>>>;
        coupons: Coupon[];
        privateDetails: Awaited<ReturnType<typeof getPrivateDetails>>;
        societies: Awaited<ReturnType<typeof listSocietyOptions>>;
      };
      filters?: { q: string; status: string; payment: string; page: number };
      registration?: string;
      detail?: Awaited<ReturnType<typeof loadRegistrationDetail>>;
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
      if (registration) extra.detail = await loadRegistrationDetail(actor, workspace, registration);
    }

    if (tab === "settings") {
      const editor = await getEventForEditor(eventId);
      if (!editor) throw new Response("Event not found", { status: 404 });
      const [privateDetails, societies] = await Promise.all([
        getPrivateDetails(actor, eventId),
        listSocietyOptions(),
      ]);
      extra.editor = {
        event: editor,
        coupons: (operations.coupons ?? []).map((coupon) => ({ ...coupon, event: eventId })),
        privateDetails,
        societies: societies.filter(
          (s) =>
            s.id === editor.societyId ||
            workspace.branchCapabilities.includes("events.edit") ||
            workspace.assignments.some(
              (a) => a.scopeType === "society" && a.societyId === s.id && a.capabilities.includes("events.edit"),
            ),
        ),
      };
    }

    const higherScopeManager =
      workspace.branchCapabilities.includes("assignments.manage") ||
      workspace.assignments.some(
        (a) =>
          a.scopeType === "society" &&
          a.societyId === operations.event.society &&
          a.capabilities.includes("assignments.manage"),
      );
    // The overview needs counts. Only the working tab gets the underlying records.
    const flagged = operations.attention?.length ?? 0;
    const requests = operations.cancellationRequests?.length ?? 0;
    if (tab !== "payments") {
      delete operations.attention;
      delete operations.cancellationRequests;
    }
    if (tab !== "activity") delete operations.audit;
    if (tab !== "coupons") delete operations.coupons;
    const stageInfo = deriveStageInfo({
      event: operations.event,
      summary: operations.summary,
      closeout: operations.closeout,
      waitlistWaiting: operations.waitlist?.waiting ?? 0,
      now: Date.now(),
    });
    return { higherScopeManager, event: operations, flagged, requests, tabs, tab, now: Date.now(), stageInfo, ...extra };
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
          privateDetails:
            typeof privateDetails === "string"
              ? { ...parseEventPrivateDetails(JSON.parse(privateDetails)) }
              : null,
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
          expectedRefundedPaise: form.get("expectedRefundedPaise")
            ? Number(form.get("expectedRefundedPaise"))
            : undefined,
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
  const attention: AdminRegistrationOperationRow[] = canViewFinance ? (operations.attention ?? []) : [];
  const cancellationRequests: AdminCancellationRequest[] = canViewFinance
    ? (operations.cancellationRequests ?? [])
    : [];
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

  const past = isPastEvent(event, data.now) || event.status === "completed";
  const live = event.status === "published" && !past && Date.parse(event.date) <= data.now;
  const issued = closeout?.certificateProgress.issuedCertificateCount;
  const stage = event.isArchived
    ? "Archived"
    : event.status === "cancelled"
      ? "Cancelled"
      : event.status === "draft"
        ? "Draft"
        : issued
          ? "Certificates issued"
          : past
            ? summary.checkedIn
              ? "Attendance recorded"
              : "Event ended"
            : live
              ? "Live"
              : canRegisterForEvent(event, data.now)
                ? "Registration open"
                : "Published";
  const setTab = (tab: Tab) => {
    const params = new URLSearchParams();
    if (tab !== "overview") params.set("tab", tab);
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="event-work space-y-6" data-tool={data.tab}>
      {data.tab !== "settings" && (
        <>
          <div className="title-line">
            <div>
              <Link className="text-sm text-primary" to="/admin/events">
                Events
              </Link>
              {data.tab !== "overview" && <span className="text-muted-foreground"> / {stage}</span>}
              <h1 className="my-1">{event.title}</h1>
              <small>
                {formatDateTime(event.date)} · {event.venue || "Venue pending"}
              </small>
            </div>
            {event.status === "published" && (
              <Link className="flex gap-2 items-center" to={`/events/${event.slug}`}>
                Public page <ArrowUpRight size={16} />
              </Link>
            )}
          </div>
          <nav className="tabs" aria-label="Event tools">
            {data.tabs.map((tab) => (
              <button key={tab} onClick={() => setTab(tab)} aria-current={data.tab === tab ? "page" : undefined}>
                {TABS.find((t) => t.id === tab)?.label}
                {tab === "closeout" && closeout?.blockers.length ? ` (${closeout.blockers.length})` : ""}
              </button>
            ))}
          </nav>
        </>
      )}
      {data.tab === "overview" && (
        <section className="ev-overview" aria-label="Event stage and counts">
          {stage !== "Cancelled" && (
            <ol className="ev-stepper" aria-label="Event stage, derived from event data">
              {data.stageInfo.stages.map((s) => (
                <li
                  key={s.label}
                  className={`ev-step is-${s.state}`}
                  aria-current={s.state === "now" ? "step" : undefined}
                  aria-label={`${s.label}${s.state === "done" ? ", completed" : s.state === "now" ? ", current stage" : ""}`}
                >
                  <b>
                    <span className="ev-step-mark" aria-hidden="true">
                      {s.state === "done" ? <CheckCircle2 size={14} /> : s.state === "now" ? <span className="ev-step-dot" /> : null}
                    </span>
                    <span className="ev-step-label">{s.label}</span>
                  </b>
                  <small>{s.detail}</small>
                </li>
              ))}
            </ol>
          )}
          <div className="ev-counts-row">
            {permissions["registrations.view"] ? (
              <dl className="statstrip ev-counts" aria-label="Event counts">
                <div>
                  <dt>Registered</dt>
                  <dd>{summary.confirmed ?? 0}</dd>
                </div>
                <div>
                  <dt>Checked in</dt>
                  <dd>{summary.checkedIn ?? 0}</dd>
                </div>
                <div>
                  <dt>Not yet arrived</dt>
                  <dd>{Math.max(0, Number(summary.confirmed ?? 0) - Number(summary.checkedIn ?? 0))}</dd>
                </div>
                {maxCapacity > 0 && (
                  <div>
                    <dt>Seats left</dt>
                    <dd>{Math.max(0, maxCapacity - activeSeats)}</dd>
                  </div>
                )}
                <div>
                  <dt>Waitlist</dt>
                  <dd>{waitlist.waiting}</dd>
                </div>
                {canViewFinance && (
                  <div>
                    <dt>Collected</dt>
                    <dd>{money(summary.paidAmount || 0)}</dd>
                  </div>
                )}
              </dl>
            ) : (
              <span />
            )}
            {/* The single next valid action for this stage and permission set. */}
            {live && eventCheckInActive && permissions["checkin.manage"] ? (
              <Link className="lead ev-next-action" to={`/admin/check-in?event=${id}`}>
                <ScanLine size={17} /> Open scan desk
              </Link>
            ) : canViewFinance && (data.flagged || data.requests || !permissions["registrations.view"]) ? (
              <button className="lead ev-next-action" onClick={() => setTab("payments")}>
                Review payments
              </button>
            ) : data.tabs.includes("closeout") &&
              (issued || event.status === "cancelled" || closeout?.blockers.length) ? (
              <button className="lead ev-next-action" onClick={() => setTab("closeout")}>
                Review closeout
              </button>
            ) : past && permissions["certificates.view"] ? (
              <button className="lead ev-next-action" onClick={() => setTab("certificates")}>
                Prepare certificates
              </button>
            ) : event.status === "draft" && permissions["events.edit"] ? (
              <Link className="lead ev-next-action" to="?tab=settings&section=preview">
                Review before publishing
              </Link>
            ) : permissions["registrations.view"] ? (
              <button className="lead ev-next-action" onClick={() => setTab("attendees")}>
                View registrations
              </button>
            ) : null}
          </div>
          {permissions["registrations.view"] && maxCapacity > 0 && (
            <div className="ev-capacity">
              <div className="h-1.5 bg-muted rounded-full" aria-hidden="true">
                <div className="h-full bg-primary rounded-full" style={{ width: `${capacityPct}%` }} />
              </div>
              <small>
                {activeSeats} of {maxCapacity} seats active · {summary.pending} pending · {data.flagged}{" "}
                flagged{canViewFinance ? ` · ${data.requests} refund requests` : ""}
              </small>
            </div>
          )}
        </section>
      )}
      <div className="space-y-6">
        {data.tab === "attendees" && (
          <ManualAdd
            eventId={id}
            event={event}
            eventFull={eventFull}
            canManage={Boolean(permissions["registrations.manual"])}
            eventRegistrationActive={eventRegistrationActive}
          />
        )}
        {data.tab === "overview" && (
          <>
            <WorkflowPanel
              eventId={id}
              event={event}
              permissions={{ ...permissions, "events.complete": past && !!permissions["events.complete"] }}
            />
            {permissions["events.edit"] && (
              <details className="border-t border-border py-5">
                <summary className="cursor-pointer">Reconcile or cancel event</summary>
                <div className="mt-4 space-y-6">
                  <RecomputeButton eventId={id} />
                  <CancelEvent
                    title={event.title}
                    canCancel={Boolean(permissions["events.cancel"]) && event.status !== "cancelled"}
                  />
                </div>
              </details>
            )}
          </>
        )}
        {data.tab === "closeout" && closeout && (
          <CloseoutTab closeout={closeout} canArchive={Boolean(permissions["events.archive"])} />
        )}
        {data.tab === "attendees" && data.attendees && (
          <AttendeesTab
            eventId={id}
            page={data.attendees}
            filters={data.filters!}
            eventStatus={eventStatus}
            manage={!!permissions["registrations.manage"]}
            finance={canViewFinance}
            detail={data.detail ?? null}
          />
        )}
        {data.tab === "attendance" && (
          <Suspense fallback={tabPanelFallback}>
            <AttendanceSessionPanel
              eventId={id}
              eventStart={String(event.date ?? "")}
              eventEnd={String(event.endDate ?? "")}
              eventVenue={String(event.venue ?? "")}
              eventStatus={eventStatus}
              canManage={Boolean(permissions["events.edit"])}
              canCheckIn={Boolean(permissions["checkin.manage"])}
            />
          </Suspense>
        )}
        {data.tab === "payments" && (
          <PaymentsTab
            eventId={id}
            summary={summary}
            attention={attention}
            requests={cancellationRequests}
            canManage={Boolean(permissions["finance.manage"])}
            sessionAttendanceActive={sessionAttendanceActive}
            eventCheckInActive={eventCheckInActive}
            eventRegistrationActive={eventRegistrationActive}
            permissions={permissions}
          />
        )}
        {data.tab === "coupons" && (
          <CouponsTab eventId={id} coupons={coupons} canManage={Boolean(permissions["events.edit"])} />
        )}
        {data.tab === "certificates" && (
          <Suspense fallback={tabPanelFallback}>
            <CertificateTemplatePanel
              eventId={id}
              canView={Boolean(permissions["certificates.view"])}
              canManage={Boolean(permissions["certificates.manage_templates"])}
              canIssue={Boolean(permissions["certificates.issue"])}
              canSend={Boolean(permissions["certificates.send"])}
              canRevoke={Boolean(permissions["certificates.revoke"])}
            />
          </Suspense>
        )}
        {data.tab === "team" && (
          <EventTeamPanel
            eventId={id}
            higherScopeManager={data.higherScopeManager}
            canManage={Boolean(permissions["assignments.manage"])}
          />
        )}
        {data.tab === "activity" && <ActivityTab audit={audit} />}
        {data.tab === "settings" && data.editor && (
          <EventForm
            mode="edit"
            eventId={id}
            initial={data.editor.event}
            bannerUrl={data.editor.event.banner ? `/files/events/${id}/${data.editor.event.banner}` : undefined}
            societies={data.editor.societies}
            coupons={data.editor.coupons}
            privateDetails={data.editor.privateDetails}
            allowSocietyTransfer={Boolean(permissions["events.edit"])}
          />
        )}
      </div>
    </div>
  );
}

type OperationRowShape = AdminRegistrationOperationRow;
type CancellationRequestShape = AdminCancellationRequest;
type AuditShape = NonNullable<AdminEventOperations["audit"]>[number];

function RecomputeButton({ eventId: _eventId }: { eventId: string }) {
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

function WorkflowPanel({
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

function CancelEvent({ title, canCancel }: { title: string; canCancel: boolean }) {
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

function AttendeesTab({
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

function PaymentsTab({
  eventId,
  summary,
  attention,
  requests,
  canManage,
  permissions,
  sessionAttendanceActive,
  eventCheckInActive,
  eventRegistrationActive,
}: {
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
    <div className="payment-ops space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <OpsMetric
          label="Collected"
          value={money(Number(summary.paidAmount ?? 0))}
          detail={`${summary.paidCount ?? 0} paid records`}
          icon={Banknote}
        />
        <OpsMetric
          label="Provider confirmed"
          value={money(Number(summary.providerPaidAmount ?? 0))}
          detail={`${summary.providerPaidCount ?? 0} online/provider`}
          icon={CheckCircle2}
        />
        <OpsMetric
          label="Manual confirmed"
          value={money(Number(summary.manualPaidAmount ?? 0))}
          detail={`${summary.manualPaidCount ?? 0} admin overrides`}
          icon={BadgeCheck}
        />
        <OpsMetric
          label="Pending"
          value={money(Number(summary.pendingPaymentAmount ?? 0))}
          detail={`${summary.pendingPaymentCount ?? 0} awaiting payment`}
          icon={History}
        />
      </div>

      <Card>
        <CardContent className="p-6">
          <PanelHeader
            eyebrow="Attendee refund requests"
            title="Decide requests before moving money"
            description="Accepting records finance intent only. The registration stays valid until the payment rail confirms or records the refund."
          />
          <div className="mt-5 space-y-3">
            {requests.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
                No active attendee refund requests.
              </div>
            ) : (
              requests.map((item) => {
                const row = item.registration;
                const request = item.request;
                const accepted = request.status === "accepted";
                return (
                  <div
                    key={request.id}
                    className={`rounded-xl border p-4 ${accepted ? "border-success/25 bg-success/5" : "border-warning/25 bg-warning/5"}`}
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-1 text-xs font-semibold uppercase tracking-wider ${accepted ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}
                          >
                            {accepted ? "Approved · awaiting repayment" : "Needs decision"}
                          </span>
                          {row && <ProviderPill provider={row.provider ?? "unknown"} />}
                          <span className="text-xs text-muted-foreground">
                            Requested {formatDateTime(request.requestedAt)}
                          </span>
                        </div>
                        <p className="mt-3 text-sm font-semibold">{row?.userName || "Attendee"}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {row?.userEmail || "Registration record unavailable"}
                          {row?.amount !== undefined ? ` · ${money(row.amount)}` : ""}
                        </p>
                        {request.reason && (
                          <p className="mt-3 max-w-2xl text-sm leading-6 text-foreground/75">
                            <strong>Reason:</strong> {request.reason}
                          </p>
                        )}
                      </div>
                      {canManage && row && (
                        <div className="flex shrink-0 flex-wrap gap-2">
                          {!accepted ? (
                            <>
                              <Button
                                size="sm"
                                onClick={() =>
                                  setDecision({ item, action: "accept" } as CancellationDecisionState)
                                }
                              >
                                Accept
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  setDecision({ item, action: "decline" } as CancellationDecisionState)
                                }
                              >
                                Decline
                              </Button>
                            </>
                          ) : (
                            <RefundActions
                              row={row}
                              disabled={fetcher.state !== "idle"}
                              onAction={(action, title) => setResolution({ row, action, title })}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-6">
          <PanelHeader
            eyebrow="Payment exceptions"
            title="Review flagged payments"
            description="Paid-but-cancelled, manual review and pending-payment records stay visible until resolved."
          />
          <div className="mt-5 space-y-2">
            {attention.filter((row) => (row.amount ?? 0) > 0).length === 0 ? (
              <div className="rounded-xl border border-dashed border-border px-4 py-12 text-center text-sm text-muted-foreground">
                No payment exceptions.
              </div>
            ) : (
              attention
                .filter((row) => (row.amount ?? 0) > 0)
                .map((row) => (
                  <OperationRow
                    key={row.id}
                    row={row}
                    permissions={permissions}
                    canViewFinance
                    pending={fetcher.state !== "idle"}
                    sessionAttendanceActive={sessionAttendanceActive}
                    eventCheckInActive={eventCheckInActive}
                    eventRegistrationActive={eventRegistrationActive}
                    onAction={(action, title) => setResolution({ row, action, title })}
                    onImmediate={(action) => {
                      const body = new FormData();
                      body.set("intent", "command");
                      body.set("registrationId", row.id);
                      body.set("action", action);
                      fetcher.submit(body, { method: "post" });
                    }}
                  />
                ))
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-6">
          <PanelHeader
            eyebrow="Breakdown"
            title="By payment rail"
            description="Recorded registration amounts, not a live bank balance."
          />
          <div className="mt-5 grid gap-3 md:grid-cols-3">
            {Object.keys(providers).length === 0 ? (
              <p className="text-sm text-muted-foreground">No payment records yet.</p>
            ) : (
              Object.entries(providers).map(([provider, values]) => (
                <div key={provider} className="rounded-xl border border-border bg-muted/20 p-4">
                  <ProviderPill provider={provider} />
                  <p className="mt-3 font-mono text-xl font-semibold tabular-nums">{money(values.amount)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {values.paidCount} paid · {values.count} total records
                  </p>
                </div>
              ))
            )}
          </div>
          <p className="mt-5 rounded-xl border border-border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
            Recorded collections are an application ledger, not a live bank balance. Refunds are recognised only
            when the payment rail confirms them.
          </p>
        </CardContent>
      </Card>

      <input type="hidden" name="eventId" value={eventId} />
      <ResolutionDialog
        key={resolution ? `${resolution.row.id}:${resolution.action}` : ""}
        state={resolution}
        onClose={() => setResolution(null)}
        pending={fetcher.state !== "idle"}
        onSubmit={(input) => {
          if (!resolution) return;
          const body = new FormData();
          body.set("intent", "command");
          body.set("registrationId", resolution.row.id);
          body.set("action", resolution.action);
          if (input.note) body.set("commandNote", input.note);
          if (input.reference) body.set("reference", input.reference);
          if (input.amountPaise) body.set("amountPaise", String(input.amountPaise));
          if (resolution.action === "approve-review-refund")
            body.set("expectedRefundedPaise", String(Math.round((resolution.row.refundedAmount ?? 0) * 100)));
          fetcher.submit(body, { method: "post" });
          setResolution(null);
        }}
      />
      <CancellationDecisionDialog
        key={decision?.item.request.id ?? ""}
        state={decision}
        onClose={() => setDecision(null)}
        pending={fetcher.state !== "idle"}
        onSubmit={(note, amountPaise) => {
          if (!decision) return;
          const body = new FormData();
          body.set("intent", "cancellation-decision");
          body.set("requestId", decision.item.request.id);
          body.set("decision", decision.action);
          body.set("note", note);
          if (amountPaise) body.set("amountPaise", String(amountPaise));
          fetcher.submit(body, { method: "post" });
          setDecision(null);
        }}
      />
    </div>
  );
}

function CouponsTab({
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

function ActivityTab({ audit }: { audit: AuditShape[] }) {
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

/** Manual registration is a command, available from the overview. */
function ManualAdd({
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

export const meta = () => adminMeta("Event");
