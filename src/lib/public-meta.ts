import type { MetaDescriptor } from "react-router";
import { APP_URL } from "@/lib/constants";
import { BUSINESS_INFO } from "@/lib/business-info";

interface PageMeta {
  path: string;
  title: string;
  description: string;
  socialTitle?: string;
  image?: string;
  imageAlt?: string;
  parent?: { name: string; path: string };
}

/** Keep CMS excerpts on a word boundary, including for text with non-BMP characters. */
function excerpt(value: string) {
  const text = value.replace(/\s+/gu, " ").trim();
  const letters = Array.from(text);
  if (letters.length <= 160) return text;
  const line = letters.slice(0, 159).join("");
  const lastSpace = line.lastIndexOf(" ");
  const end = letters[159] !== " " && lastSpace > 100 ? line.slice(0, lastSpace) : line;
  return `${end.replace(/[\s,;:–—-]+$/u, "")}…`;
}

// Public leaf routes only. Private, missing and transactional pages retain their
// explicit noindex policies. CanonicalLink owns the single canonical element.
export function publicMeta({
  path, title, description, socialTitle = title, image = "/og.png", imageAlt, parent,
}: PageMeta): MetaDescriptor[] {
  const url = APP_URL + path;
  const summary = excerpt(description);
  const src = image.startsWith("/") ? APP_URL + image : image;
  const branch = src === `${APP_URL}/og.png`;
  const alt = branch ? "IEEE Sahrdaya in white pixel lettering on black" : imageAlt || socialTitle;
  const tags: MetaDescriptor[] = [
    { title },
    { name: "description", content: summary },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: BUSINESS_INFO.name },
    { property: "og:locale", content: "en_IN" },
    { property: "og:url", content: url },
    { property: "og:title", content: socialTitle },
    { property: "og:description", content: summary },
    { property: "og:image", content: src },
    { property: "og:image:alt", content: alt },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: socialTitle },
    { name: "twitter:description", content: summary },
    { name: "twitter:image", content: src },
    { name: "twitter:image:alt", content: alt },
  ];
  if (branch || src === `${APP_URL}/infinia-og.png`) {
    tags.push(
      { property: "og:image:type", content: "image/png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
    );
  }
  if (path !== "/") {
    const trail = [
      { name: BUSINESS_INFO.name, path: "/" },
      ...(parent ? [parent] : []),
      { name: title.split(" | ")[0], path },
    ];
    tags.push({
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: trail.map((entry, index) => ({
          "@type": "ListItem", position: index + 1, name: entry.name, item: APP_URL + entry.path,
        })),
      },
    });
  }
  return tags;
}
