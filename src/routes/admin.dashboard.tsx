import { Link, redirect, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { ArrowRight, CheckCircle2, ChevronRight, Plus, ScanLine } from "lucide-react";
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
  const { tasks, events, recent, now, name, scan, create, links } = useLoaderData<typeof loader>();
  const live = events.find((e) => e.status === "published" && e.date <= now && e.check_in_enabled);
  const date = (value: string, options: Intl.DateTimeFormatOptions) =>
    new Date(value).toLocaleDateString("en-IN", { ...options, timeZone: "Asia/Kolkata" });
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
        <div className="desk-columns">
          <div>
            <section className="inbox">
              <h2>Needs attention</h2>
              {tasks.length ? (
                tasks.map((t) => (
                  <Link className="line" key={t.to + t.label} to={t.to}>
                    <span className={t.urgent ? "text-danger" : "text-warning"}>
                      {t.label}
                      <small>{t.hint}</small>
                    </span>
                    <ArrowRight />
                  </Link>
                ))
              ) : (
                <div className="flex gap-3 items-center">
                  <CheckCircle2 className="text-success" />
                  <div>
                    You're up to date.<small>Pending registrations and failed deliveries will appear here.</small>
                  </div>
                </div>
              )}
            </section>
            <div className="section-title">
              <h2>On the calendar</h2>
              <Link to="/admin/events">All events</Link>
            </div>
            {events.map((e) => (
              <Link key={e.id} to={`/admin/events/${e.id}`} className="line">
                <time className="date-leaf" dateTime={e.date}>
                  {date(e.date, { day: "2-digit" })}
                  <small>{date(e.date, { month: "short" })}</small>
                </time>
                <div className="grow">
                  {e.title}
                  <small>{[e.host, e.venue].filter(Boolean).join(" · ") || formatDateTime(e.date)}</small>
                </div>
                <small>
                  {e.status === "draft"
                    ? "Draft"
                    : e.date <= now
                      ? "Live"
                      : `${e.registered_count + (e.max_capacity ? ` / ${e.max_capacity}` : "")} seats`}
                </small>
                <ChevronRight />
              </Link>
            ))}
            {!events.length && (
              <p>
                There are no upcoming events.{" "}
                <Link className="text-primary underline" to="/admin/events">
                  Browse past events
                </Link>
              </p>
            )}
          </div>
          <section>
            <h2>Pick up where you left off</h2>
            {recent.map((r, i) => (
              <Link className="line" to={r.to} key={i}>
                <div>
                  {r.label}
                  <small>{r.detail}</small>
                </div>
                <ChevronRight />
              </Link>
            ))}
            {!recent.length && <small>Open an event or registration to keep it close at hand.</small>}
            <h2 className="mt-10">Your tools</h2>
            {links.slice(1).map((l) => (
              <Link className="line" to={l.to} key={l.to}>
                {l.label}
                <ArrowRight />
              </Link>
            ))}
          </section>
        </div>
      )}
    </>
  );
}
