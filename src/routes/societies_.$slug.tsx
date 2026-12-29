import { isBranch } from "@/lib/branch-teams";
import { APP_URL } from "@/lib/constants";
import { publicMeta } from "@/lib/public-meta";
import { redirect, type LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { CanonicalLink } from "@/components/CanonicalLink";
import { SocietyDetailView } from "@/components/societies/SocietyDetailView";
import { AppProviders } from "@/components/app-providers";
import { htmlToPlainText } from "@/lib/rich-text";
import { fetchSocieties } from "@/server/public/societies.server";
import { fetchSocietyData, type SocietyPageData } from "@/server/public/society-detail.server";
import type { Society } from "@/types";

type SocietyDetailLoaderData = {
  page: SocietyPageData;
  directory: Society[];
};

function absoluteImage(value: string) {
  if (!value) return `${APP_URL}/og.png`;
  return value.startsWith("http") ? value : `${APP_URL}${value}`;
}

export const meta = ({ data }: { data?: SocietyDetailLoaderData }) => {
  const society = data?.page.society;
  if (!society) return [{ title: "Society not found | IEEE Sahrdaya" }, { name: "robots", content: "noindex" }];
  const { name, slug, bannerUrl, logoUrl } = society;
  const bio = htmlToPlainText(society.bio || "");
  return publicMeta({
    path: `/societies/${slug}`,
    title: `${name} | IEEE Sahrdaya`,
    description: `${name} at IEEE Sahrdaya Student Branch. ${bio || "Explore student leadership and technical activities in Kodakara."}`,
    image: absoluteImage(bannerUrl || logoUrl || ""),
    imageAlt: `${name} ${bannerUrl ? "banner" : "logo"}`,
    parent: { name: "Societies & Affinity Groups", path: "/societies" },
  });
};

export async function loader({ params }: LoaderFunctionArgs): Promise<SocietyDetailLoaderData> {
  if (!params.slug) throw new Response("Society not found", { status: 404 });
  // fetchSocietyData lowercases before lookup, so an uppercase spelling used
  // to answer 200 as a duplicate. Redirect it to the canonical slug.
  if (params.slug !== params.slug.toLowerCase()) {
    throw redirect(`/societies/${params.slug.toLowerCase()}`, 301);
  }
  if (isBranch(params.slug)) throw redirect("/teams", 301);
  const page = await fetchSocietyData(params.slug);

  const directoryResult = (await fetchSocieties()).filter(s => !isBranch(s.slug));
  const directory = directoryResult.length > 0
    ? directoryResult
    : [{ id: page.society.id, name: page.society.name, slug: page.society.slug, bio: page.society.bio, logoUrl: page.society.logoUrl }];

  return { page, directory };
}

export default function SocietyPage() {
  const data = useLoaderData<typeof loader>();
  const society = data.page.society;
  const organizationSchema = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: society.name,
    url: `${APP_URL}/societies/${society.slug}`,
    parentOrganization: { "@id": `${APP_URL}/#organization`, "@type": "Organization", name: "IEEE Sahrdaya Student Branch", url: APP_URL },
    ...(society.logoUrl ? { logo: absoluteImage(society.logoUrl) } : {}),
  };

  return (
    <>
      <CanonicalLink path={`/societies/${society.slug}`} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationSchema).replace(/</g, "\\u003c") }} />
      <AppProviders toaster={false}>
        <SocietyDetailView page={data.page} directory={data.directory} />
      </AppProviders>
    </>
  );
}
