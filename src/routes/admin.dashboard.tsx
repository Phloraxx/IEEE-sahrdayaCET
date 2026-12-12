import { Link, redirect, useLoaderData, type LoaderFunctionArgs } from "react-router";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  MailWarning,
  Plus,
  ScanLine,
  TriangleAlert,
} from "lucide-react";
import { adminMeta } from "@/lib/admin-meta";
import { requireWorkspace, preferredWorkspacePath } from "@/server/admin/guard";
import { workList } from "@/server/admin/dashboard";
import { destinations } from "@/lib/desk";
import { formatDateTime } from "@/lib/dates";

export const meta = () => adminMeta("Overview");
export async function loader({ request }: LoaderFunctionArgs) {
  const ctx = await requireWorkspace(request);
  const path = preferredWorkspacePath(ctx.workspace);
  if (path !== "/admin") throw redirect(path);
  const caps = ctx.workspace.capabilities;
  return {
    name: ctx.name.split(" ")[0],
    create:
      ctx.workspace.branchCapabilities.includes("events.create") ||
      ctx.workspace.assignments.some((a) => a.scopeType === "society" && a.capabilities.includes("events.create")),
    scan: caps.includes("checkin.manage"),
    links: destinations(ctx.workspace),
    ...(await workList(ctx, request.headers.get("Cookie") || "")),
  };
}
export default function Overview() {
  const { tasks, events, recent, now, name, scan, create, links, stats } = useLoaderData<typeof loader>();
  const live = events.find((e) => e.status === "published" && e.date <= now && e.check_in_enabled);
  const next = live ?? events.find((e) => e.status === "published");
  const urgent = tasks[0];
  const rest = tasks.slice(1);
  const date = (value: string, options: Intl.DateTimeFormatOptions) =>
    new Date(value).toLocaleDateString("en-IN", { ...options, timeZone: "Asia/Kolkata" });
  const notYetArrived = next ? Math.max(0, next.registered_count - (next.checked_in_count ?? 0)) : 0;

  return (
    <>
      <div className="title-line">
        <div>
          <small>{date(now, { weekday: "long", day: "numeric", month: "long" })}</small>
          <h1>Hello, {name}</h1>
        </div>
        {scan && live ? (
          <Link className="lead" to={`/admin/check-in?event=${live.id}`}>
            <ScanLine />
            Open check-in
          </Link>
        ) : create ? (
          <Link className="lead" to="/admin/events/new">
            <Plus />
            Create event
          </Link>
        ) : null}
      </div>

      {links.length === 1 ? (
        <p>Ask your branch lead to assign a society or event to start working here.</p>
      ) : (
        <>
          {/* One inline stat strip — numbers, not metric cards. */}
          <dl className="statstrip" aria-label="Today at a glance">
            <div>
              <dt>Live now</dt>
              <dd>{stats.liveNow} {stats.liveNow === 1 ? "event" : "events"}</dd>
            </div>
            <div>
              <dt>Checked in</dt>
              <dd>{stats.checkedIn}</dd>
            </div>
            <div>
              <dt>Waiting on you</dt>
              <dd>{tasks.length} {tasks.length === 1 ? "action" : "actions"}</dd>
            </div>
            <div>
              <dt>Waitlist</dt>
              <dd>{stats.waitlist} {stats.waitlist === 1 ? "person" : "people"}</dd>
            </div>
            <div>
              <dt>Drafts</dt>
              <dd>{stats.drafts}</dd>
            </div>
          </dl>

          <div className="desk-columns">
            <div className="agenda">
              {/* The single most urgent exception first, with why + next step. */}
              {urgent ? (
                <section className={`inbox ov-urgent${urgent.urgent ? " is-urgent" : ""}`} aria-label="Needs you first">
                  <div className="ov-urgent-head">
                    <span className="ov-urgent-chip">
                      {urgent.urgent ? <TriangleAlert size={15} /> : <MailWarning size={15} />}
                      Needs you
                    </span>
                  </div>
                  <h2>{urgent.label}</h2>
                  <p className="ov-why">{urgent.hint}</p>
                  <Link className="lead ov-urgent-action" to={urgent.to}>
                    {urgent.urgent ? "Review it now" : "Open it"}
                    <ArrowRight size={16} />
                  </Link>
                </section>
              ) : (
                <section className="inbox" aria-label="All clear">
                  <div className="flex gap-3 items-center">
                    <CheckCircle2 className="text-success" />
                    <div>
                      Nothing needs you right now.
                      <small>Pending registrations and failed deliveries will appear here first.</small>
                    </div>
                  </div>
                </section>
              )}

              {next && (
                <section className="ov-live" aria-label={live ? "Happening now" : "Next event"}>
                  <div className="ov-live-head">
                    <div>
                      <h2>{live ? `Now live — ${next.title}` : `Next — ${next.title}`}</h2>
                      <small>
                        {formatDateTime(next.date)}
                        {next.venue ? ` · ${next.venue}` : ""}
                      </small>
                    </div>
                    <dl className="ov-live-counts" aria-label="Live event counts">
                      <div>
                        <dd>{next.registered_count}</dd>
                        <dt>Registered</dt>
                      </div>
                      <div>
                        <dd>{next.checked_in_count ?? 0}</dd>
                        <dt>Checked in</dt>
                      </div>
                      <div>
                        <dd>{notYetArrived}</dd>
                        <dt>Not yet arrived</dt>
                      </div>
                    </dl>
                  </div>
                  <div className="ov-live-actions">
                    {scan && live ? (
                      <Link className="lead" to={`/admin/check-in?event=${next.id}`}>
                        <ScanLine /> Open scan desk
                      </Link>
                    ) : (
                      <Link className="lead" to={`/admin/events/${next.id}`}>
                        Open event workspace <ArrowRight size={16} />
                      </Link>
                    )}
                  </div>
                </section>
              )}

              <div className="schedule">
                <div className="section-title">
                  <h2>Upcoming &amp; drafts</h2>
                  <Link to="/admin/events">All events</Link>
                </div>
                {events
                  .filter((e) => e !== next)
                  .slice(0, 5)
                  .map((e) => (
                    <Link key={e.id} to={`/admin/events/${e.id}`} className="line">
                      <time className="date-leaf" dateTime={e.date}>
                        {date(e.date, { day: "2-digit" })}
                        <small>{date(e.date, { month: "short" })}</small>
                      </time>
                      <div className="grow">
                        {e.title}
                        <small>{[e.host, e.venue].filter(Boolean).join(" · ") || formatDateTime(e.date)}</small>
                      </div>
                      <small className="ov-num">
                        {e.status === "draft"
                          ? "Draft"
                          : e.date <= now
                            ? "Live"
                            : `${e.registered_count}${e.max_capacity ? ` / ${e.max_capacity}` : ""} seats`}
                      </small>
                      <ChevronRight />
                    </Link>
                  ))}
                {!events.some((e) => e !== next) && (
                  <p>
                    No other events scheduled.{" "}
                    <Link className="text-primary underline" to="/admin/events">
                      Browse past events
                    </Link>
                  </p>
                )}
              </div>
            </div>

            {/* Right rail: the rest of the queue, then scoped recent work. */}
            <section className="home-context ov-rail" aria-label="Your queue and recent work">
              {rest.length > 0 && (
                <div className="ov-rail-card">
                  <h2>Next on your desk</h2>
                  {rest.map((t) => (
                    <Link className="line" key={t.to + t.label} to={t.to}>
                      {t.urgent ? <TriangleAlert className="text-danger" /> : <MailWarning className="text-warning" />}
                      <span>
                        {t.label}
                        <small>{t.hint}</small>
                      </span>
                      <ArrowRight />
                    </Link>
                  ))}
                </div>
              )}
              <div className="recents ov-rail-card">
                <h2>Recent work — your scope</h2>
                {recent
                  .filter((r, i, all) => all.findIndex((item) => item.to === r.to) === i)
                  .slice(0, 5)
                  .map((r, i) => (
                    <Link className="line" to={r.to} key={i}>
                      <div>
                        {r.label}
                        <small>{r.detail}</small>
                      </div>
                      <ChevronRight />
                    </Link>
                  ))}
                {!recent.length && <small>Open an event or registration to keep it close at hand.</small>}
              </div>
              {next && !live && (
                <Link className="spotlight" to={`/admin/events/${next.id}`}>
                  <div className="when">
                    <CalendarDays size={16} />
                    {formatDateTime(next.date)}
                  </div>
                  <h3>{next.title}</h3>
                  <small>{next.host}</small>
                  <small>{next.venue}</small>
                </Link>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
