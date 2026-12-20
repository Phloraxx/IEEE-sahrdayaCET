import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
type RosterPage = {
  page: number;
  pages: number;
  total: number;
  rows: { id: string; name: string; suffix: string | null; present: number }[];
};
export function Roster({ event, session }: { event: string; session: string }) {
  const [input, set] = useState(""),
    [q, search] = useState(""),
    [page, go] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => {
      search(input.trim());
      go(1);
    }, 180);
    return () => clearTimeout(t);
  }, [input]);
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["desk-roster", event, session, q, page],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }): Promise<RosterPage> => {
      const r = await fetch(
        `/admin/check-in/roster?${new URLSearchParams({ event, session, q, page: String(page) })}`,
        { signal },
      );
      if (!r.ok) throw Error("Roster unavailable");
      return r.json();
    },
  });
  return (
    <section className="bd-panel roster" aria-label="Attendee lookup">
      <div className="bd-line">
        <h2>Attendee lookup</h2>
        <button aria-label="Refresh roster" onClick={() => void refetch()}>
          <RefreshCw size={16} className={isFetching ? "animate-spin" : ""} />
        </button>
      </div>
      <label>
        <Search size={17} />
        <input
          type="search"
          maxLength={80}
          placeholder="Name or last 4 of ticket"
          aria-label="Search attendees"
          value={input}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <small>Verify the full ticket before admission.</small>
      {isError ? (
        <p role="alert">Couldn’t load attendees. Check access and refresh.</p>
      ) : !data || q !== input.trim() ? (
        <p role="status">Searching…</p>
      ) : (
        <>
          <div className="bd-line" aria-live="polite">
            <span>
              {data.total} found · {data.page} / {data.pages}
            </span>
            <div>
              <button
                disabled={data.page <= 1}
                aria-label="Previous attendees"
                onClick={() => go(data.page - 1)}
              >
                <ChevronLeft size={18} />
              </button>
              <button
                disabled={data.page >= data.pages}
                aria-label="Next attendees"
                onClick={() => go(data.page + 1)}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
          <div
            className="bd-results"
            key={page}
            role="region"
            aria-label="Attendee results"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- WCAG 2.1.1: this nested scrollport has no focusable children.
            tabIndex={0}
          >
            {data.rows.map((row) => (
              <div key={row.id} className="bd-line">
                <div>
                  {row.name}
                  <small>
                    {row.suffix ? `•••• ${row.suffix}` : "Ticket pending"}
                  </small>
                </div>
                {row.present ? <b>Checked in</b> : <small>Expected</small>}
              </div>
            ))}
            {!data.total && <p>No confirmed attendees match.</p>}
          </div>
        </>
      )}
    </section>
  );
}
