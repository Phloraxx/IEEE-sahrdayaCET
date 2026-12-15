import { Link } from "react-router";

export function EventsCover() {
  return (
    <header className="programme-cover">
      <div className="programme-sky" aria-hidden="true">
        <div className="programme-galaxy"><i /></div>
        <div className="programme-moon" />
        <div className="programme-planet" />
        <div className="programme-star" />
      </div>
      <div className="programme-intro">
        <h1>Events</h1>
      </div>
      <Link to="/infinia" className="programme-teaser">
        INFINIA 3.0 <span>Coming soon</span>
      </Link>
    </header>
  );
}
