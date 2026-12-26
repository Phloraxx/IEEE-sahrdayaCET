import { motion, useReducedMotion } from "framer-motion";
import { Mail, Phone, Globe2 } from "lucide-react";
import { Instagram, Linkedin } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { personInitials } from "@/lib/society-presentation";
import { buildSrcSet } from "@/lib/image-srcset";
import type { loader } from "@/routes/teams";

import { Portrait } from "./Portrait";
import "./directory.css";

type Groups = Awaited<ReturnType<typeof loader>>;
type Person = Groups[number]["members"][number] & {
  phone?: string;
  email?: string;
};
export function People({ members }: { members: Person[] }) {
  const reduce = useReducedMotion();
  return (
    <div className="dir-roster">
      {members.map((m) => {
        const links = [
          ["Email", m.email ? `mailto:${m.email}` : "", Mail],
          [
            "Call",
            m.phone ? `tel:${m.phone.replace(/[^+\d]/g, "")}` : "",
            Phone,
          ],
          ["Portfolio", m.portfolio, Globe2],
          ["LinkedIn", m.linkedin, Linkedin],
          ["Instagram", m.instagram, Instagram],
        ] as const;
        return (
          <motion.article
            key={m.id}
            tabIndex={-1}
            id={`member-${encodeURIComponent(m.id)}`}
            className="scroll-mt-32"
            whileHover={reduce ? undefined : { y: -3 }}
          >
            <div className="dir-photo">
              <Portrait
                key={m.photoUrl}
                src={m.photoUrl}
                alt=""
                loading="lazy"
                decoding="async"
                srcSet={buildSrcSet(m.photoUrl)}
                sizes="(min-width:1024px) 245px, (min-width:640px) 30vw, 44vw"
                fallback={<span aria-hidden>{personInitials(m.name)}</span>}
              />
            </div>
            <h3>{m.name}</h3>
            <p>{m.position}</p>
            <div className="flex flex-wrap">
              {links.map(
                ([label, url, Icon]) =>
                  url &&
                  /^(?:https?:\/\/|mailto:|tel:)/i.test(url) && (
                    <Button
                      asChild
                      className="size-10 rounded-full text-ieee-blue"
                      variant="ghost"
                      key={label}
                    >
                      <a
                        href={url}
                        target={url.startsWith("http") ? "_blank" : undefined}
                        rel="noopener noreferrer"
                        aria-label={
                          label === "Portfolio"
                            ? `Visit ${m.name}'s Portfolio`
                            : `${label} ${m.name}`
                        }
                        title={label}
                      >
                        <Icon />
                      </a>
                    </Button>
                  ),
              )}
            </div>
          </motion.article>
        );
      })}
    </div>
  );
}
