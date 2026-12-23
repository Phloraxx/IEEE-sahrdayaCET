import {FestivalAction} from "@/features/infinia/Action";
import {useLoaderData, Link} from "react-router";
import {festivalPublic} from "@/server/public/festival.server";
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
export const loader=()=>festivalPublic();
export default function InfiniaPage() {
 const {entries,mode}=useLoaderData<typeof loader>();
  return (
    <>
      <CanonicalLink path="/infinia" />
      <div className="bg-[#150d33]"><FestivalAction placement="page"/><Festival />
      <section id="festival-news" className="mx-auto max-w-3xl space-y-6 px-6 pt-16 pb-36 text-white">
      <span className="text-sm font-bold uppercase tracking-widest text-violet-200">INFINIA 3.0 / {mode}</span>
      <h2 className="text-4xl font-semibold">Festival updates</h2>
      {!entries.some(x=>x.section==='Pass terms')&&<p>Pass details coming soon. Saving a plan does not reserve a seat.</p>}
      {!entries.some(x=>x.section==='Speakers')&&<p>Speaker lineup coming soon.</p>}
      {entries.map((x,i)=><article key={i} className="border-t border-violet-300/30 pt-5"><h3 className="mb-2 font-bold text-violet-200">{x.section}</h3><p className="whitespace-pre-wrap wrap-anywhere">{x.copy}</p></article>)}
      <Link className="inline-block underline" to="/contact">Contact organisers ↗</Link></section></div>
    </>
  );
}
