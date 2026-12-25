import { useEffect, useState, type RefObject } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { createPortal } from "react-dom";
import { useFestival, type Workshop } from "./Action";
import { launch } from "@/lib/festival";
import { formatDateTime } from "@/lib/dates";
import { MapPin, ArrowUpRight } from "lucide-react";
import { CampusAtlas } from "./CampusAtlas";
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
            {t.start && t.end && (
              <p>
                {formatDateTime(t.start)} IST ·{" "}
                {Math.round((Date.parse(t.end) - Date.parse(t.start)) / 60000)}{" "}
                min
              </p>
            )}
            <p>Requirements: {t.prerequisites}</p>
            {t.venue && (
              <a href={venueUrl(t.venue)}>
                <MapPin size={16} />
                {t.venue}
              </a>
            )}
          </article>
        ))}
      </div>
      {!matches.length && <p role="status">No match. Try another topic.</p>}
      <p>Choose one workshop when you register. Your choice is final.</p>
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
  const quiet = useReducedMotion();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [atlas, setAtlas] = useState<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);
  const released = !!workshops?.length;
  const soon = !released && (!workshopState || workshopState === "soon");
  useEffect(() => {
    const root = host.current;
    if (!root) return;
    const dialog = root.querySelector<HTMLDialogElement>("#labWindow")!;
    const button = root.querySelector<HTMLButtonElement>("#showTracks")!;
    const hide = () => setVisible(false);
    const show = () => {
      setVisible(true);
      dialog.showModal();
      dialog.scrollTop = 0;
    };
    const dismiss = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (
        event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom
      )
        dialog.close();
    };
    button.addEventListener("click", show);
    dialog.addEventListener("click", dismiss);
    dialog.addEventListener("close", hide);
    setSlot(root.querySelector<HTMLElement>("#trackContent"));
    setAtlas(root.querySelector<HTMLElement>("#campusAtlas"));
    return () => {
      button.removeEventListener("click", show);
      dialog.removeEventListener("click", dismiss);
      dialog.removeEventListener("close", hide);
      dialog.close();
    };
  }, [host]);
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
            ? "/infinia#campus"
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
      if (a.closest("#start") && target === launch.calendar) {
        a.href = "#ask";
        a.querySelector("span")!.textContent = "Explore the fest";
        a.removeAttribute("aria-label");
        return;
      }
      a.href = target;
      a.querySelector("span")!.textContent = label;
      a.setAttribute("aria-label", fallback ? label : action.label);
      a.toggleAttribute("data-calendar", target === launch.calendar);
    });
    root.querySelectorAll("[data-opening]").forEach((p) => {
      p.textContent = notice || "Registration coming soon";
    });
    const node = root.querySelector<HTMLElement>("#trackList")!;
    const preview = node.querySelector<HTMLElement>(".soon")!;
    preview.hidden = released || soon;
    const button = root.querySelector<HTMLButtonElement>("#showTracks")!;
    button.hidden = !preview.hidden;
    if (!preview.hidden) {
      node.querySelector<HTMLDialogElement>("dialog")!.close();
      preview.querySelector("strong")!.textContent = past
        ? "Workshops complete"
        : workshopState === "offline"
          ? "Status unavailable"
          : workshopState === "paused"
            ? "Registration paused"
            : "Registration closed";
      preview.querySelector("p")!.textContent = past
        ? "Check your attendance and recap in My INFINIA."
        : "Already registered? Your workshop details are in My INFINIA.";
    }
    // Keep the original animated heading for the teaser, not an open or past lab.
    const title = root.querySelector<HTMLElement>("#decode")!;
    const labTitle = soon ? "The lab opens soon." : "Hands-on workshops.";
    title.hidden = !soon;
    const altTitle = root.querySelector<HTMLElement>("#releasedTitle")!;
    altTitle.hidden = soon;
    root
      .querySelector("#workshop")!
      .setAttribute("aria-labelledby", soon ? title.id : altTitle.id);
    button.setAttribute("aria-description", labTitle);
  }, [action, notice, host, released, mode, workshopState, soon]);
  return (
    <>
      {visible &&
        slot &&
        createPortal(
          released ? (
            <Tracks list={workshops} action={action} />
          ) : soon ? (
            <ol className="labPosters">
              {Array.from({ length: launch.workshops }, (_, i) => (
                <motion.li
                  key={i}
                  initial={quiet ? false : { y: 8, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: quiet ? 0 : i * 0.045 }}
                >
                  <div className="crt">
                    <div>
                      <i
                        aria-hidden="true"
                        style={{ backgroundPosition: `${20 * i}% center` }}
                      />
                      <strong>Coming soon</strong>
                    </div>
                  </div>
                  <span>Track 0{i + 1}</span>
                </motion.li>
              ))}
            </ol>
          ) : null,
          slot,
        )}
      {atlas && createPortal(<CampusAtlas />, atlas)}
    </>
  );
}
