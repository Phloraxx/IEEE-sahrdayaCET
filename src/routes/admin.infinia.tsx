import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  useNavigation,
  useRevalidator,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { useState } from "react";
import { adminMeta } from "@/lib/admin-meta";
import { requireWorkspace } from "@/server/admin/guard";
import { dashboard, editFestival } from "@/server/admin/festival.server";
import { AppError } from "@/server/http/errors";
import {
  istInput,
  modes,
  sections,
  states,
  type Transition,
} from "@/lib/festival";
import "@/features/infinia/control.css";

export const meta = () => adminMeta("INFINIA");
export const headers = () => ({ "Cache-Control": "private, no-store" });
async function guard(request: Request) {
  const { actor } = await requireWorkspace(request, "events.publish", {
    scope: "branch",
  });
  if (actor.role !== "admin") throw new Response("Forbidden", { status: 403 });
  return actor;
}
export async function loader({ request }: LoaderFunctionArgs) {
  await guard(request);
  return dashboard();
}
export async function action({ request }: ActionFunctionArgs) {
  const actor = await guard(request);
  if (request.method !== "POST") throw new Response(null, { status: 405 });
  try {
    return await editFestival(actor.id, await request.formData());
  } catch (error) {
    if (error instanceof AppError) return { message: error.message };
    throw error;
  }
}
function stamp(iso: string) {
  return istInput(iso).replace("T", " ");
}
export default function Control() {
  const d = useLoaderData<typeof loader>();
  const { e, event, stats } = d;
  const reply = useActionData<typeof action>();
  const nav = useNavigation();
  const refresh = useRevalidator();
  const [preview, show] = useState("");
  const schedule = JSON.parse(e.schedule) as Transition[];
  const revision = <input type="hidden" name="revision" value={e.revision} />;
  const rows = [
    [
      "Reservations",
      `${event?.registered_count ?? 0} / ${event?.max_capacity ?? "—"}`,
    ],
    ["Places incl. offers", `${d.occupied} / ${d.capacity || "—"}`],
    ["Waitlist", stats.waiting],
    ["Checked in", event?.checked_in_count ?? 0],
    ["Awaiting payment", stats.pending],
    ["Collected", `₹${(stats.collected / 100).toFixed(2)}`],
    ["Refunded", `₹${(stats.refunded / 100).toFixed(2)}`],
    ["Finance review", stats.review],
    ["Mail outstanding", stats.queued],
  ];
  return (
    <section className="records festival-control">
      <small>FLAGSHIP / EDITION 03</small>
      <h1>INFINIA 3.0</h1>
      <p>
        {stamp(d.now)} IST · Revision {e.revision} ·{" "}
        <button type="button" onClick={() => void refresh.revalidate()}>
          Refresh
        </button>
      </p>
      <div role="status">
        {nav.state !== "idle" || refresh.state !== "idle"
          ? "Updating…"
          : reply?.message}
      </div>
      <div className="fest-overview">
        <strong>{d.mode}</strong>
        <p>
          {d.next
            ? `Next transition ${stamp(d.next)} IST`
            : "No transition scheduled"}{" "}
          · {d.open ? "Booking window active" : "New reservations closed"}
        </p>
        <Link to="/infinia">View festival ↗</Link>
      </div>
      <div className="fest-metrics">
        {rows.map(([label, value]) => (
          <div key={label}>
            <small>{label}</small>
            <b>{value}</b>
          </div>
        ))}
      </div>
      {event ? (
        <Link to={`/admin/events/${event.id}`}>
          Manage {event.title} · registrations, sessions and check-in →
        </Link>
      ) : (
        <Form method="post">
          {revision}
          <label>
            Canonical event (one-time link)
            <select name="event" required>
              <option value="">Choose a closed draft</option>
              {d.events.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title} / {x.slug}
                </option>
              ))}
            </select>
          </label>
          <button name="intent" value="link">
            Link event
          </button>
        </Form>
      )}
      <h2>Sales and emergency controls</h2>
      {d.missing.length > 0 && (
        <p>Required before opening: {d.missing.join(" · ")}</p>
      )}
      <div className="fest-metrics">
        {(["reservation", "checkout"] as const).map((desk) => {
          const reason = e[`${desk}_pause`];
          return (
            <Form method="post" key={`${desk}-${reason}`}>
              {revision}
              <input type="hidden" name="desk" value={desk} />
              <strong>
                {desk} {reason ? "paused" : "switch"}
              </strong>
              {reason ? (
                <p>{reason}</p>
              ) : (
                <label>
                  Internal reason
                  <input name="reason" required maxLength={200} />
                </label>
              )}
              <button name="intent" value={reason ? "resume" : "pause"}>
                {reason ? "Resume" : "Pause"} {desk}
              </button>
            </Form>
          );
        })}
      </div>
      <Form method="post">
        {revision}
        <input
          type="hidden"
          name="enable"
          value={e.sales_enabled ? "no" : "yes"}
        />
        <button
          disabled={!e.sales_enabled && !!d.missing.length}
          name="intent"
          value="sales"
        >
          {e.sales_enabled
            ? "Disable sales"
            : "Enable sales within event window"}
        </button>
      </Form>
      <p>
        Pauses do not revoke tickets or stop payment confirmation. A checkout
        pause also blocks new paid reservations.
      </p>
      <div key={e.revision}>
        <details>
          <summary>Editorial schedule · Asia/Kolkata</summary>
          <p>
            Leave unused transitions blank. These times do not grant booking
            access.
          </p>
          <Form method="post">
            {revision}
            <div className="fest-metrics">
              {modes.map((mode) => (
                <label key={mode}>
                  {mode}
                  <input
                    type="datetime-local"
                    name={mode}
                    defaultValue={istInput(
                      schedule.find((t) => t.mode === mode)?.at,
                    )}
                  />
                </label>
              ))}
            </div>
            <button name="intent" value="schedule">
              Save schedule
            </button>
          </Form>
          <Form method="post">
            {revision}
            <label>
              Preview mode
              <select
                name="mode"
                value={preview || d.mode}
                onChange={(ev) => show(ev.target.value)}
              >
                {modes.map((mode) => (
                  <option key={mode}>{mode}</option>
                ))}
              </select>
            </label>
            <p>
              Preview · {preview || d.mode} ·{" "}
              {d.open
                ? "Registration available subject to eligibility and capacity"
                : "Explore INFINIA 3.0"}
            </p>
            <label>
              Override until (IST)
              <input type="datetime-local" name="until" required />
            </label>
            <button name="intent" value="override">
              Apply temporary override
            </button>
            <button formNoValidate name="intent" value="rollback">
              Return to schedule
            </button>
          </Form>
        </details>
        <details>
          <summary>Workshops · {d.tracks.length} configured</summary>
          <Form method="post">
            {revision}
            <label>
              Selection
              <select name="selection" defaultValue={e.selection}>
                <option value="unresolved" disabled>
                  Unresolved
                </option>
                <option value="deferred">Deferred · no promised track</option>
                <option value="required">One track required at booking</option>
              </select>
            </label>
            <label>
              Selection / switching cutoff (IST, blank disables switching)
              <input
                type="datetime-local"
                name="cutoff"
                defaultValue={istInput(e.switch_until)}
              />
            </label>
            <button name="intent" value="policy">
              Save policy
            </button>
          </Form>
          {[...d.tracks, null].map((t) => (
            <Form key={t?.session_id ?? "add"} method="post">
              {revision}
              <strong>
                {t
                  ? `${t.title} · ${t.used}/${t.capacity}`
                  : "Configure a session"}
              </strong>
              <label>
                Event session
                <select
                  name="session"
                  required
                  defaultValue={t?.session_id ?? ""}
                >
                  <option value="">Choose session</option>
                  {d.sessions
                    .filter((s) =>
                      t
                        ? s.id === t.session_id
                        : !d.tracks.some((a) => a.session_id === s.id),
                    )
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Instructor
                <input
                  name="instructor"
                  defaultValue={t?.instructor}
                  required
                />
              </label>
              <label>
                Prerequisites
                <input
                  name="prerequisites"
                  defaultValue={t?.prerequisites}
                  required
                />
              </label>
              <label>
                Seats
                <input
                  type="number"
                  min="1"
                  name="capacity"
                  defaultValue={t?.capacity}
                  required
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  name="release"
                  value="yes"
                  defaultChecked={!!t?.released}
                />{" "}
                Approved for selection
              </label>
              <button name="intent" value="track">
                Save track
              </button>
            </Form>
          ))}
        </details>
        <details>
          <summary>Content register · {d.content.length} items</summary>
          <p>
            Public preview now:{" "}
            {d.released.map((x) => x.copy).join(" · ") ||
              "Festival preview only"}
          </p>
          {[null, ...d.content].map((item) => (
            <details key={item?.id ?? "new"}>
              <summary>
                {item
                  ? `${item.section} · ${item.state} · ${stamp(item.updated_at)}`
                  : "Add content"}
              </summary>
              <Form method="post">
                {revision}
                <input type="hidden" name="id" value={item?.id ?? ""} />
                <label>
                  Section
                  <select name="section" defaultValue={item?.section}>
                    {sections.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                {(["editor", "source", "rights", "fallback"] as const).map(
                  (k) => (
                    <label key={k}>
                      {k}
                      <input name={k} required defaultValue={item?.[k]} />
                    </label>
                  ),
                )}
                <label>
                  Accessible copy (plain text)
                  <textarea
                    name="copy"
                    required
                    maxLength={2000}
                    defaultValue={item?.copy}
                  />
                </label>
                <label>
                  Release state
                  <select name="state" defaultValue={item?.state}>
                    {states.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Scheduled release (IST)
                  <input
                    type="datetime-local"
                    name="publish"
                    defaultValue={istInput(item?.publish_at)}
                  />
                </label>
                <label>
                  <input type="checkbox" name="approve" value="yes" /> I approve
                  this text and rights for public release. Only scheduled and
                  published items can appear.
                </label>
                <button name="intent" value="content">
                  Save content
                </button>
              </Form>
            </details>
          ))}
        </details>
        <h2>Recent changes</h2>
        {!d.history.length && <p>No changes recorded.</p>}
        {d.history.map((h, i) => (
          <p key={i}>
            {stamp(h.created_at)} · {h.name} · {h.action} · {h.note}
          </p>
        ))}
      </div>
    </section>
  );
}
