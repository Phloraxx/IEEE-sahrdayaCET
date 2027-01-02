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
- `.desk` explicitly uses Geist Variable;
- `.font-pixel` uses Press Start 2P for retro IEEE/homepage accents;
- handwritten event annotations use the Caveat-style handwritten treatment;
- admin numbers use tabular Geist figures.

Do not introduce remote Google Font requests or a new display family for one isolated component without intentionally updating the global typography system.

## Public homepage

The homepage is expressive/brand-first rather than dashboard-like:

- large IEEE/Sahrdaya pixel hero;
- The first programme introduction states branch identity, faculty supervision, college affiliation and site purpose in visible server-rendered text, outside the hero;
- the hero is pinned for one viewport of scroll while the programme rises over it as a rounded, shadowed sheet (`.hero-stage` / `.hero-handoff` in `globals.css`). The stage height and the sheet's negative margin are the same number and must stay in step. The wordmark itself keeps its original staggered reveal; nothing inside the hero animates against the scroll. Reduced motion returns to plain document order;
- restrained star/shooting-star motion;
- From 1–7 January 2027 (IST), a lazy client layer adds Pip’s once-per-session year swap, tap fireworks, seven-tap finale and INFINIA invitation. Reduced motion keeps the static greeting. The identity stays server-rendered.
- bento-style `WHAT'S HAPPENING` section;
- current event information remains dynamic, but its homepage hero visual is intentionally the stable `/AGM.webp` image instead of arbitrary event-poster ratios;
- the curated event-photo strip restores the June 2026 light gallery: a white canvas, -3 degree oversized moving photo strip, centered Explore Events action, and large black scrolling category names; retain a pause control and reduced-motion behavior.
- the What's Happening section closes with the **society marquee** restored from the pre-rewrite home: `OUR SOCIETIES` on a hairline, then a 40s seamless marquee of the uploaded logos at 40% opacity in grayscale, returning to colour and 90% opacity on hover. The track is masked at both edges so logos dissolve into the surface instead of being cut off. Four copies make the loop seamless; the duplicates are hidden from assistive technology. The marks are 56px (64px from `md`) and the rail bleeds past both edges of the page while the label keeps the 1320px column; the events cover keeps its smaller marks so its one-viewport composition does not change. The IEEE Student Branch is the parent, not a society: exclude it. Reduced motion stops the loop and makes the row horizontally scrollable.
- the homepage Execom uses the original drag-and-inertia, automatically moving portrait carousel, with data read from the public Execom records rather than a hardcoded member list.
- every figure row (homepage communities / upcoming / execom, and the execom section's roster / societies) has two registers and one definition, `src/components/home/SpecChips.tsx`. On phones it is a centred row of quiet spec chips — pixel numeral plus mono uppercase label on `bg-gray-100 rounded-md` — following the way mistral.ai lists model figures (`1.05T`, `52 ACTIVE`). From `md` up it is the branch's hairline ledger: three ruled columns divided by 1px lines, a large pixel numeral over a small tracked label (Desk 2026-11-29: Sourav asked for the ledger back after it was briefly chips at every breakpoint). Keep them metadata: the ledger's numerals stay at 30–36px, never hero scale. Numeric figures roll up on odometer wheels the first time the row enters the viewport, but the wheel chunk (it carries framer-motion) is fetched only when the row comes within ~600px of the viewport — SSR and first paint are plain numerals, and the payload budget guards this.

- When nothing is upcoming the homepage programme panel is the campus photograph with the statement and the two actions and nothing else: no body paragraph under the headline. The photograph scales 1.025 over 700ms on hover, the same as the lead event card.

Do not couple homepage card layout to uploaded event-poster aspect ratios.

## Events page

The Events page is a **cover and a wall**: a cover in the home hero's language, then a pure-white archive. It has two composed states — with sessions ahead, and between seasons — and neither may read as an empty page.

- Ground: **pure white**. No cream, no warm paper, no off-white. The page-scoped tokens live in `src/styles/events.css`: `--ev-deep` (ink and blue surfaces), `--ev-blue` (actions, dates), `--ev-white` (type and fills on deep), `--ev-surface` (panels on white), `--ev-wash` (a 4% IEEE-blue wash for wells and hover), `--ev-pale` (the pale blue accent on deep), `--ev-muted`, `--ev-line`. Do not introduce a second palette.
- The cover is **photographic**, not type-first: the campus fills the first screen in natural colour, and the statement is a small centred white caption (36px desktop / 26px mobile) near the foot, with a pixel `00 / The programme` index above it. It sits in one soft elliptical pool of dark shade. Keep the shared white navigation pill. No `IEEE / SAHRDAYA` lockup, subline, tagline, white scrim, dot field or second button.
- The campus photograph `/AGM.webp` is used once, as a **photograph**: it is the full-bleed background of the cover, in its natural colour. No blue duotone, no blend layer, no desaturating filter, no halftone on top, no white plate and no horizontal band. One soft elliptical pool of dark shade (centre ~74% of the height, never a band edge) gives the caption ground while the top 40–50% of the frame stays clean. The closing panel keeps the dotted ripple; the photo does not.
- The cover is **one viewport**: the photograph, the caption and the society marks share the first screen. The photograph fills the section; the caption sits above the marquee at the foot. Do not turn the photograph into a strip under the copy.
- The cover's one action carries the state: with an upcoming event it is `Register` (external form in a new tab where the event uses one, otherwise the internal registration page); between seasons it is `Open the wall`. It is a white underlined text link with an arrow — never a filled pill — and its geometry does not change between states. No counts, no fixed figures, no invented dates.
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
- An event detail page remains a **single ticket**: society, title, date numeral, time and venue in the body, then a perforated stub carrying `Registration fee`, entry and status, and a drawn barcode. Real artwork appears as a small stamp in the corner; poster-less events simply omit it. Keep the page short — no related-events block. Restyling must never change registration behaviour: open, closed, full, waitlist, external form, payment review, confirmed and completed all keep their logic.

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

Branch desk uses Geist Variable with tabular figures. Keep the branch emblem, the operator’s name and their assignment in a single collapsible navy sidebar on wide screens. Use a compact menu on phones. Keep event setup in a focused editor with section buttons and visible save state. Give the most urgent exception or next event action the strongest heading. Separate reference rows with rules and reserve panels for distinct tasks.

Use the tokens in `src/features/admin/desk.css`. White is the default canvas. The optional dark theme uses navy surfaces. Blue indicates navigation, focus and action. Keep route transitions brief, reserve skeletons for slower reads and respect reduced motion. Pair success, warning and danger with explicit words. The document body inherits the same tokens for portalled controls. Respect reduced motion and retain visible keyboard focus at both densities.

## Layout

- Mobile-first.
- Avoid hover-only information on user-critical flows.
- Keep touch targets at least 44px where practical.
- Compact desktop tabs use dock glyphs, the grey infinity symbol for Infinia and a star shield for Execom. The entire IEEE blue tab separates from the joined white groups on hover, keyboard focus and current route. Reduced motion switches tabs instantly.
- Public navigation stays anchored while a curved, black-edged curtain lifts the next page over the outgoing one. Same-path links, reduced motion and unsupported browsers skip the effect.


- The floating mobile dock contains Home, Events, INFINIA, Societies, Search and More. Size mobile tabs around their labels and share the leftover width, with at least 44px per hit target. Keep Societies inside its plate even when the adjacent INFINIA tab separates. More uses the mascot and opens secondary navigation and account actions.
- The mobile `More` action opens the shared navigation dialog as a contained bottom sheet. Keep its active-page state, account separation, focus handling, Escape/outside dismissal, scroll lock, and reduced-motion behavior intact.
- Use existing page max-widths rather than forcing one width across the whole site.
- Preserve meaningful whitespace; avoid nested cards for every grouping.
- Uploaded media should use an explicit aspect ratio and `object-cover`/`object-contain` based on the content, not accidental intrinsic dimensions.

## Motion

Framer Motion is route-scoped, not global: only motion-led routes (Infinia, WIE, the SustainX story, transactional islands) import it, and the root document mounts no providers for it. Global CSS defines several motion utilities, and homepage/public motion is CSS/IntersectionObserver.

Motion should communicate hierarchy/state, not exist everywhere:

- entrance/reveal motion should be brief;
- continuous marquee/live indicators must have reduced-motion behaviour;
- no scroll hijacking;
- no custom cursor requirement;
- no heavy WebGL dependency for decorative sections;
- scroll-linked motion belongs to decorative exits only (the programme sheet) and must reverse cleanly rather than gate content.

Motion-heavy features use Framer Motion locally; the homepage handoff is CSS-only (sticky stage plus a negative margin), so it needs no scroll library.

Global `prefers-reduced-motion` handling sharply reduces animation/transition duration. Feature code should not deliberately defeat it.

## Accessibility

- WCAG AA contrast is the target.
- Do not use color alone to communicate state.
- Keyboard focus must remain visible.
- Modal/dialog flows must keep focus handling and Escape behaviour.
- Decorative oversized type/doodles should be hidden from assistive technology when they duplicate visible copy.
- Images need useful alt text when informative and empty/decorative treatment when they add no content.

- Analytics: none, deliberately. No analytics or error-tracking snippet ships; field measurement is not collected, so payload budgets in the release gate are the performance evidence.
- i18n: none, deliberately. The site is single-locale English (`lang="en"`, en-IN dates/numbers hardcode); add locales only on audience evidence.

## Icons

Use `lucide-react` for interface icons. Do not mix in arbitrary icon packs for isolated features.

Emoji are acceptable only where the existing playful public/event language calls for them; they should not replace semantic UI icons in admin or transactional flows.

## Design-change rule

Before adding a new visual system, identify whether the work belongs to the public IEEE, Events editorial, or Admin register. Extend that register first.

When a design change introduces a reusable token, font, motion rule, or layout convention, update this document and the global CSS deliberately rather than leaving the convention trapped in one component.

## Public audit interaction update (October 2026)

Desktop navigation remains available during scroll. Homepage core-team cards use the directory's public projection and manual scroll controls; names and published contacts remain visible. The curated photo gallery is free of a visible pause button: pointer hover, keyboard focus or a touch on the gallery pauses it; reduced-motion users receive a static seven-photo set. Motion resumes where it paused rather than snapping backward. The hero identity, tagline and live strip form a single centered, responsive column, without absolute bottom positioning. The identity hero occupies at least the full dynamic viewport height on desktop and mobile. Keep the title, tagline, and live programme strip vertically grouped with natural flex spacing; the next section must not peek into the initial viewport at scroll position zero. The decorative mascot is positioned within and clipped by the hero rather than fixed to the browser viewport, so it never covers subsequent headings. Paused animations keep their duplicate strips mounted inside clipped containers so native scrollbars never appear. The Home hero intentionally contains only IEEE/Sahrdaya identity, the branch tagline, and the small live programme strip: no descriptive paragraph or CTA buttons. Events and communities remain reachable from shared navigation and programme content. The shorter desktop composition and real content are visible without a staged reveal. Shared focus outlines and anchor offsets apply across page families; error and empty states must distinguish service failure from a genuinely empty programme. The hero ground is plain white — no blue radial wash behind the stars. The mobile bar has four cells (Home, Events, Societies, More); Infinia and Execom live in More, so a fifth empty column is a bug. The mobile dock mascot shares the desktop idle register — blink, look, jump, crouch and head bob — but never walks: its cell in the four-cell dock stays fixed, and reduced motion freezes it.

## Public discovery refinements (October 2026)

An empty programme uses a compact editorial row and a direct archive action. Execom search, group/topic and view preferences live in URL parameters and survive reload/Back. Public filters use at least 44px controls with readable mono labels; mobile Execom groups use full names in a native select. Member profiles use the shared Radix modal with background isolation and focus restoration. Empty data states describe unpublished content; filtered zero-results states offer a reset.


## Society discovery refinements (October 2026)

The community directory follows the shared URL-based discovery pattern: search and grid/list view survive reload and detail-page Back navigation. Search counts describe the current subset without repeating unbounded input. Network nodes show abbreviations, provide 44px targets, and disable destinations excluded by the active search. Full community names wrap in the list; descriptions join the row only when desktop width allows them. Directory content is visible in the server-rendered baseline. Generic society profiles use readable metadata and wrapping titles, with touch-sized activity links. Empty published data and zero search results have different recovery actions.
Generic society profiles expose About/People/Activity shortcuts, semantic facts in two columns on phones, complete wrapping headings and touch-sized community links. Preserve all public record counts and the bespoke WIE surface.

## Support and policy pages

- The mobile More sheet includes a labelled Help & branch group for Contact, certificate verification, programme fees and About. Keep these routes in its active state and preserve account focus handling.
- Contact offers direct self-service links before official branch contact details. Any account requirement is visible before navigation; contact links never send automatically.
- Long policy pages retain their official wording, use native section anchors and explicit ordered-list markers, and keep text within a readable column. Mobile contents use a compact visible link grid with stable height across fragment reloads; desktop contents remain alongside the text.
- Programme fee cards expose full event names and direct policy links. Display polish must not alter fees, discounts or payment behavior.

## Verification and event detail usability

- Credential ID lookup reports pending, invalid, active, revoked, superseded and unavailable states beside the input. A failed registry read returns 503 and never becomes an invalid-certificate claim. Keep all verification data no-store/noindex and preserve the safe public projection.
- The GET lookup remains usable without JavaScript, moves keyboard focus to its result after submission, and restores the displayed ID on browser history navigation. Invalid QR references offer an ID lookup recovery link.
- Generic event details show date/time/full venue/entry status before artwork on phones and below the title/artwork row on desktop. Use semantic facts and wrap all venue text. Critical title/navigation/artwork/actions remain server-visible.

Mobile native scrolling keeps focused controls clear of the fixed dock using bottom scroll padding/margins, including when JavaScript is disabled.

## Infinia showcase and Altair archive

Only the `/infinia` footer credits Aradhana 🌹 alongside Sourav P Bijoy. The shared footer credits Sourav alone. Keep the festival’s social links aligned with `src/lib/social-links.ts`.

`/infinia` is INFINIA 3.0. The shared dock stays mounted. The headline is “Beyond boundaries. Into possibilities.” The separate “Meet me at Sahrdaya.” campus invitation sits between the workshop lab and programme. The site renders the core copy and anchors on the server; only this route loads the interactive pixel scenes and planner. Festival links use interruptible easing, focus their destination, and jump instantly with Pause or reduced motion. The provisional programme and PNG keepsakes are not registration or proof of admission. The three workshop photos are explicitly identified as the 2025 archive. Edit the lab, stage and registration teasers directly in `festival.html`. The closing invitation links to the separate 2025 archive as “Explore INFINIA 2.0”; it is not a registration link. Maintain the script-free server template, scoped styles and route-specific effects in `src/features/infinia/`.

- Reserve the campus for the arrival chapter and keepsakes, not the opening valley. `campus.js` draws the stepped entrance and continuous foreground for the scene and itinerary. Keep the horizon attached to the steps for every crop. The pixel trail and expanding campus follow native scroll; Pause and reduced motion show the settled artwork.
- Canonical chapters are /infinia/2025 and /infinia/2024, latest first. Keep galleries on each edition page specific to its year. Historical numbers include edition/source labels; session attendance and pre-event registrations stay separate.
- On the 3.0 landing page, **INFINIA Rewind** (`#rewind`) between On stage and Campus is a look back at both editions. The **Time Capsule** design keeps a single taped print, Pip sticker, handwritten Rewind caption and pixel year seal. Keep the image and pixel wipe in the same rotating frame; the portrait lantern must not be cropped into a landscape. The short cut opens on stage and closes with the lantern release. Always show the year of the current moment; it is not a 3.0 lineup announcement. Tap or Enter to advance, swipe either way, hold or press Space to pause/resume. Keep the media free of navigation chrome. Reduced motion uses stills; page Pause motion, off-screen and hidden states suspend playback. Keep silent film posters and source years together in `src/features/infinia/rewindMedia.js`. Use only approved archive sources, not the internal video collection.
- INFINIA replaces FLAGSHIPS in shared desktop and mobile More navigation. Rainbow text uses contrast-safe palettes, pauses on hover/focus, stops under reduced motion and respects forced colours. Preserve the four dock destinations.
- Critical copy and chapter links render in SSR. Workshop disclosures use native details. Poster/photo viewers use accessible Radix dialogs with Escape, focus trapping and focus return. Preserve full image framing and visible captions.
- The 2024 leaf uses a three-film hero group and one separate silent robot-football scene. The active desktop hero may play three portrait clips together; mobile plays only its RC clip with two companion stills. Only the stage containing the viewport centre may autoplay; sources mount only after entering that stage, and off-screen/page-hidden/user-paused scenes suspend playback. Reduced motion, data saving and slow connections use source-free corresponding stills; rejected autoplay retains a usable play button, and resource failure restores the still. The hero flight panel loops only its clear opening three seconds. The full 2024 highlights player stays user-initiated with native controls and text descriptions. No 2024 footage is mounted on the 2025 leaf.
- Altair retains its independent blue/slate archive, 2023 brochure status and 2022/2023 galleries. No successor relationship, future date, award or unsupported outcome is inferred.
- Scoped CSS preserves all other page identities. The route-scoped Latin display font is preloaded from the same origin, uses swap fallback and includes its OFL licence. See docs/infinia-showcase-20261004.md for Drive provenance and docs/infinia-playful-20261005.md for the current reference boundary and interaction plan.
## Homepage cold-load behaviour (November 2026)

The homepage identity is the LCP element on a cold phone, so it may never wait for JavaScript — and the page must stay whole without it:

- The wordmark (`IEEE` / `SAHRDAYA`) is rendered opaque with the server document: no reveal hook, no `opacity: 0` in JS or CSS, Press Start 2P unchanged. Only the subordinate rows (the tagline and the three words) move into place, and they animate with a transform that starts opaque (`hero-reveal` in `globals.css`); `prefers-reduced-motion` shows the final geometry. Do not reintroduce a JS `initial` state or a fade on the hero text.
- The hero paints its paper background from the stylesheet; the star canvas is a client-only layer on top of it.
- Every homepage section (`NowAtSahrdaya`, `Execom`, the curated gallery) stays in the server document in document order. Deferral is native `loading="lazy"` and `decoding="async"`, never withholding markup: no section mounts on approach, and no marquee copy is dropped for performance.
- Uploaded portraits and banners use `buildSrcSet` with an explicit `sizes`. The seven curated gallery photographs ship exactly two checked-in derivatives each (`-320w.webp`, `-480w.webp`, 4:3) for their 166px/260px cards, verified by `node scripts/generate-gallery-derivatives.mjs --check`; the original stays the `src`, so a missing derivative still renders. Do not add derivatives for other static media without a measured need.

## Mobile dock and split brand (November 2026)

- Tapping the tab you are already on scrolls back to the top (smooth, or instant under reduced motion); other tabs navigate and keep the scroll position.
- The More sheet's brand row separates the two halves of the `/Ieee.svg` lockup: `IeeeMark` at 24px in IEEE blue, then "IEEE SAHRDAYA SB" as 11px tracked uppercase type. The mark and the wordmark size independently. The Sahrdaya crest is no longer used there — at 36px its arced "Education is Dedication" wording is unreadable, and it is the college mark, not the branch's.
- `src/components/IeeeMark.tsx` is the single source for the diamond; it is extracted from the same SVG so the geometry cannot drift from the footer and hero lockups.

### INFINIA arcade and public captions

Use a single contextual caption (e.g. “On stage”), not paired brand and chapter labels. Keep dates and the historic edition on archived media. Let stars show progress; lane numbers, position and score belong in the polite screen-reader status, not a visible activity log.

- Star Catch: tap a platform, drag horizontally or use arrow keys. Six catches earn the flight-plan stamp and reveal Aurora on the postcard. With motion paused or reduced, selecting the correct platform is sufficient; otherwise the star must reach Pip. Leaving the field pauses the round. No countdown or lives.
- Dark Room: flip a cross of neighbours, undo or reset, and light nine tiles. Each level is scrambled by reversible taps from a lit board. First win earns the stamp. Five boards loop; only stamps and the existing shortlist persist across visits.
- Chapter links ease to the destination and transfer focus on arrival. Wheel/touch/keyboard gestures interrupt travel; never replace native input. Decorative scroll smoothing stops with Pause and reduced motion. Test with `tests/e2e/arcade-games.e2e.ts` and the festival cases in `flagship-stories.e2e.ts`.

### Postcard

The INFINIA editor prints a 3:2 landscape PNG at 1800 × 1200. The print shows Pip above a mountain lake, with the INFINIA wordmark and an optional handwritten name. Leave the sky free of copy. Dawn, Dusk and Midnight are always available; Star Catch reveals Aurora and collecting the three hidden stars reveals Orbit. The signature does not belong in storage, analytics, a URL or an account profile. Only a deliberate save or native file share exports the rendered image. Check the five-button layout at 320px, the download against the canvas and the save fallback without file sharing.

### Experience review · search and participant states

Search has a visible dock entry alongside More so that sign-in and help remain
one tap away. Both launch the existing native palette; Ctrl/⌘ K is global
outside staff pages. The public index uses a typed kind, not legacy fragment
paths, for people, events and chapters. Never include private account data in
that index or retain queries. Member fragment targets can be articles or
figures, on a profile or Teams. Preserve focus on direct entry and navigation.

Keep one homepage festival link. Only the authenticated festival response
decides the next action. Saved plans do not reserve seats. Share the latest
local postcard PNG on supported devices; otherwise offer a deliberate
clipboard copy or image view, always retaining download. Test reduced motion,
short landscape phones, all five skies, ExeCom filtering and keyboard focus.
Registration progress counts form steps only; the checkout is separate.
Keep pass and payment QR labels distinct and retain server-controlled eligibility.
For an owner's newly confirmed paid INFINIA ticket, the 4.35-second arrival has two beats. The tick draws with small sparks and Pip stays readable for about two seconds. At 2.8 seconds the separate full-screen radial star flight starts as the approval recedes, the ridge zooms and the pass lands. Do not run that flight under the tick. Replay uses the same timing. Skip and Escape reveal the pass immediately; reduced motion bypasses the arrival. Never delay payment verification or ticket issuance for this effect.
No public preview may collect payments or connect to a participant database.
