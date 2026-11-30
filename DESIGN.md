# Design Contract

The site intentionally has several related visual registers instead of one flat SaaS theme. New work should extend the register of the page it belongs to.

The implementation source of truth is `src/features/globals.css`, `src/features/shadcn-tailwind.css`, and the existing feature components.

## Shared IEEE brand

Core Tailwind theme tokens:

| Token | Value | Typical use |
| --- | --- | --- |
| `--color-ieee-blue` | `#00629B` | primary IEEE brand, links, primary public actions |
| `--color-ieee-light-blue` | `#0099D6` | secondary accent, live/energy details |
| `--color-ieee-slate` | `#1e293b` | dark ink/body text |
| `--color-ieee-slate-light` | `#334155` | secondary dark text |
| `--color-ieee-success` | `#16a34a` | success/won/positive state |
| `--color-ieee-warning` | `#d97706` | warning/pending/live state |
| `--color-ieee-danger` | `#dc2626` | error/lost/void state |

Use shadcn semantic variables (`background`, `foreground`, `card`, `muted`, `border`, `primary`, etc.) for admin/product surfaces that already use those tokens.

## Typography

Fonts bundled from `src/root.tsx` are:

- Geist Variable;
- Press Start 2P;
- Caveat.

Existing registers use them differently:

- normal public UI uses the global sans stack;
- `.vh-admin` explicitly uses Geist Variable;
- `.font-pixel` uses Press Start 2P for retro IEEE/homepage accents;
- handwritten event annotations use the Caveat-style handwritten treatment;
- numeric/admin instrumentation should prefer the existing mono utilities/tokens.

Do not introduce remote Google Font requests or a new display family for one isolated component without intentionally updating the global typography system.

## Public homepage

The homepage is expressive/brand-first rather than dashboard-like:

