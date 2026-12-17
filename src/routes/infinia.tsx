import { publicMeta } from "@/lib/public-meta";
import { memo, useEffect, useRef } from "react";
import { CanonicalLink } from "@/components/CanonicalLink";
import markup from "@/features/infinia/festival.html?raw";
import "@/features/infinia/festival.css";
import { INFINIA_DESCRIPTION as description } from "@/lib/infinia";
export const meta = () => publicMeta({
  path: "/infinia",
  title: "INFINIA 3.0 | IEEE Sahrdaya",
  description,
  socialTitle: "INFINIA 3.0 | IEEE Sahrdaya Student Branch",
  image: "/infinia-og.png",
  imageAlt: "Violet INFINIA 3.0 wordmark and infinity emblem on a dark background",
});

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
