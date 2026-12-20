import {
  Link,
  useLoaderData,
  useSearchParams,
  type LoaderFunctionArgs,
} from "react-router";
import { CalendarDays, ChevronRight, MapPin, Search } from "lucide-react";
import { useDelayedSearch } from "@/features/admin/use-delayed-search";
import { adminMeta } from "@/lib/admin-meta";
import { query } from "@/lib/db.server";
import { requireWorkspace } from "@/server/admin/guard";
import { formatDateTime } from "@/lib/dates";

export const meta = () => adminMeta("Schedule");
export async function loader({ request }: LoaderFunctionArgs) {
  await requireWorkspace(request, "checkin.manage", { scope: "branch" });
  const params = new URL(request.url).searchParams;
  const term = (params.get("q") || "").trim().slice(0, 80);
  const now = new Date().toISOString();
  const filter = `is_deleted=0 AND status='published' AND coalesce(nullif(end_date,''),date)>=?${term ? " AND (instr(lower(title),lower(?)) OR instr(lower(venue),lower(?)))" : ""}`;
  const args = term ? [now, term, term] : [now];
  const total =
    (
      await query<{ n: number }>(
        `SELECT count(*) n FROM events WHERE ${filter}`,
        args,
      )
    ).rows[0]?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / 10));
  const page = Math.min(
    pages,
    Math.max(1, Math.floor(Number(params.get("page")) || 1)),
  );
  const rows = (
    await query<{
      id: string;
      title: string;
      date: string;
      venue: string | null;
      check_in_enabled: number;
      checked_in_count: number;
      registered_count: number;
    }>(
      `SELECT id,title,date,venue,check_in_enabled,checked_in_count,registered_count FROM events WHERE ${filter} ORDER BY date,id LIMIT 10 OFFSET ?`,
      [...args, (page - 1) * 10],
    )
  ).rows;
  return { term, page, pages, rows, now };
}
export default function Schedule() {
  const { term, page, pages, rows, now } = useLoaderData<typeof loader>();
  const [, set] = useSearchParams();
  const search = useDelayedSearch((q) =>
    set(q ? { q } : {}, { replace: true, preventScrollReset: true }),
  );
  return (
    <section className="records schedule">
      <h1>
        <CalendarDays /> Schedule
      </h1>
      <p>Live and upcoming events · All times in IST</p>
      <div className="bd-panel roster">
        <label>
          <Search size={16} />
          <input
            type="search"
            aria-label="Filter schedule"
            maxLength={80}
            defaultValue={term}
            placeholder="Find an event or venue"
            onChange={(e) => search(e.target.value)}
          />
        </label>
        {rows.map((e) => {
          const available = Boolean(e.check_in_enabled);
          return (
            <div className="schedule-entry" key={e.id}>
              <div>
                <small>
                  {e.date <= now ? "Live · " : ""}
                  {formatDateTime(e.date)}
                </small>
                <h2>{e.title}</h2>
                <p>
                  <MapPin size={14} />
                  {e.venue || "Venue to be announced"}
                </p>
              </div>
              <div>
                <p>
                  {e.checked_in_count} / {e.registered_count} checked in
                </p>
                {available ? (
                  <Link
                    className="desk-cta"
                    aria-label={`Open check-in for ${e.title}`}
                    to={`/admin/check-in?event=${encodeURIComponent(e.id)}`}
                  >
                    Open check-in <ChevronRight size={15} />
                  </Link>
                ) : (
                  <small>Check-in not open</small>
                )}
              </div>
            </div>
          );
        })}
        {!rows.length && (
          <p role="status">
            {term
              ? "No matching events. Try another name or venue."
              : "No events scheduled yet."}
          </p>
        )}
        {pages > 1 && (
          <div className="bd-line">
            <button
              disabled={page === 1}
              onClick={() => set({ page: String(page - 1), q: term })}
            >
              Previous
            </button>{" "}
            {page} / {pages}{" "}
            <button
              disabled={page === pages}
              onClick={() => set({ page: String(page + 1), q: term })}
            >
              Next
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
