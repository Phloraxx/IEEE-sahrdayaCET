import { Link } from "react-router";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { CampusAtlas } from "@/features/infinia/CampusAtlas";
import { CanonicalLink } from "@/components/CanonicalLink";
import { publicMeta } from "@/lib/public-meta";
import { venues } from "@/features/infinia/venues";
import "@/features/infinia/campus.css";
export const meta = () =>
  publicMeta({
    path: "/infinia/campus",
    title: "Campus guide · INFINIA 3.0 | IEEE Sahrdaya",
    description:
      "Find a classroom, lab or hall at Sahrdaya, Kodakara. Interactive campus map and floor directory.",
  });
const idOf = (n: number) => `block-${n}`;
export default function Campus() {
  return (
    <main className="atlas-page" data-page-content tabIndex={-1}>
      <CanonicalLink path="/infinia/campus" />
      <div className="atlas-shell">
        <header>
          <Link to="/infinia" viewTransition>
            <ArrowLeft size={18} />
            <img
              alt="INFINIA 3.0"
              width="136"
              height="16"
              src="/media/infinia/3/wordmark.svg"
            />
          </Link>
          <a href="#directory">Floor directory ↓</a>
        </header>
        <div className="atlas-title">
          <h1>
            Find your <span>way.</span>
          </h1>
          <p>Sahrdaya · Kodakara</p>
        </div>
        <CampusAtlas />
        <details id="directory" open>
          <summary>Floor directory</summary>
          <p>
            Numbers follow the campus guide. Rooms 1216 and 1217 appear in two
            blocks. Confirm the building with your organiser.
          </p>
          {venues.map((v) => (
            <article id={idOf(v.id)} key={v.id}>
              <h2>
                {v.id} · {v.name}
              </h2>
              <div>
                {v.floors.map(([f, r]) => (
                  <p key={f}>
                    <strong>{f}</strong> · {r}
                  </p>
                ))}
              </div>
            </article>
          ))}
        </details>
        <footer>
          <Link to="/contact">
            Ask about accessible routes <ArrowUpRight size={16} />
          </Link>
          <Link to="/my-infinia">
            My pass <ArrowUpRight size={16} />
          </Link>
        </footer>
      </div>
    </main>
  );
}
