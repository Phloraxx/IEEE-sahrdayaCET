import { useEffect, useState, type RefObject } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { createPortal } from "react-dom";
import { useFestival, type Workshop } from "./Action";
import { launch } from "@/lib/festival";
import { formatDateTime } from "@/lib/dates";
import { MapPin, ArrowUpRight } from "lucide-react";
import { venueUrl } from "./venues";
import "./launch.css";

function Tracks({
  list,
  action,
}: {
  list: Workshop[];
  action: { href: string; label: string };
}) {
  const [query, setQuery] = useState("");
  const quiet = useReducedMotion();
  const matches = list.filter((t) =>
    [t.title, t.prerequisites, t.instructor]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <div className="catalogue">
      <label>
        Find a workshop
        <input
          type="search"
          placeholder="Topic, instructor or requirement"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="tracks">
        {matches.map((t) => (
          <article key={t.id}>
            <motion.div
              className="track-world"
              aria-hidden="true"
              initial={false}
              whileHover={quiet ? undefined : { y: -5, rotate: 8 }}
              style={{ backgroundPosition: `${list.indexOf(t) * 20}% center` }}
            />
            <small>{t.left ? `${t.left} of 50 left` : "Full"}</small>
            <h3>{t.title}</h3>
            <p>{t.instructor}</p>
            <p>
              {formatDateTime(t.start)} IST ·{" "}
              {Math.round((Date.parse(t.end) - Date.parse(t.start)) / 60000)}{" "}
              min
            </p>
            <p>Requirements: {t.prerequisites}</p>
            <a href={venueUrl(t.venue)}>
              <MapPin size={16} />
              {t.venue}
            </a>
          </article>
        ))}
      </div>
      {!matches.length && <p role="status">No match. Try another topic.</p>}
      <p>
        Choose one workshop on the registration form. Availability is checked
        again when you submit.
      </p>
      {action.href !== "/infinia" && (
        <a className="trackLink" href={action.href}>
          {action.label}
          <ArrowUpRight size={18} />
        </a>
      )}
    </div>
  );
}
// Enhance the static poster without replacing its game canvases, dialogs or focus.
export function Launch({ host }: { host: RefObject<HTMLDivElement | null> }) {
  const { action, workshops, notice, mode, workshopState } = useFestival(true);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const released = !!workshops?.length;
  useEffect(() => {
    const root = host.current;
    if (!root) return;
    const fallback = action.href === "/infinia";
    const full = mode === "sold out";
    const past =
      mode === "archived" || mode === "post-event" || workshopState === "ended";
    const target = fallback
      ? full
        ? "#workshop"
        : past
          ? "/my-infinia"
          : mode === "live"
            ? "/infinia/campus"
            : launch.calendar
      : action.href;
    const label = fallback
      ? full
        ? "Sold out · Workshops"
        : past
          ? "My INFINIA"
          : mode === "live"
            ? "Campus map"
            : "Save the dates"
      : action.label.split(" • ")[0]!;
    root.querySelectorAll<HTMLAnchorElement>("[data-pass]").forEach((a) => {
      a.href = target;
      a.querySelector("span")!.textContent = label;
      a.setAttribute("aria-label", fallback ? label : action.label);
      a.toggleAttribute("data-calendar", target === launch.calendar);
    });
    root.querySelectorAll("[data-opening]").forEach((p) => {
      p.textContent = notice || "Registration opens 30 December 2026";
    });
    const node = root.querySelector<HTMLElement>("#trackList")!;
    const preview = node.querySelector<HTMLElement>(".soon")!;
    preview.hidden = released;
    if (!released) {
      const upcoming = !workshopState || workshopState === "soon";
      preview.querySelector("strong")!.textContent = upcoming
        ? "Coming soon"
        : past
          ? "Workshops complete"
          : workshopState === "offline"
            ? "Status unavailable"
            : workshopState === "paused"
              ? "Registration paused"
              : "Registration closed";
      preview.querySelector("p")!.textContent = upcoming
        ? "Six workshops · 50 seats each. Choose one when you register."
        : past
          ? "Check your attendance and recap in My INFINIA."
          : "Already registered? Your workshop details are in My INFINIA.";
    }
    setSlot(node);
  }, [action, notice, host, released, mode, workshopState]);
  return slot && released
    ? createPortal(<Tracks list={workshops} action={action} />, slot)
    : null;
}
