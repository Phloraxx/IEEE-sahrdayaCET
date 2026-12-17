import { memo, useEffect, useRef } from "react";
import { CanonicalLink } from "@/components/CanonicalLink";
import markup from "@/features/infinia/festival.html?raw";
import "@/features/infinia/festival.css";
import { APP_URL } from "@/lib/constants";
import { INFINIA_DESCRIPTION as description } from "@/lib/infinia";
export const meta = () => [
  { title: "INFINIA 3.0 | IEEE Sahrdaya" },
  { name: "description", content: description },
  { property: "og:title", content: "INFINIA 3.0 | IEEE Sahrdaya Student Branch" },
  { property: "og:description", content: description },
  { property: "og:url", content: `${APP_URL}/infinia` },
  { property: "og:image", content: `${APP_URL}/infinia-og.png` },
  { name: "twitter:card", content: "summary_large_image" },
  { name: "twitter:title", content: "INFINIA 3.0 | IEEE Sahrdaya Student Branch" },
  { name: "twitter:description", content: description },
  { name: "twitter:image", content: `${APP_URL}/infinia-og.png` },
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
