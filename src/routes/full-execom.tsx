import { useLoaderData } from "react-router";
import { APP_URL } from "@/lib/constants";
import { fetchExecomData } from "@/server/public/execom.server";
import { publicDataUnavailable } from "@/server/public/errors.server";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import ExecomClient from "@/features/execom/ExecomClient";
import type { ExecomMemberDoc } from "@/types/execom";
import { CanonicalLink } from "@/components/CanonicalLink";

const description = "Meet the IEEE Sahrdaya Student Branch executive committee — browse members across IEEE societies.";

export const meta = () => [
  { title: "Execom Directory | IEEE Sahrdaya Student Branch" },
  { name: "description", content: description },
  { property: "og:title", content: "Execom Directory | IEEE Sahrdaya Student Branch" },
  { property: "og:description", content: description },
  { property: "og:image", content: `${APP_URL}/og.png` },
  { property: "og:url", content: `${APP_URL}/full-execom` },
  { name: "twitter:card", content: "summary_large_image" },
  { name: "twitter:title", content: "Execom Directory | IEEE Sahrdaya Student Branch" },
  { name: "twitter:description", content: description },
  { name: "twitter:image", content: `${APP_URL}/og.png` },
];

export async function loader(): Promise<ExecomMemberDoc[]> {
  try { return await fetchExecomData(); }
  catch (error) { publicDataUnavailable("full-execom-loader", error); }
}

export default function FullExecomPage() {
  const docs = useLoaderData<typeof loader>();
  return (
    <>
      <CanonicalLink path="/full-execom" />
      <ErrorBoundary>
        <ExecomClient initialDocs={docs} />
      </ErrorBoundary>
    </>
  );
}

export { shouldRevalidatePublicListing as shouldRevalidate } from "@/lib/public-listing-navigation";
