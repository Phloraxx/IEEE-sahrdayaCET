import "./monitor.css";

/** Same six machines on the poster and the boarding screen. */
export function PlanetMonitor({
  planet,
  teaser = false,
}: {
  planet: number;
  teaser?: boolean;
}) {
  return (
    <span className="crt">
      <span className="crtGlass">
        <i
          aria-hidden="true"
          style={{ backgroundPosition: `${20 * planet}% center` }}
        />
        {teaser && <strong>Coming soon</strong>}
      </span>
    </span>
  );
}
