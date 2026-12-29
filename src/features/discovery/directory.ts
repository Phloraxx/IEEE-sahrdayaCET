import { venues } from "@/features/infinia/venues";

export type Destination = {
  title: string;
  href: string;
  section: string;
  aliases?: string;
  kind?: "person" | "event" | "society";
};
export const commands: Destination[] = [
  {
    title: "My Events",
    href: "/my-events",
    section: "Account",
    aliases: "tickets bookings payments receipts waitlist QR",
  },
  {
    title: "Explore events",
    href: "/events",
    section: "Programme",
    aliases: "register workshops archive",
  },
  {
    title: "INFINIA 3.0",
    href: "/infinia",
    section: "Tech fest",
    aliases:
      "festival artists speakers registration register 16 17 January 2027",
  },
  {
    title: "My INFINIA",
    href: "/my-infinia",
    section: "Account",
    aliases: "pass schedule ticket receipt QR",
  },
  {
    title: "Festival programme",
    section: "Tech fest",
    href: "/infinia#days",
    aliases: "infinia agenda schedule day",
  },
  {
    title: "My plan",
    section: "Tech fest",
    href: "/infinia#plan",
    aliases: "saved itinerary shortlist",
  },
  {
    title: "Make a postcard",
    section: "Tech fest",
    href: "/infinia#post",
    aliases: "share picture artwork pip",
  },
  {
    title: "INFINIA workshops",
    href: "/infinia#workshop",
    section: "Tech fest",
    aliases: "tracks hands-on 17 January 2027",
  },
  {
    title: "Campus map · INFINIA",
    href: "/infinia#campus",
    section: "Campus guide",
    aliases: "floor directory find room Kodakara",
  },
  { title: "Verify a certificate", href: "/verify", section: "Credentials" },
  {
    title: "Societies",
    href: "/societies",
    section: "Branch",
    aliases: "chapters clubs affinity groups",
  },
  {
    title: "Join IEEE",
    href: "/about#membership",
    section: "Branch",
    aliases: "membership student",
  },
  {
    title: "Campus directions",
    href: "/about#campus",
    section: "Branch",
    aliases: "map location directions address Kodakara college",
  },
  {
    title: "Contact the branch",
    href: "/contact",
    section: "Help",
    aliases: "support phone email",
  },
  {
    title: "Install IEEE Sahrdaya",
    href: "/install",
    section: "Tools",
    aliases: "pwa application home screen offline",
  },
  {
    title: "Branch teams",
    href: "/teams",
    section: "Branch",
    aliases:
      "student leadership executive committee execom core team tech design media documentation content epd qrt",
  },
  { title: "Flagships", href: "/flagships", section: "Programme" },
  { title: "Fees and pricing", href: "/pricing", section: "Help" },
  {
    title: "Refund and cancellation policy",
    href: "/refund-and-cancellation-policy",
    section: "Help",
  },
  {
    title: "Terms and conditions",
    href: "/terms-and-conditions",
    section: "Help",
  },
  {
    title: "Delivery policy",
    href: "/shipping-and-delivery-policy",
    section: "Help",
  },
  { title: "Privacy policy", href: "/privacy-policy", section: "Help" },
  { title: "About the branch", href: "/about", section: "Branch" },
  { title: "Home", href: "/", section: "Branch" },
  ...venues.map((v) => ({
    title: `${v.name} · ${v.id}`,
    href: `/infinia#block-${v.id}`,
    section: "Campus guide",
    aliases: `room ${v.floors.flat().join(" ")}`,
  })),
];
function fold(s: string) {
  return s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
export function search(items: Destination[], input: string) {
  const query = fold(input);
  if (!query) return items;
  const terms = query.split(" ");
  return items
    .flatMap((item) => {
      const title = fold(item.title),
        text = `${title} ${fold(`${item.section} ${item.aliases || ""}`)}`;
      if (
        !terms.every(
          (word) =>
            text.includes(word) ||
            (word.length >= 5 &&
              /[a-z]/.test(word) &&
              text.replaceAll(" ", "").includes(word)),
        )
      )
        return [];
      return [
        {
          item,
          score:
            title === query
              ? 0
              : item.section === "Society" &&
                  fold(item.href.split("/").pop() || "").replace(
                    /^ieee /,
                    "",
                  ) === query
                ? 0
                : title.startsWith(query)
                  ? 1
                  : title.includes(query)
                    ? 2
                    : 3,
        },
      ];
    })
    .sort((a, b) => a.score - b.score)
    .map((r) => r.item);
}

// Suggest a single dropped, extra, swapped or mistyped letter only for public words.
export function suggestion(items: Destination[], input: string) {
  const q = fold(input);
  if (!/^[a-z]{5,28}$/.test(q)) return;
  const candidates = new Set<string>();
  for (const item of items) {
    if (item.kind === "person" || item.section === "Account") continue;
    for (const word of fold(item.title).split(" ")) {
      if (!/^[a-z]+$/.test(word) || Math.abs(word.length - q.length) > 1)
        continue;
      let p = 0;
      while (p < q.length && q[p] === word[p]) p++;
      const a = q.slice(p),
        b = word.slice(p);
      if (
        a.slice(1) === b ||
        a === b.slice(1) ||
        a.slice(1) === b.slice(1) ||
        (a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2))
      )
        candidates.add(word);
    }
  }
  return candidates.size === 1 ? [...candidates][0] : undefined;
}
