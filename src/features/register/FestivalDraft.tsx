import { useEffect, useRef, useState } from "react";
import { istInput } from "@/lib/festival";
import type { Draft, readDraft } from "@/server/festival/draft.server";

export function FestivalDraft({
  owner,
  eventId,
  draft,
  answers,
}: {
  owner: string;
  eventId: string;
  draft: Awaited<ReturnType<typeof readDraft>>;
  answers: Draft;
}) {
  const encoded = JSON.stringify(answers);
  const last = useRef(encoded),
    version = useRef(draft?.version ?? ""),
    queue = useRef(Promise.resolve()),
    stopped = useRef(false);
  const [state, set] = useState(
    draft
      ? `Resumed · expires ${istInput(draft.expires)} IST`
      : "No seats held",
  );
  function submit(discard = false) {
    if (discard) stopped.current = true;
    queue.current = queue.current.then(async () => {
      if (stopped.current && !discard) return;
      const fields = new URLSearchParams({
        ...JSON.parse(encoded),
        owner,
        eventId,
        version: version.current,
        intent: discard ? "discard" : "save",
      });
      set(discard ? "Discarding…" : "Saving…");
      try {
        const response = await fetch("/api/festival-draft", {
          method: "POST",
          body: fields,
          cache: "no-store",
        });
        if (!response.ok) {
          stopped.current = true;
          set(
            response.status === 409
              ? "Draft changed or expired. Reload to resume."
              : "Not saved. Sign in and reload.",
          );
          return;
        }
        const next = await response.json();
        version.current = next.version;
        if (discard) {
          window.location.reload();
          return;
        }
        set(`Saved · expires ${istInput(next.expires)} IST`);
      } catch {
        set("Not saved. Check your connection and reload.");
      }
    });
  }
  useEffect(() => {
    if (last.current === encoded || stopped.current) return;
    const timer = window.setTimeout(() => {
      last.current = encoded;
      submit();
    }, 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- serialized field changes only; keyed by account and event
  }, [encoded]);
  return (
    <div className="mb-5 rounded-xl bg-sky-50 p-4 text-sm">
      <p>
        Academic details and workshop choice only. Drafts never reserve seats.
      </p>
      <p role="status">{state}</p>
      <button
        type="button"
        className="mt-2 underline"
        onClick={() => submit(true)}
      >
        Discard draft
      </button>
    </div>
  );
}
