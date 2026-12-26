import { PlanetMonitor } from "./PlanetMonitor";
import { useEffect, useState, type RefObject } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { createPortal } from "react-dom";
import { useFestival, type Workshop } from "./Action";
import { launch, workshopRequirements } from "@/lib/festival";
import { formatDateTime } from "@/lib/dates";
import { MapPin } from "lucide-react";
import { CampusAtlas } from "./CampusAtlas";
import { venueUrl } from "./venues";
import "./launch.css";

function Tracks({
  list,
  action,
}: {
  list?: Workshop[];
  action: { href: string; label: string };
}) {
  const [active, select] = useState<string>();
  const quiet = useReducedMotion();
  const track = list?.find((t) => t.id === active);
  return (
    <div className="machineDeck">
      <ol className="labPosters">
        {Array.from({ length: launch.workshops }, (_, i) => {
          const item = list?.[i];
          const art = (
            <>
              <PlanetMonitor planet={i} teaser={!item} />
              <span className="trackCaption">
                {item?.title || `Track 0${i + 1}`}
              </span>
              {item && (
                <small>
                  {item.left == null
                    ? "View details"
                    : item.left
                      ? `${item.left} left`
                      : "Full"}
                </small>
              )}
            </>
          );
          return (
            <motion.li
              key={i}
              initial={quiet ? false : { y: 8, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: quiet ? 0 : i * 0.045 }}
            >
              {item ? (
                <button
                  type="button"
                  aria-pressed={track?.id === item.id}
                  onClick={() => select(item.id)}
                >
                  {art}
                </button>
              ) : (
                art
              )}
            </motion.li>
          );
        })}
      </ol>
      {list && (
        <div className="labReadout" aria-live="polite">
          {track ? (
            <motion.div
              key={track.id}
              initial={quiet ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <strong>{track.title}</strong>
              {track.instructor && ` · ${track.instructor}`}
              {workshopRequirements(track.prerequisites) && (
                <p>Requirements: {track.prerequisites}</p>
              )}
              {track.start && track.end && (
                <p>
                  {formatDateTime(track.start)} IST ·{" "}
                  {Math.round(
                    (Date.parse(track.end) - Date.parse(track.start)) / 60000,
                  )}{" "}
                  min
                </p>
              )}
              {track.venue && (
                <a href={venueUrl(track.venue)}>
                  <MapPin size={15} />
                  {track.venue}
                </a>
              )}
            </motion.div>
          ) : (
            <p>Pick a track to see the details.</p>
          )}
          {action.href !== "/infinia" && (
            <a className="trackLink" href={action.href}>
              {action.label.split(" • ")[0]}
            </a>
          )}
        </div>
      )}
    </div>
  );
}
// Enhance the static poster without replacing its game canvases, dialogs or focus.
export function Launch({ host }: { host: RefObject<HTMLDivElement | null> }) {
  const { action, workshops, notice, mode, workshopState } = useFestival(true);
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
    const shortcut = root.querySelector<HTMLAnchorElement>(
      '#start a[href="#workshop"]',
    );
    const openLab = (event: MouseEvent) => {
      if (
        button.hidden ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      event.preventDefault();
      show();
    };
    shortcut?.addEventListener("click", openLab);
    button.addEventListener("click", show);
    dialog.addEventListener("click", dismiss);
    dialog.addEventListener("close", hide);
    setSlot(root.querySelector<HTMLElement>("#trackContent"));
    setAtlas(root.querySelector<HTMLElement>("#campusAtlas"));
    return () => {
      shortcut?.removeEventListener("click", openLab);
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
    const primary = root.querySelector<HTMLAnchorElement>("#start .go")!;
    const explore = root.querySelector<HTMLAnchorElement>(".heroExplore")!;
    const actionable = !fallback || past || mode === "live";
    explore.hidden = !actionable;
    primary.href = actionable ? target : "#ask";
    primary.querySelector("span")!.textContent = actionable
      ? label === "Register for INFINIA"
        ? "Register now"
        : label
      : "Explore the fest";
    const warning=root.querySelector('[data-pilot-warning]') ?? document.createElement('p');
    warning.setAttribute('data-pilot-warning','');
    warning.textContent=notice?.includes('Real UPI')?notice:'';
    if(warning.textContent)primary.parentElement!.after(warning);
    else warning.remove();
    primary.toggleAttribute("data-forward", actionable);
    root.querySelectorAll<HTMLAnchorElement>("[data-pass]").forEach((a) => {
      const hero = a.classList.contains("heroPass");
      if (hero) a.hidden = target === launch.calendar;
      if (hero && a.hidden) return;
      a.href = target;
      a.querySelector("span")!.textContent =
        hero && label === "Register for INFINIA" ? "Register" : label;
      a.setAttribute("aria-label", fallback ? label : action.label);
      a.toggleAttribute("data-calendar", target === launch.calendar);
    });
    root.querySelectorAll("[data-opening]").forEach((p) => {
      p.textContent = notice || "Registration coming soon";
    });
    const node = root.querySelector<HTMLElement>("#trackList")!;
    const preview = node.querySelector<HTMLElement>(".soon")!;
    preview.hidden = released;
    const button = root.querySelector<HTMLButtonElement>("#showTracks")!;
    button.hidden = !preview.hidden;
    if (!preview.hidden) {
      node.querySelector<HTMLDialogElement>("dialog")!.close();
      preview.querySelector("strong")!.textContent = soon ? "Six tracks" : past
        ? "Workshops complete"
        : workshopState === "offline"
          ? "Status unavailable"
          : workshopState === "paused"
            ? "Registration paused"
            : "Registration closed";
      preview.querySelector("p")!.textContent = soon ? "Workshop details coming soon." : past
        ? "Check your attendance and recap in My INFINIA."
        : "See My INFINIA for your workshop.";
    }
    // Keep the original animated heading for the teaser, not an open or past lab.
    const title = root.querySelector<HTMLElement>("#decode")!;
    const labTitle = soon ? "The lab opens soon." : "Workshops";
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
          released || soon ? (
            <Tracks list={released ? workshops : undefined} action={action} />
          ) : null,
          slot,
        )}
      {atlas && createPortal(<CampusAtlas />, atlas)}
    </>
  );
}
