import { Link, redirect, useLoaderData, type LoaderFunctionArgs } from "react-router";
import {
  ArrowRight,
  CalendarDays,
  MapPin,
  Clock3,
  UserCheck,
  Users,
  Ticket,
  ListChecks,
  ChevronRight,
  ArrowUpRight,
} from "lucide-react";
import { hasScopedWorkspaceCapability } from "@/lib/workspace-permissions";
import Counter from "@/components/ui/animated-counter";
import { adminMeta } from "@/lib/admin-meta";
import { requireWorkspace, preferredWorkspacePath } from "@/server/admin/guard";
import { workList } from "@/server/admin/dashboard";
import { destinations } from "@/lib/desk";

export const meta = () => adminMeta("Overview");
export async function loader({ request }: LoaderFunctionArgs) {
  const ctx = await requireWorkspace(request);
  const path = preferredWorkspacePath(ctx.workspace);
  if (path !== "/admin") throw redirect(path);
  const work = await workList(ctx, request.headers.get("Cookie") || "");
  return {
    name: ctx.name.split(" ")[0],
    create:
      ctx.workspace.branchCapabilities.includes("events.create") ||
      ctx.workspace.assignments.some(
        (a) =>
          a.scopeType === "society" && a.capabilities.includes("events.create"),
      ),
    ...work,
    events: work.events.map((e) => ({
      ...e,
      scan: hasScopedWorkspaceCapability(ctx.workspace, "checkin.manage", {
        eventId: e.id,
        societyId: e.society_id ?? undefined,
      }),
    })),
    links: destinations(ctx.workspace),
  };
}
export default function Overview() {
  const { tasks, events, recent, now, name, create, links, stats } =
    useLoaderData<typeof loader>();
  const live = events.find(
    (e) => e.status === "published" && e.date <= now && e.check_in_enabled,
  );
  const next = live ?? events.find((e) => e.status === "published");
  const fmt = (value: string, options: Intl.DateTimeFormatOptions) =>
    new Date(value)
      .toLocaleString("en-IN", { ...options, timeZone: "Asia/Kolkata" })
      .replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase());
  const day = (value: string) => fmt(value, { day: "numeric", month: "short" });
  const upcoming = events.filter((e) => e !== next);
  const history = recent
    .filter((r, i, a) => a.findIndex((t) => t.to === r.to) === i)
    .slice(0, 5);
  const metrics = [
    { Icon: CalendarDays, title: "Live events", n: stats.liveNow },
    { Icon: Ticket, title: "Registrations", n: stats.registered },
    { Icon: UserCheck, title: "Checked in", n: stats.checkedIn },
    { Icon: Users, title: "Waitlist", n: stats.waitlist },
  ];
  const admit = live?.scan;
  return (
    <div className="bd-home">
      <div className="bd-line bd-hello">
        <h1>Hello, {name}</h1>
        <span>
          <CalendarDays size={16} />
          {fmt(now, { weekday: "long", day: "numeric", month: "long" })}
        </span>
      </div>
      {links.length === 1 ? (
        <p>Ask your branch lead for an event or society assignment.</p>
      ) : (
        <>
          <section
            className="bd-hero"
            aria-label={live ? "Happening now" : "Next event"}
          >
            <strong>
              {live ? "Happening now" : next ? "Coming up" : "Branch desk"}
            </strong>
            <h2>
              {next ? (
                <Link
                  className="bd-title-link"
                  to={`/admin/events/${next.id}`}
                  prefetch="intent"
                >
                  {next.title}
                </Link>
              ) : (
                "No upcoming events"
              )}
            </h2>
            {next && (
              <div>
                <Clock3 size={16} />
                {day(next.date)} ·{" "}
                {fmt(next.date, { hour: "numeric", minute: "2-digit" })}
                {next.venue && (
                  <>
                    <MapPin size={16} />
                    {next.venue}
                  </>
                )}
              </div>
            )}
            <div>
              <Link
                prefetch="intent"
                to={
                  next
                    ? admit
                      ? `/admin/check-in?event=${next.id}`
                      : `/admin/events/${next.id}`
                    : create
                      ? "/admin/events/new"
                      : "/admin/events"
                }
              >
                {next
                  ? admit
                    ? "Open check-in"
                    : "View event"
                  : create
                    ? "Create event"
                    : "View events"}{" "}
                <ArrowRight size={17} />
              </Link>
              {next && (
                <span>
                  {live
                    ? `${next.checked_in_count.toLocaleString("en-IN")} / ${next.registered_count.toLocaleString("en-IN")} checked in`
                    : `${next.registered_count} registered`}
                </span>
              )}
            </div>
          </section>
          <dl
            className="bd-stats bd-panel"
            aria-label="Live and upcoming events"
          >
            {metrics.map(({ Icon, title, n }) => (
              <div key={title}>
                <dt>
                  <Icon size={16} />
                  {title}
                </dt>
                <dd>
                  <Counter value={n} />
                </dd>
              </div>
            ))}
          </dl>
          <div className="bd-grid">
            <section className="bd-panel">
              <div className="bd-line">
                <h2>On the calendar</h2>
                <Link to="/admin/events">
                  All events <ArrowUpRight size={14} />
                </Link>
              </div>
              {upcoming.slice(0, 4).map((e) => (
                <Link
                  key={e.id}
                  className="bd-row"
                  to={`/admin/events/${e.id}`}
                >
                  <time dateTime={e.date}>
                    {fmt(e.date, { day: "2-digit" })}
                    <small>{fmt(e.date, { month: "short" })}</small>
                  </time>
                  <div>
                    {e.title}
                    <small>
                      {[e.host, e.venue].filter(Boolean).join(" · ")}
                    </small>
                  </div>
                  <small>
                    {e.status === "draft"
                      ? "Draft"
                      : `${e.registered_count} registered`}
                  </small>
                  <ChevronRight size={15} />
                </Link>
              ))}
              {!upcoming.length && <small>No other events scheduled.</small>}
              {stats.drafts > 0 && (
                <Link className="bd-row" to="/admin/events?status=draft">
                  {stats.drafts} draft {stats.drafts === 1 ? "event" : "events"}{" "}
                  <ArrowRight size={15} />
                </Link>
              )}
            </section>
            <div>
              <section className="bd-panel">
                <div className="bd-line">
                  <h2>Needs your attention</h2>
                  <ListChecks size={19} />
                </div>
                {tasks.map((t) => (
                  <Link key={t.to + t.label} className="bd-row" to={t.to}>
                    <div>
                      {t.label}
                      <small>{t.hint}</small>
                    </div>
                    <ArrowRight size={16} />
                  </Link>
                ))}
                {!tasks.length && (
                  <small className="bd-clear">
                    <UserCheck size={16} />
                    All caught up.
                  </small>
                )}
              </section>
              <section className="bd-panel">
                <h2>Recent work</h2>
                {history.map((r) => (
                  <Link key={r.to} className="bd-row" to={r.to}>
                    <div>
                      {r.label}
                      <small>{r.detail}</small>
                    </div>
                    <ChevronRight size={16} />
                  </Link>
                ))}
                {!history.length && (
                  <small>
                    Events and registrations you visit will appear here.
                  </small>
                )}
                {!history.length && next && (
                  <Link className="bd-row" to={`/admin/events/${next.id}`}>
                    <div>
                      Manage event<small>{next.title}</small>
                    </div>
                    <ArrowRight size={16} />
                  </Link>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
