import { InfiniaShowcase } from "@/components/InfiniaShowcase";
import { APP_URL } from "@/lib/constants";
import { INFINIA, INFINIA_DESCRIPTION as description } from "@/lib/infinia";
export const meta = () => [
  { title: "Infinia | IEEE Sahrdaya" },
  { name: "description", content: description },
  { property: "og:title", content: "INFINIA | IEEE Sahrdaya Student Branch" },
  { property: "og:description", content: description },
  { property: "og:url", content: `${APP_URL}/infinia` },
  { property: "og:image", content: `${APP_URL}${INFINIA.cover.src}` },
  { name: "twitter:card", content: "summary_large_image" },
  { name: "twitter:title", content: "INFINIA | IEEE Sahrdaya Student Branch" },
  { name: "twitter:description", content: description },
  { name: "twitter:image", content: `${APP_URL}${INFINIA.cover.src}` },
];
export default function InfiniaPage() { return <InfiniaShowcase hub />; }
