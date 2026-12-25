import {venues} from "@/features/infinia/venues";
import { publicMeta } from "@/lib/public-meta";
import { Launch } from "@/features/infinia/Launch";
import { launch } from "@/lib/festival";
import { memo, useEffect, useRef } from "react";
import { CanonicalLink } from "@/components/CanonicalLink";
import markup from "@/features/infinia/festival.html?raw";
import "@fontsource-variable/manrope";
import "@/features/infinia/festival.css";
import "@/features/infinia/controls.css";
import { INFINIA_DESCRIPTION as description } from "@/lib/infinia";
import { APP_URL } from "@/lib/constants";

// Dates are confirmed; do not invent times, price or availability.
export const meta = () => [
  ...publicMeta({
    path: "/infinia",
    title:
      "INFINIA 3.0 · 16–17 January 2027 – Tech Fest in Thrissur, Kerala | IEEE Sahrdaya",
    description,
    socialTitle:
      "INFINIA 3.0 · 16–17 January 2027 | IEEE Sahrdaya Student Branch",
    image: "/media/infinia/3/announcement.png",
    imageAlt: "INFINIA 3.0 • 16–17 January 2027 at Sahrdaya, Kodakara",
  }),
  {
    "script:ld+json": {
      "@context": "https://schema.org",
      "@type": "Event",
      startDate: launch.start,
      endDate: launch.end,
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      name: "INFINIA 3.0",
      url: `${APP_URL}/infinia`,
      description,
      image: `${APP_URL}/media/infinia/3/announcement.png`,
      organizer: { "@id": `${APP_URL}/#organization` },
      location: {
        "@type": "Place",
        name: "Sahrdaya College of Engineering and Technology",
        address: "Kodakara, Thrissur, Kerala, India",
      },
    },
  },
];

// The template is a script-free, repository-owned static import. No CMS, URL or
// visitor input enters the HTML. Keep it stable while the router updates the dock.
const template=markup.replace('<!--venueFallback-->',`<details id="directory"><summary class="campus-link">Floor directory</summary>${venues.map(v=>`<article id="block-${v.id}"><strong>${v.name}</strong>${v.floors.map(([f,r])=>`<p>${f} floor · ${r}</p>`).join('')}</article>`).join('')}</details>`);
const Festival = memo(function Festival() {
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    void import("@/features/infinia/experience.js").then(
      ({ mountFestival }) => {
        if (!controller.signal.aborted && page.current)
          mountFestival(page.current, controller.signal);
      },
    );
    return () => controller.abort();
  }, []);
  return (
    <>
      <div
        className="infinia3"
        ref={page}
        dangerouslySetInnerHTML={{ __html: template }}
      />
      <Launch host={page} />
    </>
  );
});
export default function InfiniaPage() {
  return (
    <>
      <CanonicalLink path="/infinia" />
      <Festival />
    </>
  );
}