- large IEEE/Sahrdaya pixel hero;
- the hero is pinned for one viewport of scroll while the programme rises over it as a rounded, shadowed sheet (`.hero-stage` / `.hero-handoff` in `globals.css`). The stage height and the sheet's negative margin are the same number and must stay in step. The wordmark itself keeps its original staggered reveal; nothing inside the hero animates against the scroll. Reduced motion returns to plain document order;
- restrained star/shooting-star motion;
- bento-style `WHAT'S HAPPENING` section;
- current event information remains dynamic, but its homepage hero visual is intentionally the stable `/AGM.webp` image instead of arbitrary event-poster ratios;
- the curated event-photo strip restores the June 2026 light gallery: a white canvas, -3 degree oversized moving photo strip, centered Explore Events action, and large black scrolling category names; retain a pause control and reduced-motion behavior.
- the What's Happening section closes with the **society marquee** restored from the pre-rewrite home: `OUR SOCIETIES` on a hairline, then a 40s seamless marquee of the uploaded logos at 40% opacity in grayscale, returning to colour and 90% opacity on hover. The track is masked at both edges so logos dissolve into the surface instead of being cut off. Four copies make the loop seamless; the duplicates are hidden from assistive technology. The marks are 56px (64px from `md`) and the rail bleeds past both edges of the page while the label keeps the 1320px column; the events cover keeps its smaller marks so its one-viewport composition does not change. The IEEE Student Branch is the parent, not a society: exclude it. Reduced motion stops the loop and makes the row horizontally scrollable.
- the homepage Execom uses the original drag-and-inertia, automatically moving portrait carousel, with public PocketBase data rather than the historical hardcoded member list.
- every figure row (homepage communities / upcoming / execom, and the execom section's roster / societies) has two registers and one definition, `src/components/home/SpecChips.tsx`. On phones it is a centred row of quiet spec chips — pixel numeral plus mono uppercase label on `bg-gray-100 rounded-md` — following the way mistral.ai lists model figures (`1.05T`, `52 ACTIVE`). From `md` up it is the branch's hairline ledger: three ruled columns divided by 1px lines, a large pixel numeral over a small tracked label (Desk 2026-11-29: Sourav asked for the ledger back after it was briefly chips at every breakpoint). Keep them metadata: the ledger's numerals stay at 30–36px, never hero scale.

- When nothing is upcoming the homepage programme panel is the campus photograph with the statement and the two actions and nothing else: no body paragraph under the headline. The photograph scales 1.025 over 700ms on hover, the same as the lead event card.

Do not couple homepage card layout to uploaded event-poster aspect ratios.

## Events page

The Events page is a **cover and a wall**: a cover in the home hero's language, then a pure-white archive. It has two composed states — with sessions ahead, and between seasons — and neither may read as an empty page.

- Ground: **pure white**. No cream, no warm paper, no off-white. The page-scoped tokens live in `src/styles/events.css`: `--ev-deep` (ink and blue surfaces), `--ev-blue` (actions, dates), `--ev-white` (type and fills on deep), `--ev-surface` (panels on white), `--ev-wash` (a 4% IEEE-blue wash for wells and hover), `--ev-pale` (the pale blue accent on deep), `--ev-muted`, `--ev-line`. Do not introduce a second palette.
- The cover is **photographic**, not type-first: the campus fills the first screen in natural colour, and the statement is a small centred white caption (36px desktop / 26px mobile) near the foot, with a pixel `00 / The programme` index above it. It sits in one soft elliptical pool of dark shade. Keep the shared white navigation pill. No `IEEE / SAHRDAYA` lockup, subline, tagline, white scrim, dot field or second button.
- The campus photograph `/AGM.webp` is used once, as a **photograph**: it is the full-bleed background of the cover, in its natural colour. No blue duotone, no blend layer, no desaturating filter, no halftone on top, no white plate and no horizontal band. One soft elliptical pool of dark shade (centre ~74% of the height, never a band edge) gives the caption ground while the top 40–50% of the frame stays clean. The closing panel keeps the dotted ripple; the photo does not.
- The cover is **one viewport**: the photograph, the caption and the society marks share the first screen. The photograph fills the section; the caption sits above the marquee at the foot. Do not turn the photograph into a strip under the copy.
- The cover's one action carries the state: with an upcoming event it is `Grab a ticket` (external form in a new tab where the event uses one, otherwise the internal registration page); between seasons it is `Open the wall`. It is a white underlined text link with an arrow — never a filled pill — and its geometry does not change between states. No counts, no fixed figures, no invented dates.
- The **societies strip** is that same home-page moving marquee, laid directly on the photograph at its foot — not below the image, not on a white band, and not a static row. It keeps the `OUR SOCIETIES` label and the 40s loop; no count. On the photograph the marks are rendered white with a soft shadow (the page version keeps the original 40% grayscale, colour on hover), and a subtle *dark* gradient may sit behind the strip for legibility; never reintroduce a white ground there. The IEEE Student Branch is the parent, not a society: exclude it. It is identity navigation, never an archive filter, and it links nowhere; the label is the directory's, not event statistics. The track is masked at both edges so logos dissolve into the photograph instead of being cut off. Reduced motion stops the loop and makes the row horizontally scrollable. Do not let the strip widen the document.
- Section 01, **On the calendar**: with sessions ahead, the next event is a full-width deep-blue session card — date numeral, registration status, society, time, venue, entry and ticket action — followed by every remaining session as a hairline row. Never cap the list.
- When nothing is upcoming — the normal case — section 01 becomes the **Between seasons** panel: a white panel with a hairline, carrying the `01 / On the calendar` label, the statement, archive and contact actions, the branch social links, and a small next-season ticket stub (`Date TBA`, perforation, drawn barcode) beside a link to the last programme on the wall. Never a sad empty grid, and never a fabricated date or signup promise.
- Section 02 is **the wall**: keep the masonry archive, year chapters, field notes, filter rail, list view, URL parameters (`q`, `society`, `year`, `view`, `limit`) and the `#event-archive` anchor. Poster frames follow the artwork's own aspect — the card grows to the poster, so there is no fixed 4:5/3:4 mat and no letterbox that leaves one poster's logos higher than its neighbour's; captions sit on white, the date in IEEE blue, and wrap instead of truncating the society name. White panels and cards need a hairline plus a shadow; a white fill alone is not a boundary.
- A year opens on a landscape photograph from that year's flagship, captioned with the event it came from. At `lg` the band is 3.7:1, so a portrait shot keeps about a sixth of its height and reads as a chin or a forehead: the 2026 speaker portrait did exactly that, and the hall photograph from the same event opens the year instead. Choose the frame for the band, not the other way round.
- Fit the archive's society filter to the same membership as the strip: a society with no events yet is still an option and lands on the empty state.
- Each year still opens with a real photograph from that year's flagship, captioned with the event it actually came from — never a photo relabelled as a different event.
- **Events without a poster become field notes**, not holes: a white card with a hairline, mono date, the title in normal type, society and entry underneath. No handwriting or violet accents in this register.
- Hovering one card recedes the rest of the wall to 42%, so the wall always has a single subject. A soft light follows the pointer across posters.
- The page closes on a deep-blue ripple panel with the society and contact actions, not on the campus photograph.
- Every card remains a direct, crawlable link with its date and title visible underneath — nothing is hover-only. Content stays in the server-rendered baseline; no scroll-triggered reveal may hide the wall without JavaScript. Honour `prefers-reduced-motion`; the cover's h1 stays static and opaque and the cover has no entrance animation.
- An event detail page remains a **single ticket**: society, title, date numeral, time and venue in the body, then a perforated stub carrying `Admit one`, entry and status, and a drawn barcode. Real artwork appears as a small stamp in the corner; poster-less events simply omit it. Keep the page short — no related-events block. Restyling must never change registration behaviour: open, closed, full, waitlist, external form, payment review, confirmed and completed all keep their logic.

### SustainX event story

The completed `/events/sustainx` route is a bespoke editorial dossier inside the Events register, not a second blog or microsite data source. It keeps the shared Navbar/Footer and canonical event record while translating the event's poster identity into a more refined case-study layout.

- Use the SustainX off-white/lilac surface, black type, restrained violet/teal accents, curved-line geometry, and the split-colour `X`.
- Lead with verified event facts and real event artwork; do not invent impact numbers, testimonials, awards, or project outcomes.
- The story structure is documentary: context → three phases → challenge themes → winners → team index → judging framework → closing statement.
- Public participant material is limited to approved team/project information. Never surface registration-sheet contact details or other private submission metadata.
- The route must remain readable without motion, keep all critical information outside hover-only interactions, and avoid scroll hijacking or decorative WebGL.
- The event is complete, so the page closes into the event archive instead of presenting a registration CTA.

## WIE public society page

The dedicated `/societies/wie` route uses the **WIE Field Notes** register: an editorial, human-centred extension of the public IEEE design system.

- Keep the shared Navbar, Footer, IEEE blue parent-brand cues, and existing font system.
- Use approved WIE purple as a restrained sub-brand accent, never as a generic gradient theme.
- Lead with verified activities and real people rather than generic empowerment claims.
- Treat the current wide WIE banner as contained identity artwork; do not crop text-bearing brand artwork as a mobile cover image.
- Give one verified activity visual priority, then present the rest as accessible links to `/events/:slug`.
- Missing event media uses an intentional typographic fallback, not an empty grey placeholder.
- Committee names remain complete on mobile; public contact actions degrade gracefully when optional fields are empty.
- Do not introduce Infinia, proposal/funding copy, hover-only details, stock or AI-generated people, a separate WIE navigation system, or a second event data source.

## Admin register

Admin pages are scoped under `.vh-admin` and use the submissionPortalV2-inspired instrument-panel language:

- Geist Variable;
- tight information density;
- warm paper/amber light mode;
- chrome-warm dark mode;
- semantic shadcn variables;
- compact radii;
- tabular/mono numerics for operational data;
- cards lift only when interactive.

Prefer existing admin utilities such as `.vh-touch`, `.vh-press`, `.vh-mono`, `.vh-divider`, stagger helpers, and the shared shadcn/Radix primitives that remain in the repository.

## Layout

- Mobile-first.
- Avoid hover-only information on user-critical flows.
- Keep touch targets at least 44px where practical.
- On mobile, the shared public shell uses a fixed bottom navigation dock with four frequent destinations (Home, Events, Societies, Blog) and a `More` action for secondary navigation and account actions. Use icons with visible labels; do not rely on icon-only navigation.
- The mobile `More` action opens the shared navigation dialog as a contained bottom sheet. Keep its active-page state, account separation, focus handling, Escape/outside dismissal, scroll lock, and reduced-motion behavior intact.
- Use existing page max-widths rather than forcing one width across the whole site.
- Preserve meaningful whitespace; avoid nested cards for every grouping.
- Uploaded media should use an explicit aspect ratio and `object-cover`/`object-contain` based on the content, not accidental intrinsic dimensions.

## Motion

Framer Motion is available and global CSS defines several motion utilities.

Motion should communicate hierarchy/state, not exist everywhere:

- entrance/reveal motion should be brief;
- continuous marquee/live indicators must have reduced-motion behaviour;
- no scroll hijacking;
- no custom cursor requirement;
- no heavy WebGL dependency for decorative sections;
- scroll-linked motion belongs to decorative exits only (the programme sheet) and must reverse cleanly rather than gate content.

Feature-level motion stays in Framer Motion; the homepage handoff is CSS-only (sticky stage plus a negative margin), so it needs no scroll library.

Global `prefers-reduced-motion` handling sharply reduces animation/transition duration. Feature code should not deliberately defeat it.

## Accessibility

- WCAG AA contrast is the target.
- Do not use color alone to communicate state.
- Keyboard focus must remain visible.
- Modal/dialog flows must keep focus handling and Escape behaviour.
- Decorative oversized type/doodles should be hidden from assistive technology when they duplicate visible copy.
- Images need useful alt text when informative and empty/decorative treatment when they add no content.

## Icons

Use `lucide-react` for interface icons. Do not mix in arbitrary icon packs for isolated features.

Emoji are acceptable only where the existing playful public/event language calls for them; they should not replace semantic UI icons in admin or transactional flows.

## Design-change rule

Before adding a new visual system, identify whether the work belongs to the public IEEE, Events editorial, or Admin register. Extend that register first.

When a design change introduces a reusable token, font, motion rule, or layout convention, update this document and the global CSS deliberately rather than leaving the convention trapped in one component.

## Public audit interaction update (October 2026)

Desktop navigation remains available during scroll. Homepage core-team cards use the directory's public projection and manual scroll controls; names and published contacts remain visible. The curated photo gallery is free of a visible pause button: pointer hover, keyboard focus or a touch on the gallery pauses it; reduced-motion users receive a static seven-photo set. Motion resumes where it paused rather than snapping backward. The hero identity, tagline and live strip form a single centered, responsive column, without absolute bottom positioning. The identity hero occupies at least the full dynamic viewport height on desktop and mobile. Keep the title, tagline, and live programme strip vertically grouped with natural flex spacing; the next section must not peek into the initial viewport at scroll position zero. The decorative mascot is positioned within and clipped by the hero rather than fixed to the browser viewport, so it never covers subsequent headings. Paused animations keep their duplicate strips mounted inside clipped containers so native scrollbars never appear. The Home hero intentionally contains only IEEE/Sahrdaya identity, the branch tagline, and the small live programme strip: no descriptive paragraph or CTA buttons. Events and communities remain reachable from shared navigation and programme content. The shorter desktop composition and real content are visible without a staged reveal. Shared focus outlines and anchor offsets apply across page families; error and empty states must distinguish service failure from a genuinely empty programme. The hero ground is plain white — no blue radial wash behind the stars. The mobile bar has four cells (Home, Events, Societies, More); Infinia and Execom live in More, so a fifth empty column is a bug. The mobile dock mascot shares the desktop idle register — blink, look, jump, crouch and head bob — but never walks: its cell in the four-cell dock stays fixed, and reduced motion freezes it.

## Public discovery refinements (October 2026)

An empty programme uses a compact editorial row and a direct archive action. Blog search includes every published story; the featured promotion yields to active search/topic results. Blog and Execom search, group/topic and view preferences live in URL parameters and survive reload/Back. Public filters use at least 44px controls with readable mono labels; mobile Execom groups use full names in a native select. Member profiles use the shared Radix modal with background isolation and focus restoration. Empty data states describe unpublished content; filtered zero-results states offer a reset.


## Society discovery refinements (October 2026)

The community directory follows the shared URL-based discovery pattern: search and grid/list view survive reload and detail-page Back navigation. Search counts describe the current subset without repeating unbounded input. Network nodes show abbreviations, provide 44px targets, and disable destinations excluded by the active search. Full community names wrap in the list; descriptions join the row only when desktop width allows them. Directory content is visible in the server-rendered baseline. Generic society profiles use readable metadata and wrapping titles, with touch-sized activity links. Empty published data and zero search results have different recovery actions.

## Support and policy pages

- The mobile More sheet includes a labelled Help & branch group for Contact, certificate verification, event pricing and About. Keep these routes in its active state and preserve account focus handling.
- Contact offers direct self-service links before official branch contact details. Any account requirement is visible before navigation; contact links never send automatically.
- Long policy pages retain their official wording, use native section anchors and explicit ordered-list markers, and keep text within a readable column. Mobile contents use a compact visible link grid with stable height across fragment reloads; desktop contents remain alongside the text.
- Catalog cards expose full event names and direct policy links. Display polish must not alter fees, discounts or payment behavior.

## Verification and event detail usability

- Credential ID lookup reports pending, invalid, active, revoked, superseded and unavailable states beside the input. A failed registry read returns 503 and never becomes an invalid-certificate claim. Keep all verification data no-store/noindex and preserve the safe public projection.
- The GET lookup remains usable without JavaScript, moves keyboard focus to its result after submission, and restores the displayed ID on browser history navigation. Invalid QR references offer an ID lookup recovery link.
- Generic event details show date/time/full venue/entry status before artwork on phones and below the title/artwork row on desktop. Use semantic facts and wrap all venue text. Critical title/navigation/artwork/actions remain server-visible.

## Article reading and profile navigation

- Article contents remain available below 1280px through a native disclosure; desktop uses its sticky contents rail. All section links have 44px targets and work without JavaScript. Keep a single article h1 and stable section anchors.
- Article metadata uses readable 11px mono labels and sufficient contrast. Long titles, authors and inline URLs wrap; preformatted code retains its horizontal scroll area.
- Every article offers archive and back-to-top navigation, including when it has no related stories.
- Generic society profiles expose About/People/Activity shortcuts, semantic facts in two columns on phones, complete wrapping headings and touch-sized community links. Preserve all public record counts and the bespoke WIE surface.

Mobile native scrolling keeps focused controls clear of the fixed dock using bottom scroll padding/margins, including when JavaScript is disabled.

Article sidebars must stick to the page viewport. Use horizontal clipping that does not create a scroll container, place sticky positioning on the grid item itself and keep long desktop contents scrollable within the viewport.

## Infinia showcase and Altair archive

Infinia uses a playful three-film portrait hero: Lantern Fest, the RC car and flight, with curved seams, a flowing pastel rainbow wordmark, spectrum ribbon and rounded programme invitation. Tall desktop native scrolling opens the side panels and widens the RC car without stretching footage; phones and short desktops retain native flow. Small metadata labels have curved dark backing. Violet accents and softened photo corners connect the programme to the hero. The three portrait clips appear only in the hero. One subsequent robot-football scene uses different footage, clear 2024 attribution and reachable controls. A self-hosted Bricolage Grotesque display face gives the rainbow hub wordmark rounded lowercase lettering; edition titles retain their normal case. Body and shared navigation typography are unchanged. The 2025 leaf uses its own photograph. Workshops and programme days stay photo-led with native details, original full-size viewers and source-labelled statistics. The bottom newest-first four-edition Infinia/Altair timeline and actual shared Footer outside the scoped wrapper remain intact.

- Canonical chapters are /infinia/2025 and /infinia/2024, latest first. No year-mixed galleries. Historical numbers include edition/source labels; session attendance and pre-event registrations stay separate.
- INFINIA replaces FLAGSHIPS in shared desktop and mobile More navigation. Rainbow text uses contrast-safe palettes, pauses on hover/focus, stops under reduced motion and respects forced colours. Preserve the four dock destinations.
- Critical copy and chapter links render in SSR. Workshop disclosures use native details. Poster/photo viewers use accessible Radix dialogs with Escape, focus trapping and focus return. Preserve full image framing and visible captions.
- The hub and 2024 leaf use a three-film hero group and one separate silent robot-football scene. The active desktop hero may play three portrait clips together; mobile plays only its RC clip with two companion stills. Only the stage containing the viewport centre may autoplay; sources mount only after entering that stage, and off-screen/page-hidden/user-paused scenes suspend playback. Reduced motion, data saving and slow connections use source-free corresponding stills; rejected autoplay retains a usable play button, and resource failure restores the still. The hero flight panel loops only its clear opening three seconds. The full 2024 highlights player stays user-initiated with native controls and text descriptions. No 2024 footage is mounted on the 2025 leaf.
- Altair retains its independent blue/slate archive, 2023 brochure status and 2022/2023 galleries. No successor relationship, future date, award or unsupported outcome is inferred.
- Scoped CSS preserves all other page identities. The route-scoped Latin display font is preloaded from the same origin, uses swap fallback and includes its OFL licence. See docs/infinia-showcase-20261004.md for Drive provenance and docs/infinia-playful-20261005.md for the current reference boundary and interaction plan.
## Homepage cold-load behaviour (November 2026)

The homepage identity is the LCP element on a cold phone, so it may never wait for JavaScript — and the page must stay whole without it:

- The wordmark (`IEEE` / `SAHRDAYA`) is rendered opaque with the server document: no reveal hook, no `opacity: 0` in JS or CSS, Press Start 2P unchanged. Only the subordinate rows (the tagline and the three words) move into place, and they animate with a transform that starts opaque (`hero-reveal` in `globals.css`); `prefers-reduced-motion` shows the final geometry. Do not reintroduce a JS `initial` state or a fade on the hero text.
- The hero paints its paper background from the stylesheet; the star canvas is a client-only layer on top of it.
- Every homepage section (`NowAtSahrdaya`, `Execom`, the curated gallery) stays in the server document in document order. Deferral is native `loading="lazy"` and `decoding="async"`, never withholding markup: no section mounts on approach, and no marquee copy is dropped for performance.
- Uploaded portraits and banners use `buildSrcSet` with an explicit `sizes`. The seven curated gallery photographs ship exactly two checked-in derivatives each (`-320w.webp`, `-480w.webp`, 4:3) for their 166px/260px cards, verified by `node scripts/generate-gallery-derivatives.mjs --check`; the original stays the `src`, so a missing derivative still renders. Do not add derivatives for other static media without a measured need.

## Mobile dock and split brand (November 2026)

The dock keeps its four destinations and the mascot stays the More trigger — no menu icon replaces it, and no fifth cell returns.

- Every cell carries the same 32px icon slot, so the four labels share one baseline. The mascot is 16x32 and the glyphs are 20px; without the slot the "More" label rides higher than the rest.
- The dock uses its own solid two-tone glyphs (`MobileDockGlyphs.tsx`) rather than the site's line icons: a solid house, a calendar with punched-out date cells, overlapping figures. At 20px they hold their silhouette next to the pixel mascot, and the fill is a second state signal that does not depend on hue.
- The active state is a tinted plate behind the glyph plus a 420ms overshoot (`mobile-dock-cell` in `globals.css`), keyed off `aria-current`. No bar pinned to the cell's top edge — that collided with the dock's own hairline — and no colour-only cue. The plate's fade and the glyph pop are disabled under reduced motion.
- Labels are 10px, semibold, tracked 0.07em; glyphs are 20px. Cells keep `min-h-16`, the safe-area padding, a 44px-plus target, a visible focus ring, no tap highlight flash and a 0.97 press scale.
- Tapping the tab you are already on scrolls back to the top (smooth, or instant under reduced motion); other tabs navigate and keep the scroll position.
- The More sheet's brand row separates the two halves of the `/Ieee.svg` lockup: `IeeeMark` at 24px in IEEE blue, then "IEEE SAHRDAYA SB" as 11px tracked uppercase type. The mark and the wordmark size independently. The Sahrdaya crest is no longer used there — at 36px its arced "Education is Dedication" wording is unreadable, and it is the college mark, not the branch's.
- `src/components/IeeeMark.tsx` is the single source for the diamond; it is extracted from the same SVG so the geometry cannot drift from the footer and hero lockups.

## Footer artwork and its closing row (November 2026)

The footer ends with the branch artwork — white IEEE over cyan SAHRDAYA, a student fitting the last pixel — instead of the oversized pixel watermark that used to sit behind the bottom bar. That watermark was absolutely positioned at `bottom-0`, so the copyright and four social links were printed on top of its letters; the artwork is a normal flow row, so that collision cannot come back.

- The copyright and social row sits immediately above the art, and the art is cropped to its own ink (`2000 × 645`, transparent) so its S starts on the copyright's x — 1248px content box at ≥1312px viewport, `100vw - 32px` below that.
- It ships as two WebP derivatives, `sahrdaya-footer-2000.webp` (188 KB) and `sahrdaya-footer-1000.webp` (59 KB), chosen with `srcset`/`sizes`. The 1 MB PNG is not a build input the way gallery originals are: a decorative brand plate does not get a raster fallback.
- Decorative, `alt=""` and `aria-hidden`: the words are already in the footer's own IEEE/SAHRDAYA headings.
- On phones the wordmark scales to the container width (3.1:1 keeps the final A and the student in frame), the links wrap above it, and the dock clearance moves below the art so the fixed dock never covers the student.
