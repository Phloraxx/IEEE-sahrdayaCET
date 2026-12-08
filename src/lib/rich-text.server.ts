/**
 * Rich-text sanitising, server only.
 *
 * `sanitize-html` is 61 kB gzip. It was in `rich-text.ts`, which the public
 * event and society pages import for `htmlToPlainText`, so four public routes
 * shipped a parser they only need on the server. The client helper now has no
 * dependencies, and the HTML a public page renders is sanitised in its loader.
 */

import sanitizeHtml from "sanitize-html";

const ALLOWED_TAGS = [
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "s",
  "strike",
  "h1",
  "h2",
  "h3",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "code",
  "hr",
  "a",
];

/**
 * Sanitize rich-text HTML before it is stored or rendered.
 * The page title owns the single h1; legacy article h1 elements are rendered
 * as h2 sections to preserve hierarchy without changing stored records.
 */
export function sanitizeRichHtml(value: string | null | undefined): string {
  if (!value) return "";

  return sanitizeHtml(value, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      a: ["href", "target", "rel"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    transformTags: {
      h1: () => ({ tagName: "h2", attribs: {} }),
      a: (_tagName, attribs) => ({
        tagName: "a",
        attribs: {
          ...attribs,
          rel: "noopener noreferrer",
          ...(attribs.target === "_blank" ? { target: "_blank" } : {}),
        },
      }),
    },
  });
}
