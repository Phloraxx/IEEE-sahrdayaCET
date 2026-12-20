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
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { useState } from "react";
import { ArrowLeft, CheckCircle2, Send } from "lucide-react";
import { composeOptions, announce } from "@/server/admin/announcements";
import { AppError } from "@/server/http/errors";
import { adminMeta } from "@/lib/admin-meta";
export const meta = () => adminMeta("Compose");
export const loader = ({ request }: LoaderFunctionArgs) =>
  composeOptions(request);
export async function action({ request }: ActionFunctionArgs) {
  try {
    return await announce(request);
  } catch (e) {
    if (e instanceof AppError)
      return { step: "error" as const, message: e.message };
    throw e;
  }
}
export default function Compose() {
  const { events, mode } = useLoaderData<typeof loader>();
  const form = useFetcher<typeof action>();
  const [params] = useSearchParams();
  const initial = params.get("event") || "";
  const [event, setEvent] = useState(
    events.some((e) => e.id === initial) ? initial : "",
  );
  const [audience, set] = useState("confirmed");
  const [edit, editing] = useState(true);
  const data = form.data,
    busy = form.state !== "idle",
    review =
      data?.step === "preview" &&
      !edit &&
      (!busy || form.formData?.get("intent") === "queue")
        ? data
        : null;
  const back = `/admin/mail${initial ? `?event=${encodeURIComponent(initial)}` : ""}`;
  return (
    <section className="records compose">
      <Link to={back}>
        <ArrowLeft size={15} /> Mail
      </Link>
      <h1>New announcement</h1>
      {data?.step === "done" ? (
        <div className="compose-card" role="status">
          <CheckCircle2 />
          <h2>
            {data.simulated
              ? `Simulated for ${data.count} ${data.count === 1 ? "recipient" : "recipients"}. Nothing sent.`
              : `Queued for ${data.count} recipients`}
          </h2>
          <Link
            to={`/admin/mail?announcement=${data.id}${data.event ? `&event=${encodeURIComponent(data.event)}` : ""}`}
          >
            View delivery history →
          </Link>
        </div>
      ) : (
        <form.Form
          method="post"
          className="compose-card"
          onSubmit={() => editing(false)}
        >
          <p>
            {mode === "disabled"
              ? "Simulation only · No emails will leave this site."
              : `Delivery mode: ${mode} · One private message per recipient.`}
          </p>
          <fieldset hidden={!!review} disabled={busy}>
            <div className="compose-select">
              <label htmlFor="audience">Audience</label>
              <Select
                name="audience"
                value={audience}
                onValueChange={set}
                disabled={busy}
              >
                <SelectTrigger id="audience" aria-label="Audience">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="confirmed">Confirmed attendees</SelectItem>
                  <SelectItem value="present">Checked in</SelectItem>
                  <SelectItem value="expected">Not checked in yet</SelectItem>
                  <SelectItem value="members">All verified accounts</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {audience !== "members" && (
              <div className="compose-select">
                <label htmlFor="event">Event</label>
                <Select
                  name="event"
                  value={event}
                  onValueChange={setEvent}
                  required
                  disabled={busy}
                >
                  <SelectTrigger id="event" aria-label="Event">
                    <SelectValue placeholder="Choose an event" />
                  </SelectTrigger>
                  <SelectContent>
                    {events.map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.title} · {e.date?.slice(0, 10)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <label>
              Subject
              <input
                name="subject"
                required
                maxLength={140}
                placeholder="A quick update from IEEE Sahrdaya"
              />
            </label>
            <label>
              Message
              <textarea
                name="body"
                required
                maxLength={6000}
                rows={8}
                placeholder="Write your announcement…"
              />
            </label>
          </fieldset>
          {review && (
            <>
              <input type="hidden" name="id" value={review.id} />
              <input
                type="hidden"
                name="fingerprint"
                value={review.fingerprint}
              />
              <h2>
                Review · {review.count}{" "}
                {review.count === 1 ? "recipient" : "recipients"}
              </h2>
              <p>
                {review.target} · {review.group}
              </p>
              <p>
                {review.sample.join(", ")}
                {review.count > 3 ? "…" : ""} · {review.excluded} excluded
              </p>
              <article className="break-words">
                <strong>{review.subject}</strong>
                <p>{review.body}</p>
              </article>
            </>
          )}
          {data?.step === "error" && <p role="alert">{data.message}</p>}
          <div className="flex gap-3">
            {review && (
              <button
                type="button"
                disabled={busy}
                onClick={() => editing(true)}
              >
                Edit
              </button>
            )}
            <button
              className="desk-cta"
              name="intent"
              value={review ? "queue" : "preview"}
              disabled={busy}
            >
              {busy
                ? "Working…"
                : !review
                  ? "Review announcement"
                  : review.simulated
                    ? "Simulate delivery"
                    : `Queue ${review.count} messages`}{" "}
              <Send size={15} />
            </button>
          </div>
        </form.Form>
      )}
    </section>
  );
}
