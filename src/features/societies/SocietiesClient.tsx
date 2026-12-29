import { type CSSProperties } from "react";
import { Link } from "react-router";
import { SocietyStrip, logoSrc } from "@/components/SocietyStrip";
import { MemberCard } from "./Team";
import type { loader } from "@/routes/societies";
import { Gallery } from "./Gallery";

type Chapters = Awaited<ReturnType<typeof loader>>["chapters"];
const colours: Record<string, string> = {
  cas: "#151515",
  cs: "#ffb63b",
  css: "#1737be",
  edsoc: "#542b97",
  embs: "#9c175b",
  "ieee-student-branch": "#00629b",
  ies: "#a13710",
  ias: "#c3ef59",
  npss: "#691d48",
  pes: "#006546",
  ras: "#b82231",
  sight: "#ffc652",
  sps: "#005365",
  wie: "#6a2593",
};
const code = (slug: string) =>
  slug === "core-team" ? "Core team" : slug.replace(/^ieee-/, "").toUpperCase();
const number = (n: number) => String(n).padStart(2, "0");
function Chapter({ chapter: c }: { chapter: Chapters[number] }) {
  const summary = c.summary;
  const limit = Math.max(3, c.events.filter((e) => !e.past).length);
  const renderEvents = (events: Chapters[number]["events"]) =>
    events.map((e) => (
      <Link className="sb-event" key={e.slug} to={`/events/${e.slug}`}>
        <span>
          {e.past ? "Archive · " : "Upcoming · "}
          {e.date.slice(0, 10)}
        </span>
        <b>{e.title}</b>
      </Link>
    ));
  const logo = logoSrc(c);
  return (
    <section
      id={c.anchor}
      className={c.core ? "sb-chapter sb-core" : "sb-chapter"}
      aria-labelledby={`title-${c.slug}`}
      style={
        {
          "--paper": c.core ? "#0b2042" : colours[c.slug] || "#103254",
          "--logo-invert": ["cs", "ias", "sight"].includes(c.slug)
            ? "invert(0)"
            : "invert(1)",
          "--ink": ["cs", "ias", "sight"].includes(c.slug)
            ? "#151518"
            : "#fffdf6",
        } as CSSProperties
      }
    >
      <div className="sb-info" id={c.core ? c.slug : undefined}>
        <div className="sb-id">
          <span>
            {c.core ? `IEEE Sahrdaya Student Branch` : `IEEE ${code(c.slug)}`}
          </span>
          {logo && <img src={logo} loading="lazy" alt="" />}
        </div>
        <h2 id={`title-${c.slug}`}>{c.core ? "Core team" : c.name}</h2>
        {!c.core && summary && <p>{summary}</p>}
        {!c.core && c.events[0] && (
          <a className="sb-highlight" href={`#activity-${c.anchor}`}>
            <small>{c.events[0].past ? "Recent activity" : "Coming up"}</small>
            {c.events[0].title} ↓
          </a>
        )}
        {!c.core && (
          <Link className="sb-more" viewTransition to={`/societies/${c.slug}`}>
            Full profile
          </Link>
        )}
      </div>
      <div className="sb-content">
        {!c.core && (
          <h3>
            Execom <span>{number(c.members.length)}</span>
          </h3>
        )}
        {c.members.length ? (
          <div className="sb-roster">
            {c.members.map((m) => (
              <MemberCard key={m.id} member={m} />
            ))}
          </div>
        ) : (
          <p>Committee details are not published yet.</p>
        )}
        {!c.core && (
          <>
            <h3>
              <span id={`activity-${c.anchor}`} className="sb-activity-label">Events</span> <span>{number(c.events.length)}</span>
            </h3>
            {c.events.length ? (
              <>
                {renderEvents(c.events.slice(0, limit))}
                {c.events.length > limit && (
                  <details>
                    <summary className="py-5 cursor-pointer font-semibold">
                      {c.events.length - limit} more past events
                    </summary>
                    {renderEvents(c.events.slice(limit))}
                  </details>
                )}
              </>
            ) : (
              <p>No events published yet.</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
export default function SocietiesClient({ chapters }: { chapters: Chapters }) {
  return (
    <Gallery
      chapters={chapters.map((c) => ({
        anchor: c.anchor,
        name: c.name,
        label: code(c.slug),
      }))}
      firstColour={colours[chapters[0]?.slug ?? ""] || "#103254"}
      strip={<SocietyStrip societies={chapters} surface="photo" className="" />}
    >
      {chapters.map((c) => (
        <Chapter key={c.id} chapter={c} />
      ))}
    </Gallery>
  );
}
