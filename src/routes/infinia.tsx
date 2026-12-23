import { publicMeta } from "@/lib/public-meta";
import { memo, useEffect, useRef } from "react";
import { CanonicalLink } from "@/components/CanonicalLink";
import markup from "@/features/infinia/festival.html?raw";
import "@/features/infinia/festival.css";
import { INFINIA_DESCRIPTION as description } from "@/lib/infinia";
import { APP_URL } from "@/lib/constants";

// The schedule is provisional. Describe the preview without claiming a dated Event.
export const meta = () => [
  ...publicMeta({
    path: "/infinia",
    title: "INFINIA 3.0 – Tech Fest in Thrissur, Kerala | IEEE Sahrdaya",
    description,
    socialTitle: "INFINIA 3.0 | IEEE Sahrdaya Student Branch",
    image: "/infinia-og.png",
    imageAlt: "Violet INFINIA 3.0 wordmark and infinity emblem on a dark background",
  }),
  {
    "script:ld+json": {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: "INFINIA 3.0",
      url: `${APP_URL}/infinia`,
      description,
      image: `${APP_URL}/infinia-og.png`,
      publisher: { "@id": `${APP_URL}/#organization` },
      spatialCoverage: {
        "@type": "Place",
        name: "Sahrdaya College of Engineering and Technology",
        address: "Kodakara, Thrissur, Kerala, India",
      },
    },
  },
];

// The template is a script-free, repository-owned static import. No CMS, URL or
// visitor input enters the HTML. Keep it stable while the router updates the dock.
const Festival = memo(function Festival() {
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    void import("@/features/infinia/experience.js").then(({ mountFestival }) => {
      if (!controller.signal.aborted && page.current) mountFestival(page.current, controller.signal);
    });
    return () => controller.abort();
  }, []);
  return <div className="infinia3" ref={page} dangerouslySetInnerHTML={{ __html: markup }} />;
});
export default function InfiniaPage() {
  return (
    <>
      <CanonicalLink path="/infinia" />
      <Festival />
    </>
  );
}
