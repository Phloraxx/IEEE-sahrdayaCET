import { useState } from "react";
import { Mail, Phone, Globe2 } from "lucide-react";
import { Instagram, Linkedin } from "@/components/icons";
import { DragCarousel } from "@/components/Execom";
import { personInitials } from "@/lib/society-presentation";
import { buildSrcSet } from "@/lib/image-srcset";
import type { loader } from "@/routes/societies";

type Members = Awaited<ReturnType<typeof loader>>[number]["members"];
export function MemberCard({
  member: m,
  core = false,
  duplicate = false,
}: {
  member: Members[number];
  core?: boolean;
  duplicate?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  const tabIndex = duplicate ? -1 : undefined;
  return (
    <figure>
      <div>
        {core && m.position && <span className="sb-badge">{m.position}</span>}
        {m.photoUrl && !broken ? (
          <img
            src={m.photoUrl}
            srcSet={buildSrcSet(m.photoUrl)}
            sizes={
              core
                ? "(min-width: 640px) 270px, 200px"
                : "(max-width:767px) 44vw, 22vw"
            }
            alt=""
            draggable={false}
            loading="lazy"
            decoding="async"
            onError={() => setBroken(true)}
          />
        ) : (
          personInitials(m.name)
        )}
        <div className="sb-contact">
          {m.email && (
            <a
              href={`mailto:${m.email}`}
              title={m.email}
              aria-label={`Email ${m.name}`}
              tabIndex={tabIndex}
            >
              <Mail />
            </a>
          )}
          {m.phone && (
            <a
              href={`tel:${m.phone.replace(/[^+\d]/g, "")}`}
              title={m.phone}
              aria-label={`Call ${m.name}`}
              tabIndex={tabIndex}
            >
              <Phone />
            </a>
          )}
          {(
            [
              ["Portfolio", m.portfolio, Globe2],
              ["LinkedIn", m.linkedin, Linkedin],
              ["Instagram", m.instagram, Instagram],
            ] as const
          ).map(
            ([label, url, Icon]) =>
              url &&
              /^https?:\/\//i.test(url) && (
                <a
                  key={label}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={label}
                  aria-label={`Visit ${m.name}'s ${label}`}
                  tabIndex={tabIndex}
                >
                  <Icon />
                </a>
              ),
          )}
        </div>
      </div>
      <figcaption>
        <strong>{m.name}</strong>
        {!core && m.position}
      </figcaption>
    </figure>
  );
}
export function CoreTeam({ members }: { members: Members }) {
  return (
    <div className="sb-roster">
      <DragCarousel
        members={members}
        controls={false}
        renderCard={(member, _, duplicate) => (
          <MemberCard member={member} core duplicate={duplicate} />
        )}
      />
    </div>
  );
}
