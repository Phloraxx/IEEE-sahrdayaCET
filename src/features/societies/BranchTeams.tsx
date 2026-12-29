import { type CSSProperties, type PropsWithChildren, useRef } from "react";
import {
  motion,
  useScroll,
  useSpring,
  useTransform,
  useReducedMotion,
} from "framer-motion";
import { Marquee } from "@/components/ui/marquee";
import { buildSrcSet } from "@/lib/image-srcset";
import { personInitials } from "@/lib/society-presentation";
import type { loader } from "@/routes/teams";
import { Gallery } from "./Gallery";
import { MemberCard } from "./Team";
import { Portrait } from "./Portrait";

type Groups = Awaited<ReturnType<typeof loader>>;
const colours: Record<string, string> = {
  "core-team": "#0c2555",
  tech: "#133cca",
  epd: "#095744",
  media: "#19191e",
  ec: "#b93217",
  design: "#f8a7cf",
  content: "#ffdf60",
  documentation: "#eee9da",
  qrt: "#562c98",
};
const labels: Record<string, string> = {
  "core-team": "Core",
  tech: "Tech",
  epd: "EPD",
  qrt: "QRT",
  content: "Content",
  ec: "EC",
  documentation: "Docs",
};
const colour = (id: string) => colours[id] ?? "#102a52";

// Keep Motion out of the shared Societies page bundle.
function TeamOrbit({ children }: PropsWithChildren) {
  const reduced = useReducedMotion();
  const swivel = useSpring(0, { stiffness: 74, damping: 16 });
  const spread = useSpring(1, { stiffness: 94, damping: 15 });
  return (
    <g
      onPointerMove={
        !reduced
          ? (event) => {
              if (event.pointerType !== "mouse") return;
              const box = event.currentTarget.getBoundingClientRect();
              const x = (event.clientX - box.left) / box.width - 0.5;
              const y = (event.clientY - box.top) / box.height - 0.5;
              swivel.set(62 * x);
              spread.set(1.045 - Math.hypot(x, y) * 0.16);
            }
          : undefined
      }
      onPointerLeave={() => {
        swivel.set(0);
        spread.set(1);
      }}
    >
      <circle r="265" fill="transparent" />
      <motion.g style={{ rotate: swivel, scale: spread }}>{children}</motion.g>
    </g>
  );
}
function Film({ groups }: { groups: Groups }) {
  const photos = groups
    .flatMap((g) => g.members)
    .filter((m) => m.photoUrl)
    .slice(0, 22);
  if (!photos.length) return null;
  return (
    <Marquee
      aria-hidden="true"
      pauseOnHover
      className="sb-film"
      repeat={Math.max(3, Math.ceil(34 / photos.length) + 1)}
      style={{ "--duration": `${photos.length * 3.6}s` } as CSSProperties}
    >
      {photos.map((m) => (
        <span key={m.id}>
          <Portrait
            src={m.photoUrl}
            srcSet={buildSrcSet(m.photoUrl)}
            sizes="74px"
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            fallback={personInitials(m.name)}
          />
        </span>
      ))}
    </Marquee>
  );
}

// A scroll-driven print made of the same small strokes as the hero's orbit.
function Rosette({ index }: { index: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  });
  const turn = useTransform(scrollYProgress, [0, 1], [-52, 80]);
  const reduced = useReducedMotion();
  return (
    <div className="sb-print" ref={ref} aria-hidden="true">
      <svg viewBox="-85 -85 170 170">
        <motion.g
          style={{ rotate: reduced ? 0 : turn }}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
        >
          {Array.from({ length: 26 }, (_, n) => (
            <ellipse
              key={n}
              cx={12 + (index % 4) * 4}
              rx={54 - (index % 4) * 4}
              ry={14 + (index % 5) * 5}
              transform={`rotate(${(n * 360) / 26})`}
            />
          ))}
        </motion.g>
      </svg>
    </div>
  );
}

function Section({ group, index }: { group: Groups[number]; index: number }) {
  const { id, name, members } = group;
  const reduced = useReducedMotion();
  const light = ["design", "documentation", "content"].includes(id);
  return (
    <section
      id={id}
      className="sb-chapter sb-group"
      aria-labelledby={`title-${id}`}
      style={
        {
          "--paper": colour(id),
          "--ink": light ? "#151518" : "#fffdf6",
        } as CSSProperties
      }
    >
      <div className="sb-info">
        <Rosette index={index} />
        <h2 id={`title-${id}`}>{name}</h2>
      </div>
      <div className="sb-roster">
        {members.map((member, i) => (
          <motion.article
            key={member.id}
            initial={false}
            whileInView={
              reduced
                ? undefined
                : { y: [i % 2 ? 48 : 26, 0], rotate: [i % 2 ? 2 : -2, 0] }
            }
            viewport={{ once: true, amount: 0.06 }}
            transition={{
              duration: 0.72,
              delay: (i % 2) * 0.07,
              ease: [0.16, 1, 0.3, 1],
            }}
          >
            <MemberCard
              member={{ ...member, email: undefined, phone: undefined }}
            />
          </motion.article>
        ))}
      </div>
    </section>
  );
}

export function Teams({ groups }: { groups: Groups }) {
  return (
    <Gallery
      teams
      OrbitFrame={TeamOrbit}
      firstColour={colour(groups[0]?.id ?? "")}
      strip={<Film groups={groups} />}
      chapters={groups.map((g) => ({
        anchor: g.id,
        name: g.name,
        label: labels[g.id] ?? g.name,
      }))}
    >
      {groups.map((group, index) => (
        <Section key={group.id} group={group} index={index} />
      ))}
      {!groups.length && <p className="p-10">No branch teams published yet.</p>}
    </Gallery>
  );
}
