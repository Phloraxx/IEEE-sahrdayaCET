# IEEE Sahrdaya Student Branch

The platform serves three audiences:

- **Visitors** discover programmes, societies and the executive committee. Public pages must work without a member account.
- **Participants** register, complete payment when required, and retrieve their tickets and certificates. A browser redirect alone never proves payment.
- **Staff** publish events, manage registrations and attendance, reconcile payments and issue certificates within their assigned scope. Branch administrators also manage accounts and appointments.

The `/pricing` page lists open programmes explicitly titled as workshops or seminars. Past events and their original fees remain in the event archive. This display filter does not control registration or payments.

The public `/infinia` page previews INFINIA 3.0. Visitors can explore two proposed days and save a souvenir plan. Picks and game stamps stay in browser storage; a typed name is for the local artwork only. These actions do not reserve places or create registrations. Earlier editions retain separate year URLs.

Use the existing platform rather than building a separate login, database or staff dashboard for an individual event. Keep public event information separate from attendee-only details such as joining instructions.

See [design](design.md) for interaction rules, [architecture](architecture.md) for data ownership and [security](security-architecture.md) for access checks.

### Search and retired articles

The festival preview uses WebPage metadata until dates are confirmed. Update INFINIA_LAST_MODIFIED for significant changes. When a schedule is public, publish matching Event data and validate it before requesting indexing. Keep the current preview separate from past editions.

Four retired article addresses redirect permanently to the corresponding branch information, membership instructions, highlights and 2024 recap. Unmapped articles remain missing. The sitemap is production-only. After production releases, compare its URL count and download date with Search Console, then review clicks, impressions and indexing for the changed URLs.
