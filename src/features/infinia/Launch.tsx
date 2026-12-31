import { useLocation } from "react-router";
import { registrationLink } from "@/lib/festival-claim";
import { PlanetMonitor } from "./PlanetMonitor";
import { useEffect, useState, type RefObject } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { createPortal } from "react-dom";
import { useFestival, type Workshop } from "./Action";
import { launch, workshopRequirements } from "@/lib/festival";
import { formatDateTime } from "@/lib/dates";
import { ArrowRight, MapPin } from "lucide-react";
import { CampusAtlas } from "./CampusAtlas";
import { venueUrl } from "./venues";
import "./launch.css";
import "./availability.css";

function Tracks({
  list,
  action,
}: {
  list?: Workshop[];
  action: { href: string; label: string };
}) {
  const { search } = useLocation();
  const [active, select] = useState<string>();
  const quiet = useReducedMotion();
  const track = list?.find((t) => t.id === active);
  const booking = action.href.startsWith("/register/") && action.label !== "Join waitlist";
  const unavailable = booking && track?.availability === "Full";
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
                <small data-availability={item.availability}>{item.availability}</small>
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
              {unavailable && <p>This workshop is full. Choose an open track to register.</p>}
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
            <p>Select a workshop to see what you’ll need.</p>
          )}
          {action.href !== "/infinia" && !unavailable && (
            <a className="trackLink" href={registrationLink(action.href, search, booking ? track?.id : undefined)}>
              {booking && track ? "Choose this workshop" : action.label.split(" • ")[0]}
              <ArrowRight size={16} aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
// Enhance the static poster without replacing its game canvases, dialogs or focus.
export function Launch({ host }: { host: RefObject<HTMLDivElement | null> }) {
  const { search } = useLocation();
  const { action, workshops, notice, mode, workshopState, availability } = useFestival(true);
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
      : registrationLink(action.href, search);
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
    const actionable = !fallback || past || mode === "live";
    primary.href = actionable ? target : "#ask";
    primary.querySelector("span")!.textContent = actionable
      ? label === "Register for INFINIA"
        ? "Register now"
        : label
      : "Explore the fest";
    primary.toggleAttribute("data-forward", actionable);
    primary.setAttribute("aria-label", actionable && action.label.includes(" • ") && !fallback ? action.label : primary.textContent!.trim());
    const pass = root.querySelector<HTMLAnchorElement>("#end [data-pass]")!;
    pass.href = target;
    pass.querySelector("span")!.textContent = label;
    pass.setAttribute("aria-label", fallback ? label : action.label);
    pass.toggleAttribute("data-calendar", target === launch.calendar);
    const opening = root.querySelector<HTMLElement>("[data-opening]")!;
    const soldOut = availability === "Full";
    const interest = action.label === "I’m interested";
    const eyebrow = root.querySelector<HTMLElement>("#end .eyebrow")!;
    const signal = root.querySelector<HTMLElement>("#start .passSignal")!;
    const heading = root.querySelector<HTMLElement>("[data-ticket-heading]")!;
    heading.textContent = soldOut && interest ? "Still want to join" : "See you at INFINIA";
    heading.nextElementSibling!.textContent = soldOut && interest ? "?" : ".";
    signal.hidden = !availability || action.href === "/my-infinia" && !interest;
    for (const node of [eyebrow, signal]) {
      if (availability) {
        node.dataset.availability = availability;
        node.textContent = soldOut ? "Sold out" : availability === "Open" ? "Registration open" : "Passes filling fast";
      } else {
        delete node.dataset.availability;
        node.textContent = "Registration";
      }
    }
    opening.textContent = soldOut && action.href === "/my-infinia" && !interest
      ? "" : notice ?? "Registration coming soon";
    opening.hidden = !opening.textContent;
    const node = root.querySelector<HTMLElement>("#trackList")!;
    const preview = node.querySelector<HTMLElement>(".soon")!;
    preview.hidden = released || soon;
    const button = root.querySelector<HTMLButtonElement>("#showTracks")!;
    button.hidden = !released;
    if (!released) node.querySelector<HTMLDialogElement>("dialog")!.close();
    if (!preview.hidden) {
      preview.querySelector("strong")!.textContent = past
        ? "Workshops complete"
        : workshopState === "offline"
          ? "Status unavailable"
          : workshopState === "paused"
            ? "Registration paused"
            : "Registration closed";
      preview.querySelector("p")!.textContent = past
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
  }, [action, notice, host, released, mode, workshopState, soon, search, availability]);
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
