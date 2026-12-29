# Participant experience · local build plan

**Boundary:** local development only, on the existing feature branch. No pushes, deployments, production data or real delivery. Use isolated browser fixtures. Preserve current uncommitted changes. No second booking engine, CMS, or app shell containing account data.

## Scope and order

Numbering was used twice. Deliver the common path first (1–4), then both interpretations of 7–8 (email, branch/community discovery, campus, operations). Preserve the existing certificate centre links; a new passport, externally signed wallet credentials, new personal-data exports and new financial workflows are not implicit in this change.

| Slice | Owner / changes | Acceptance and failure behaviour |
| --- | --- | --- |
| 1 · Admit | Existing ticket loader, ticket scene from My Events, focus-managed QR viewer, print and calendar. | One tap to stationary high-contrast QR. Respect owner vs capability, past, disabled, invalid and used cases. Never change admission or payment state in the browser. Fallback support ID. |
| 2 · Reserve and pay | RegisterPage and PaymentPage, current commands, controlled review summary and payment recovery. | No extra steps for free events. Price, coupon and workshop state from current sources. Preserve Google return, draft/offer behaviour, financial idempotency, expiry and pay-once language. |
| 3 · Discover | Existing /events/:slug SSR and its registration action. | Date, venue, fees, calendar, existing availability and personal CTA remain usable on phones. No invented rooms or seats. |
| 4 · My INFINIA | Owner-only schedule, gate status, next commitment, calendar and support. | Confirmed assignments only. Distinguish plans from bookings. No placeholder schedule or deadlines. Keep workshop switching and certificate access. |
| 5 · Find | Public search loader + keyboard/touch palette; account and desk links still enforce authorisation. | Index only already-published pages, events, visible societies and approved destinations. Avoid full directory in shared root. Escape returns focus, arrows select, no query analytics. |
| 6 · Move and recover | Router transitions, 404 and error UI, site manifest, install instructions, offline shell. | Respect reduced motion. Support direct URLs, history, offline revisit. No private response storage in service worker. Never replay writes. Explain unsupported install environments. |
| 7 · Campus + community | Real campus illustration and manual hotspots for confirmed facts, accessible text, directions; About/contact membership path. | No fabricated geography. Verified room-level routes, entrance and accessibility pins require organiser confirmation. |
| 8 · Run the event | Existing event-scoped admin workspace and volunteer check-in. | Shortcuts to actual operational records; no new grant or hidden data. Help staff recognise duplicate, offline, invalid and expired scans. |
| 9 · Notify | Current transactional renderer and durable outbox. | Label pass, receipt and credential actions, preserve plain text, encoding, financial evidence, queue priority and suppression. Render locally only. |

## Implementation choices

Reuse IEEE blue, perforated ticket and campus motifs, festival purple only on canonical festival surfaces. Use existing React Router, Radix, Motion and native web APIs. Do not introduce a general UI framework or large global eager chunks. Keep verification and offline separate: an offline page is not proof of entry. No automatic saving of attendee tickets. Any offline pass is opt-in, minimal, device-bound by explicit user choice, expiring and never authoritative; test deletion or use a deliberately user-managed download rather than silently retaining sensitive records. No service worker control of auth, admin writes, payment callbacks, data requests or APIs. Rollback: remove registration hook, deploy a same-path worker that deletes its own named shell cache and unregisters; keep the static fallback through the transition. No DB migrations planned.

## Review rhythm

Trace loader → UI → mutation → test first. Use local SSR build and signed-in synthetic Chrome at desktop and 320/390 px. Verify reduced motion, keyboard and hidden data, exercise network failures and an unknown URL. Record evidence and unresolved decisions in [participant-checks.md](participant-checks.md). Keep previews out of git. No changes to production or staging.

## Build and test decisions · continuation

1. Registration uses an inline, live summary, not another modal. Confirmed price belongs to the payment provider; show the discount-adjusted fee separately from the exact UPI adjustment. Test pending and expired checkout with synthetic provider data. Never suggest a second payment. Do not treat browser status as settlement.
2. Event discovery keeps its anonymous, indexable programme. Promote time, venue, currency and the existing calendar; add directions only for a known campus, not every offline event. Keep the festival companion scoped to the current signed-in account. Preserve the admission ID fallback.
3. Search is a deliberately small projection of public listing data fetched on demand. Filter locally (including multi-word and accent-insensitive matches); no search terms sent in a URL. The same palette supports keyboard, mobile navigation and launch shortcuts. On partial failure keep page commands. Escape restores focus. Avoid scanner and editor keystroke capture.
4. Use the native route transition already present on the dock, opting additional links into it without animating mutations. Standalone installation uses the existing manifest with correctly sized artwork. Only a fixed, non-personal, self-contained offline document may enter Cache Storage. Preserve HTTP errors; never replace JSON with HTML. Test an online visit followed by a disconnected reload and inspect actual cache keys. No automatic POST retries.
5. Reuse the campus masthead and official map destination; link directly to membership steps, societies and branch support. For operations show actionable exception counts, whether the data is stale, and an explicit operator decision after a scan. Retain scoped loaders and commands. No parallel roster or attendance store.
6. Make the current outbox messages useful without images and HTML; include safe links and IST. Render hostile fixture text to confirm escaping, and confirm no external transport. Run type generation, lint, docs, unit tests, production build and isolated Playwright checks. Record exact failures, including any unrelated baseline issues. Local Chrome only; neither a deployment nor a payment-provider certification.

## Follow-up · discovery, installation and visual identity

- Search public ExeCom roster cards by name, role or chapter. Include society short codes, distinct society and member results and keyboard/touch filters. Exclude hidden rows, personal contacts and staff accounts. Keep the existing administrative Find separate.
- More → Install and the palette lead to a primary install control. Consume a browser-provided install event only on user input; provide practical instructions when no native prompt is supplied. Test cancellation, installed mode and fallback without installing anything on the owner’s device.
- Rebuild the HTML ticket around the INFINIA pass: same orbital illustration, ridge, astronaut, tear-off date and lavender action. Keep text live, QR high contrast, exact money, requirements and entry guidance working without images. Use a local synthetic render, never send.
- Replace the public error screen with an original pixel-art night landscape. Preserve response status, server-side recovery, readable text, reduced motion and narrow phone layouts. Re-run targeted checks and refresh the signed-in loopback preview only.
