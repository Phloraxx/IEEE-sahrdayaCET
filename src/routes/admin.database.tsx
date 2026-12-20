import { Disclosure } from "@/components/admin/disclosure";
import { RecordSheet } from "@/components/admin/record-sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Link,
  useFetcher,
  useLoaderData,
  useSearchParams,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  Database,
  Mail,
  RefreshCw,
  Search,
  Copy,
  Check,
} from "lucide-react";
import { adminMeta } from "@/lib/admin-meta";
import { records, editName } from "@/server/admin/records";
import { AppError } from "@/server/http/errors";
import { useDelayedSearch } from "@/features/admin/use-delayed-search";
export const meta = () => adminMeta("Database");
export const loader = ({ request }: LoaderFunctionArgs) => records(request);
export async function action({ request }: ActionFunctionArgs) {
  try {
    return await editName(request);
  } catch (error) {
    if (error instanceof AppError) return { id: "", notice: error.message };
    throw error;
  }
}
const collections = [
  "members",
  "events",
  "registrations",
  "certificates",
  "activity",
];
type RecordRow = Awaited<ReturnType<typeof loader>>["rows"][number];
function RecordDetails({ row }: { row: RecordRow }) {
  const { table } = useLoaderData<typeof loader>();
  const form = useFetcher<typeof action>();
  const [copy, setCopy] = useState("Copy ID");
  const link =
    table === "registrations"
      ? `/admin/events/registrations?detail=${row.id}`
      : table === "events"
        ? `/admin/events/${row.id}`
        : row.registration
          ? `/admin/events/registrations?detail=${row.registration}`
          : row.event
            ? `/admin/events/${row.event}${table === "certificates" ? "?tab=certificates" : ""}`
            : "";
  return (
    <div className="records-details">
      <div>
        <code>{row.id}</code>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(row.id);
              setCopy("Copied");
            } catch {
              setCopy("Select the ID to copy it");
            }
          }}
        >
          {copy === "Copied" ? <Check size={14} /> : <Copy size={14} />}
          {copy}
        </button>
      </div>
      {table === "members" && (
        <form.Form method="post" className="records-edit">
          <input type="hidden" name="intent" value="rename" />
          <input type="hidden" name="id" value={row.id} />
          <input type="hidden" name="original" value={row.original ?? ""} />
          <label>
            Display name
            <input
              required
              name="name"
              maxLength={100}
              defaultValue={row.label}
            />
          </label>
          <button disabled={form.state !== "idle"}>
            {form.state === "idle" ? "Save name" : "Saving…"}
          </button>
          <small role="status">
            {form.data?.notice ||
              "Applies to this profile only. Changes are logged."}
          </small>
        </form.Form>
      )}
      {table === "members" && (
        <Link to={`/admin/people?q=${encodeURIComponent(row.detail)}`}>
          Manage access & membership <ArrowUpRight size={14} />
        </Link>
      )}
      {table === "mail" && row.announcement && (
        <Link
          to={`/admin/mail?announcement=${encodeURIComponent(row.announcement)}${row.event ? `&event=${encodeURIComponent(row.event)}` : ""}`}
        >
          Announcement report <ArrowUpRight size={14} />
        </Link>
      )}
      {table === "mail" && (
        <span>
          {row.attempts} delivery attempts ·{" "}
          {row.state === "stubbed" ? "Simulated, not sent" : row.state}
        </span>
      )}
      {link && (
        <Link to={link}>
          {table === "registrations" || row.registration
            ? "Open registration"
            : table === "certificates"
              ? "Open certificates"
              : "Open event"}
          <ArrowUpRight size={15} />
        </Link>
      )}
    </div>
  );
}
export default function Records() {
  const {
    backup,
    announcement,
    report,
    table,
    q,
    event,
    title,
    state,
    total,
    page,
    pages,
    rows,
  } = useLoaderData<typeof loader>();
  const mail = table === "mail";
  const [params, set] = useSearchParams();
  const nav = useNavigation();
  function update(key: string, value: string) {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (value) next.set(key, value);
    else next.delete(key);
    set(next, { replace: key === "q", preventScrollReset: key === "q" });
  }
  const search = useDelayedSearch((value) => update("q", value));
  const [input, write] = useState(q);
  const [previous, remember] = useState(q);
  if (previous !== q) {
    remember(q);
    write(q);
  }
  const [expanded, toggle] = useState("");
  const selected = rows.find((row) => row.id === expanded);
  const Icon = mail ? Mail : Database;
  return (
    <div className="records">
      <div className="bd-line">
        <h1>
          <Icon size={25} />
          {mail ? "Mail" : "Database"}
        </h1>
        <Link to={params.size ? `?${params}` : "."} preventScrollReset>
          <RefreshCw
            size={16}
            className={nav.state === "loading" ? "animate-spin" : ""}
          />{" "}
          Refresh
        </Link>
      </div>
      {mail ? (
        <>
          <p>
            {title || "All events"} · Announcements, tickets and certificates. A
            queued or simulated message is not a delivery.
          </p>
          <div className="records-links">
            <Link
              className="desk-cta"
              to={`/admin/mail/compose${event ? `?event=${encodeURIComponent(event)}` : ""}`}
            >
              New announcement
            </Link>
            {event && <Link to={`/admin/events/${event}`}>Back to event</Link>}
            <Link
              to={`/admin/events/registrations?status=confirmed${event ? `&event=${event}` : ""}`}
            >
              Select ticket recipients <ArrowUpRight size={14} />
            </Link>
            <Link
              to={
                event
                  ? `/admin/events/${event}?tab=certificates`
                  : "/admin/events/certificates"
              }
            >
              Certificate mail <ArrowUpRight size={14} />
            </Link>
            {announcement && (
              <Link
                to={
                  event
                    ? `/admin/mail?event=${encodeURIComponent(event)}`
                    : "/admin/mail"
                }
              >
                All messages
              </Link>
            )}
            {event && <Link to="/admin/mail">All events</Link>}
          </div>
        </>
      ) : (
        <>
          <p>
            Inspect branch records. Edit a display name here or open the
            original record to make other changes.
          </p>
          <Disclosure
            className="desk-recovery"
            label={`Backup & recovery · ${
              backup
                ? `Snapshot ${new Date(backup).toISOString().slice(0, 16).replace("T", " ")} UTC`
                : "No local snapshot found"
            }`}
          >
            <p>
              Snapshots include the database and uploads. This timestamp alone
              does not verify recoverability. Check backup health before a bulk
              change.
            </p>
            <Link to="/admin/settings">Open settings →</Link>
            <p>
              To recover, stop writes and ask the server operator to verify a
              backup in a separate directory first. A restore replaces all
              records and files, so it is not a browser action.
            </p>
          </Disclosure>
          <nav className="records-links" aria-label="Collections">
            {collections.map((item) => (
              <Link
                key={item}
                to={`?table=${item}`}
                aria-current={table === item ? "page" : undefined}
              >
                {item}
              </Link>
            ))}
          </nav>
        </>
      )}
      {announcement &&
        (report ? (
          <section
            className="bd-panel mail-report"
            aria-label="Announcement report"
          >
            <h2>{report.subject}</h2>
            <p>
              {report.total} recipients ·{" "}
              {report.simulated ? `${report.simulated} simulated · ` : ""}
              {report.sent} accepted by mail server · {report.waiting} in queue
              · {report.failed} failed
            </p>
            <Disclosure label="Read announcement">
              <p>{report.body}</p>
            </Disclosure>
          </section>
        ) : (
          <p role="status">
            Announcement unavailable. Choose All messages to return to the log.
          </p>
        ))}
      <div className="bd-panel">
        <div className="records-actions">
          <label>
            <Search size={16} />
            <input
              type="search"
              aria-label="Search records"
              placeholder="Search records or paste ID"
              value={input}
              maxLength={100}
              onChange={(e) => {
                write(e.target.value);
                search(e.target.value);
              }}
            />
          </label>
          {mail && (
            <Select
              value={state || "all"}
              onValueChange={(value) =>
                update("state", value === "all" ? "" : value)
              }
            >
              <SelectTrigger aria-label="Delivery state">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All states</SelectItem>
                {Object.entries({
                  pending: "Pending",
                  sending: "Sending",
                  sent: "Sent",
                  failed: "Failed",
                  stubbed: "Simulated",
                }).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <div>
            <span aria-live="polite">
              {total.toLocaleString("en-IN")} records · {page} / {pages}
            </span>
            <button
              aria-label="Previous records"
              disabled={page === 1}
              onClick={() => update("page", String(page - 1))}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              aria-label="Next records"
              disabled={page === pages}
              onClick={() => update("page", String(page + 1))}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
        {!total && (
          <p className="py-8 text-center">
            {q || state
              ? "No matches. Try a different filter."
              : mail
                ? "No deliveries yet. Queued messages will appear here."
                : "No records yet."}
          </p>
        )}
        {rows.map((r) => (
          <div className="records-item" key={r.id}>
            <button
              aria-haspopup="dialog"
              onClick={() => toggle(expanded === r.id ? "" : r.id)}
            >
              <strong>
                {r.label || "Untitled"}
                <small>
                  {r.kind && `${r.kind} · `}
                  {r.detail}
                </small>
              </strong>
              <span>{r.state}</span>
              <time dateTime={r.stamp}>
                {new Date(r.stamp).toLocaleDateString("en-GB", {
                  timeZone: "Asia/Kolkata",
                })}
              </time>
              <ChevronRight size={16} />
            </button>
          </div>
        ))}
      </div>
      <RecordSheet
        title={mail ? "Delivery details" : "Database record"}
        icon={<Icon size={18} />}
        onClose={() => toggle("")}
      >
        {selected && (
          <div className="records" key={selected.id}>
            <div>
              <p className="capitalize">
                {table} · {selected.state}
              </p>
              <h2 className="mt-2 text-xl font-semibold">
                {selected.label || "Untitled"}
              </h2>
              <p>{selected.detail}</p>
            </div>
            <RecordDetails row={selected} />
          </div>
        )}
      </RecordSheet>
    </div>
  );
}
