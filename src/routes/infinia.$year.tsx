import { publicMeta } from "@/lib/public-meta";
import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { InfiniaShowcase } from "@/components/InfiniaShowcase";
import { INFINIA } from "@/lib/infinia";
export function loader({ params }: LoaderFunctionArgs) {
  const edition = INFINIA.editions.find(edition => edition.year === params.year);
  if (!edition) throw new Response("Infinia edition not found", { status: 404 });
  return { edition };
}
export const meta = ({ data }: { data?: ReturnType<typeof loader> }) => {
  if (!data) return [{ title: "Edition not found | IEEE Sahrdaya" }, { name: "robots", content: "noindex" }];
  const { edition } = data;
  return publicMeta({
    path: `/infinia/${edition.year}`,
    title: `${edition.title} (${edition.year}) | IEEE Sahrdaya`,
    socialTitle: `${edition.title} · ${edition.year}`,
    description: edition.year === "2024"
      ? "TechX Infinia 2024 archive: revisit nine workshop tracks, four expos and STEM outreach at Sahrdaya in September 2024."
      : edition.summary,
    image: edition.image?.src,
    imageAlt: edition.image?.alt,
    parent: { name: "INFINIA", path: "/infinia" },
  });
};
export default function InfiniaEditionPage() {
  const { edition } = useLoaderData<typeof loader>();
  return <InfiniaShowcase year={edition.year} />;
}
