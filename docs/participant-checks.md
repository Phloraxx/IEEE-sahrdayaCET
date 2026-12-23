# Participant experience · local acceptance log

[Implementation plan](participant-experience.md) · 23 December 2026 · local feature branch only. No remote deployment or migration. Evidence uses the repository browser seed, a fake provider and disabled mail/jobs. The linked festival and its paused reservations in the demo are fictional, not an announcement.

## Review in the test browser

- [x] Start on **My Events**. Use Cmd/Ctrl K, or More → Search website. Type a page, society, event, “campus”, “install” or “QR”. Arrows move, Enter opens, Escape returns focus. With the public index blocked the static actions still work. The admin workspace retains its own Find command.
- [x] Open a confirmed event ticket. Enlarge QR and press Escape. A failed QR can be retried, a cancelled credential returns 404 from the image route, and attendee-only links remain private. The optional QR download is a file the participant must delete, not a synchronised offline pass.
- [x] Review a registration and the pending payment fixture. The stored example is INR 160.00 + 0.37 = 160.37. The browser does not confirm payment. The My INFINIA companion shows the next real commitment where available; the local rehearsal used a confirmed attendee during a reservation pause.
- [x] Check /about#membership and /about#campus. The campus illustration uses the original sprite cropped around the main hall. Use the map for the campus, not room guidance. Check /admin/infinia as a branch admin and the scanner with a scoped test user.
- [x] On /install, verify the manifest, installation help and raster sizes. After a connected visit, disconnect and reload My Events. Only /offline.html is in Cache Storage. API reads fail rather than returning HTML. Reconnect and choose Try again. An unknown URL still returns an illustrated HTTP 404 without JavaScript.
- [x] Render sample ticket, receipt and certificate messages locally, including plain-text actions. Unit tests cover a disabled QR, unconfirmed time, escaped markup, exact receipt amount, partial refund, PDF generation and credential links. The cancellation template has a support link. No external delivery.

## Evidence

- Production-mode local build, type generation/TypeScript, ESLint with zero warnings, docs, runtime syntax and whitespace checks. Build output includes non-blocking bundler warnings.
- 101 unit files, 723 tests. SQLite integration: 336 database, 148 migrations, 51 storage guard and 61 remediation assertions (596 total).
- 45 Chromium checks in participant-journey, registration-body, payment-page, ticket-lifecycle, my-events, event-detail-programme, support-navigation-polish, mobile-navbar, attendance-v2, desk-roster and member-pricing. Another 44 checks in flagship-stories, public-discovery, public-reduced-motion, admin-desk and auth-session. These are selected suites, not the entire release gate.
- QR regression: seed identifiers now use the same accepted prefix as issued tickets. The test deliberately fails the first image request, retries, then verifies a decoded image in the enlarged view. Production validation is unchanged.
- Server/client comparison exposed en-IN AM/PM casing differences on both the private pass and staff desk. Both now use the existing date formatter. Confirmed matching displayed text on the synthetic pass and desk after rebuild.
- Chrome for Testing with a signed-in synthetic account; Chromium captures and viewport emulation, including 320 and 390 px checks. QR images masked in the review files. Screenshots and temporary databases are outside Git.

## Not verified or intentionally excluded

Real-device installation and scanner optics, production provider or SMTP, inbox delivery and client-specific rendering, a physical accessible route, and live event staffing. No production snapshot, real mail, real charge, push or deployment. Disconnecting does not permit admission, background writes, account access or offline checkout. The browser offers installation only when supported. No new organiser CMS, room coordinates or unapproved event facts.

### Directory, PWA and ticket artwork follow-up · local only

- Public search uses the society directory’s visible team roster. Verified search by name, role and society code, links to the focused card on phone, omission of contact data, hidden chapters and admin shortcut ownership.
- Chrome for Testing: a clean regular profile on loopback raised a real `beforeinstallprompt`; the signed-in preview retained it and showed the native-ready Install app button. No installation performed. Simulated dismissal and `appinstalled` checked separately. Manual steps remain available in unsupported browsers. No physical iPhone or Android verification.
- Ticket HTML rendered locally with synthetic data and a masked QR in the screenshots. Confirmed amount, date, unavailable QR and requirements using unit tests. No outbound delivery or inbox compatibility claim.
- Original dusk artwork: desktop and portrait, status preserved, no-JavaScript 404 at 320px. Final repeat: production build, lint, typecheck, docs, runtime syntax, 723 unit tests and 34 Chromium tests passed, including the CSP bootstrap hash and offline fallback.
