import { Disclosure } from "@/components/admin/disclosure";
/**
 * `/admin/events/:id` — one event, all of its operations.
 *
 * The workspace answers one question per tab and nothing more: the loader reads
 * the tab that was asked for, and every write is a named command on this route's
 * action. Certificates and attendance remain islands because their DOM is
 * genuinely imperative (a template canvas, a scanner) — they keep their own
 * endpoints, and the tab that hosts them is a link.
 */
import {
  RecomputeButton,
  WorkflowPanel,
  CancelEvent,
  CloseoutTab,
  ManualAdd,
} from "@/features/admin/events/workflow-actions";
import { AttendeesTab } from "@/features/admin/events/attendees-tab";
import { PaymentsTab } from "@/features/admin/events/payments-tab";
import { CouponsTab, ActivityTab } from "@/features/admin/events/event-records";
import { Link, redirect, useLoaderData, useParams, useSearchParams } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { lazy, Suspense } from "react";
import { ArrowUpRight, CheckCircle2, ScanLine } from "lucide-react";

import { RouteSkeleton } from "@/components/admin/route-skeleton";
import { EventForm } from "@/features/admin/events/event-form";
import { loadRegistrationDetail } from "@/server/admin/registration-detail.server";
import { canRegisterForEvent, isPastEvent } from "@/lib/event-lifecycle";
import { EventTeamPanel } from "@/features/admin/events/event-team-panel";
import { money } from "@/features/admin/events/event-operations-components";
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
import { getEdition } from "@/server/festival/edition.server";
import { getEventForEditor } from "@/server/admin/events";
import { getPrivateDetails } from "@/server/registration/attendee-surfaces";
import type { Coupon } from "@/types";
import type {
  AdminCancellationRequest,
  AdminEventOperations,
  AdminRegistrationOperationRow,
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
    let tabs = (
      [
        "overview",
        "attendees",
        "attendance",
        "payments",
        "certificates",
        "closeout",
        "team",
        "activity",
        "coupons",
        "settings",
      ] as Tab[]
    ).filter((tab) => allowed.includes(tab));
    const edition=await getEdition(eventId);
    const festival=edition?.id==="infinia-3" && edition.selection==="required";
    if(festival) tabs=tabs.filter(t=>t!=="coupons");
    const requested = url.searchParams.get("tab");
    const showFinance = Boolean(
      operations.event.price ||
      operations.summary.paidCount ||
      operations.attention?.length ||
      operations.cancellationRequests?.length ||
      operations.coupons?.length,
    );
    if (!operations.event.price && !operations.coupons?.length) tabs = tabs.filter(t=>t!=="coupons");
    const registration = url.searchParams.get("registration");
    // `?registration=` now opens the shared inline detail over the Attendees
    // tab below (it previously redirected to the standalone page, losing the
    // operator's place). The standalone URL still works for deep links.
    const tab: Tab = tabs.includes(requested as Tab)
      ? (requested as Tab)
      : "overview";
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
      if (registration)
        extra.detail = await loadRegistrationDetail(
          actor,
          workspace,
          registration,
        );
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
        coupons: (operations.coupons ?? []).map((coupon) => ({
          ...coupon,
          event: eventId,
        })),
        privateDetails,
        societies: societies.filter(
          (s) =>
            s.id === editor.societyId ||
            workspace.branchCapabilities.includes("events.edit") ||
            workspace.assignments.some(
              (a) =>
                a.scopeType === "society" &&
                a.societyId === s.id &&
                a.capabilities.includes("events.edit"),
            ),
        ),
      };
    }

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
    return {
      festival,
      showFinance,
      mail: actor.role === "admin",
      event: operations,
      flagged,
      requests,
      tabs: tabs.filter(
        (t) =>
          showFinance ||
          t === requested ||
          !["payments", "coupons"].includes(t),
      ),
      tab,
      now: Date.now(),
      stageInfo,
      ...extra,
    };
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
  const canViewFinance = Boolean(
    permissions["finance.view"] || permissions["finance.manage"],
  );
  const closeout = operations.closeout;
  const waitlist = operations.waitlist ?? {
    waiting: 0,
    offered: 0,
    reserved: 0,
  };
  const attendance = operations.attendance;
  const attention: AdminRegistrationOperationRow[] = canViewFinance
    ? (operations.attention ?? [])
    : [];
  const cancellationRequests: AdminCancellationRequest[] = canViewFinance
    ? (operations.cancellationRequests ?? [])
    : [];
  const coupons = operations.coupons ?? [];
  const audit = operations.audit ?? [];
  const sessionAttendanceActive = attendance?.mode === "sessions";
  const eventStatus = String(event.status ?? "");
  const eventCheckInActive =
    eventStatus === "published" && Boolean(event.checkInEnabled);
  const eventRegistrationActive =
    eventStatus !== "cancelled" && !event.isArchived;
  const maxCapacity = Number(event.maxCapacity ?? 0);
  const activeSeats = Number(summary.active ?? 0);
  const capacityPct =
    maxCapacity > 0
      ? Math.min(100, Math.round((activeSeats / maxCapacity) * 100))
      : 0;
  const eventFull = maxCapacity > 0 && activeSeats >= maxCapacity;

  const past = isPastEvent(event, data.now) || event.status === "completed";
  const live =
    event.status === "published" && !past && Date.parse(event.date) <= data.now;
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
              {data.tab !== "overview" && (
                <span className="text-muted-foreground"> / {stage}</span>
              )}
              <h1 className="my-1">{event.title}</h1>
              <small>
                {formatDateTime(event.date)} · {event.venue || "Venue pending"}
              </small>
            </div>
            {event.status === "published" && (
              <Link
                className="flex gap-2 items-center"
                to={data.festival?"/infinia":`/events/${event.slug}`}
              >
                Public page <ArrowUpRight size={16} />
              </Link>
            )}
          </div>
          <nav className="tabs" aria-label="Event tools">
            {data.festival&&data.mail&&<Link className="event-mail" to="/admin/infinia">INFINIA controls <ArrowUpRight size={14}/></Link>}
            {data.tabs.map((tab) => (
              <button
                key={tab}
                onClick={() => setTab(tab)}
                aria-current={data.tab === tab ? "page" : undefined}
              >
                {TABS.find((t) => t.id === tab)?.label}
                {tab === "closeout" && closeout?.blockers.length
                  ? ` (${closeout.blockers.length})`
                  : ""}
              </button>
            ))}
            {data.mail && (
              <Link className="event-mail" to={`/admin/mail?event=${id}`}>
                Mail <ArrowUpRight size={14} />
              </Link>
            )}
          </nav>
        </>
      )}
      {data.tab === "overview" && (
        <section className="ev-overview" aria-label="Event stage and counts">
          {stage !== "Cancelled" && (
            <ol
              className="ev-stepper"
              aria-label="Event stage, derived from event data"
            >
              {data.stageInfo.stages.map((s) => (
                <li
                  key={s.label}
                  className={`ev-step is-${s.state}`}
                  aria-current={s.state === "now" ? "step" : undefined}
                  aria-label={`${s.label}${s.state === "done" ? ", completed" : s.state === "now" ? ", current stage" : ""}`}
                >
                  <b>
                    <span className="ev-step-mark" aria-hidden="true">
                      {s.state === "done" ? (
                        <CheckCircle2 size={14} />
                      ) : s.state === "now" ? (
                        <span className="ev-step-dot" />
                      ) : null}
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
                  <dd>
                    {Math.max(
                      0,
                      Number(summary.confirmed ?? 0) -
                        Number(summary.checkedIn ?? 0),
                    )}
                  </dd>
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
                {canViewFinance && data.showFinance && (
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
              <Link
                className="lead ev-next-action"
                to={`/admin/check-in?event=${id}`}
              >
                <ScanLine size={17} /> Open scan desk
              </Link>
            ) : canViewFinance &&
              data.tabs.includes("payments") &&
              (data.flagged ||
                data.requests ||
                !permissions["registrations.view"]) ? (
              <button
                className="lead ev-next-action"
                onClick={() => setTab("payments")}
              >
                Review payments
              </button>
            ) : data.tabs.includes("closeout") &&
              (issued ||
                event.status === "cancelled" ||
                closeout?.blockers.length) ? (
              <button
                className="lead ev-next-action"
                onClick={() => setTab("closeout")}
              >
                Review closeout
              </button>
            ) : past && permissions["certificates.view"] ? (
              <button
                className="lead ev-next-action"
                onClick={() => setTab("certificates")}
              >
                Prepare certificates
              </button>
            ) : event.status === "draft" && permissions["events.edit"] ? (
              <Link
                className="lead ev-next-action"
                to="?tab=settings&section=preview"
              >
                Review before publishing
              </Link>
            ) : permissions["registrations.view"] ? (
              <button
                className="lead ev-next-action"
                onClick={() => setTab("attendees")}
              >
                View registrations
              </button>
            ) : null}
          </div>
          {permissions["registrations.view"] && maxCapacity > 0 && (
            <div className="ev-capacity">
              <div className="h-1.5 bg-muted rounded-full" aria-hidden="true">
                <div
                  className="h-full bg-primary rounded-full"
                  style={{ width: `${capacityPct}%` }}
                />
              </div>
              <small>
                {activeSeats} of {maxCapacity} seats active · {summary.pending}{" "}
                pending · {data.flagged} flagged
                {canViewFinance && data.showFinance
                  ? ` · ${data.requests} refund requests`
                  : ""}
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
              permissions={{
                ...permissions,
                "events.complete": past && !!permissions["events.complete"],
              }}
            />
            {permissions["events.edit"] && (
              <Disclosure className="border-t border-border py-5" label={<> Reconcile or cancel event </>}>
                <div className="mt-4 space-y-6">
                  <RecomputeButton />
                  <CancelEvent
                    title={event.title}
                    canCancel={
                      Boolean(permissions["events.cancel"]) &&
                      event.status !== "cancelled"
                    }
                  />
                </div>
              </Disclosure>
            )}
          </>
        )}
        {data.tab === "closeout" && closeout && (
          <CloseoutTab
            closeout={closeout}
            canArchive={Boolean(permissions["events.archive"])}
          />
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
          <CouponsTab
            eventId={id}
            coupons={coupons}
            canManage={Boolean(permissions["events.edit"])}
          />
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
            canManage={Boolean(permissions["assignments.manage"])}
          />
        )}
        {data.tab === "activity" && <ActivityTab audit={audit} />}
        {data.tab === "settings" && data.editor && (
          <EventForm
            mode="edit"
            festival={data.festival}
            eventId={id}
            initial={data.editor.event}
            bannerUrl={
              data.editor.event.banner
                ? `/files/events/${id}/${data.editor.event.banner}`
                : undefined
            }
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

export const meta = () => adminMeta("Event");
