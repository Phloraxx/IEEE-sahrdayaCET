import { publicMeta } from "@/lib/public-meta";
import { useLoaderData } from "react-router";
import { htmlToPlainText } from "@/lib/rich-text";
import { CanonicalLink } from "@/components/CanonicalLink";
import {
  fetchSocietyData,
  type SocietyPageData,
} from "@/server/public/society-detail.server";
import { WIEPage } from "@/features/societies/wie/WIEPage";
import { AppProviders } from "@/components/app-providers";

export async function loader(): Promise<SocietyPageData> {
  return fetchSocietyData("wie");
}

export const meta = ({ data }: { data?: SocietyPageData }) => {
  const title =
    "IEEE Women in Engineering Sahrdaya | Activities, Team and Community";
  const description = data?.society.bio
    ? htmlToPlainText(data.society.bio)
    : "Explore IEEE Women in Engineering at Sahrdaya—technical programmes, leadership initiatives, recent activities and the current WIE team.";
  return publicMeta({
    path: "/societies/wie",
    title,
    description,
    image: "/images/wie/ieee-wie-official-background.webp",
    imageAlt: "IEEE Women in Engineering",
    parent: { name: "Societies & Affinity Groups", path: "/societies" },
  });
};

export default function WIESocietyRoute() {
  const data = useLoaderData<typeof loader>();
  return (
    <>
      <CanonicalLink path="/societies/wie" />
      <AppProviders toaster={false}>
        <WIEPage data={data} />
      </AppProviders>
    </>
  );
}
