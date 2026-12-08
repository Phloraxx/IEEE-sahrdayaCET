/** Flatten stored rich-text HTML into one line of plain text (meta descriptions, cards). */
export function htmlToPlainText(value: string | null | undefined): string {
  if (!value) return "";
  // Block boundaries become spaces first, so "<p>a</p><p>b</p>" reads "a b"
  // rather than "ab" in a meta description.
  const spaced = value.replace(/<\/(p|div|li|h[1-6]|blockquote|pre|tr|td|th)>/gi, " ");
  return spaced
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}
