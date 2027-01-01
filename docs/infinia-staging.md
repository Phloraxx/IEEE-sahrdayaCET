# INFINIA 3.0 · staging review

**Staging only. Sales disabled by default.** Use the [organiser guide](infinia-organiser-guide.md) for festival settings. Keep the six tracks as teasers until approved. Do not publish fees, open sales or use production credentials for this rehearsal.

## Explicit real-money pilot (not a rehearsal)

The homepage links to INFINIA once. Registration and personalised actions live on the festival page, not in its navigation. Keep pilot warnings in the booking terms, consent and payment screen, not in the public hero, footer or sign-in prompt. The postcard uses the festival wordmark independently of the header logos.

Only the staging festival may opt into real INR collections. Require zero pending orders before changing collectors, an active PayGate relay, verified participant email and fresh consent. Use the dedicated scoped loopback adapter, staging-only key, polling and status reads with jobs enabled. Never reuse the merchant key in the web app. No simulator in pilot mode. The pilot is **not** a production ticket. A paid cancellation does not refund; booking again is a separate charge. Pause checkout on relay issues, retain status polling and mail until outstanding orders settle. Never change provider mid-order.

With mail in allowlist mode, only confirmed, provider-paid pilot tickets to the matching verified account qualify for direct delivery. Other recipients and historic lab tickets retain the normal mail policy. Verify relay status, SMTP acceptance and actual inbox delivery separately. Discounted entrants must show a current IEEE card and photo ID unless previously verified in People. Scanner operators enter the card number to match the claim and log verification; refer discrepancies to the desk. No automatic IEEE directory lookup.

## PayGate polling (isolated rehearsal)

Configure the `ieee-staging` environment, never the image. Confirm no pending legacy orders before switching. Use the isolated lab's `PAYGATE_URL` (HTTPS or container loopback), its server-only merchant `PAYGATE_LAB_API_KEY` (overrides the legacy key only for non-production polling sandbox), `PAYGATE_BENEFICIARY`, `PAYGATE_MODE=polling`, `PAYGATE_SANDBOX=1`, `PAYGATE_STATUS_READ=1` and `JOBS_ENABLED=1`. Leave the polling webhook unset. Check `/health` returns `ok`, `lab` and `polling` true and no pilot. Do not relabel a live or pilot collector as a sandbox. If there is no isolated lab, keep checkout disabled.

The pilot merchant adapter must accept ₹1,200 and ₹1,600 on creation and still read historical ₹1,400 orders. Keep pilot and production data, credentials and reconciliation independent. Production needs a non-pilot collector, not a relabelled pilot. A successful health response alone is not payment acceptance.

## Frozen payment quotes

For polling orders, persist the returned fee, GST on that fee and matching
adjustment in integer paise. Require a complete breakdown that adds to the
provider total, or no breakdown for older responses. Show the exact total and the fee rate at INFINIA checkout. Keep the
itemised amounts on receipts. Offer QR download and payment status checks,
not a UPI app link. Never add fees to the returned QR amount or recalculate
an old quote from current prices. This does not authorize a production collector
switch: an unscoped pilot is not a production merchant.

## Operators

1. Deploy staging only via successful `dev` CI. Branch admins can open `/admin/infinia` to check confirmed registrations, pending payments, waitlist and attendance. Use the existing scoped links for participant records, sessions, certificates and scanning. With no linked event, the desk shows a closed state instead of misleading zeros.
2. The festival website lives in the source. No admin page edits the visual design, public programme, publish schedule or workshop catalogue. There is no secondary updates page. The homepage entry uses the festival button style. General navigation always leads to the public festival.
3. No event link, sales enablement or workshop approvals are created through this desk. The release remains blocked until organisers confirm the canonical event, booking terms, eligibility and workshop rules. Keep the existing schema compatible: seat assignments are transaction data, not editorial features.
4. Use the switches in Controls; do not arm sales outside an isolated rehearsal. Check the audit log and restore the prior settings.
5. Turn **Reservations** off without a reason, refresh and test a stale submission. Turn **Checkout** off independently to stop new payment initiation and paid reservations. Existing external provider sessions may still accept money. Do not stop confirmation, reconciliation, ticket or scanning services. Only resume the affected switch after checking the reason, ledger, latest health and outstanding reservations. Disable sales before editing critical terms. Use the audit log to identify the last change.
6. My INFINIA uses the existing session, registrations and credentials. Calendar download is a snapshot; re-import after changes. Unsubmitted edits (including contact and optional IEEE ID) and the current chapter are local to this browser and account. They expire after seven days of inactivity, are discarded on next read after expiry and cleared on sign-out or successful submission. No seat is held. Consent and payment data are not restored. Submitted price and terms are checked again. Pending or ambiguous: ask for the support reference privately, **never suggest paying twice**, escalate to finance. A mailed QR is not proof of current eligibility. Disabled or ended scanning keeps the confirmed booking and support ID visible without a QR. The support ID alone is not authorisation to admit someone.
7. For required selection the effective ceiling is the lower of event capacity and total capacity across released, ready, upcoming tracks. An unexpired offer reserves one pass, not a specific workshop. Capacity edits cannot displace existing assignments or active offers. The canonical waitlist promotes in order when reconciled. No separate track waitlist is enabled. Before opening, verify both total occupancy and each individual session on the dashboard.

8. Assign **event check-in** with explicit shift times. General entry and workshop must be separate sessions. A linked workshop requires a released track and the attendee’s current assignment. The scanner and admin manual credits both check this. Do not grant admin for scanner access. Escalate wrong-workshop, payment review or locked attendance to the lead; correcting an attendance mistake does not reassign the pass. A replay does not grant another admission. A shift is scoped to the event, not to an individual room.

## Content and launch register

| Required decision | Owner to assign | Current fallback / gate |
| --- | --- | --- |
| Dates, venue, rooms, access routes, safety capacity | Festival chair and campus | Provisional programme; no sale |
| Fees, discounts, eligibility, identity checks, cancellations, refunds, transfer cutoffs, waitlist | Finance and registration | No pass offer; require written sign-off |
| Workshops, instructors, attendance rules, prerequisites, selection deadline | Programme | Tentative timing, no assignment promise |
| Lineup, artist and sponsor assets, destinations and rights | Editorial | Text teaser or omit |
| Catering, travel, accommodation, directions | Operations | No benefits promised |
| Feedback, recap, gallery permissions, certificate criteria | Editorial and certificates | Omit; existing approved credentials only |
| Sandbox, mail capture, relay telemetry, issuer access, staff test identities | Integration leads | No live providers; wallet controls absent |

## Referrals and interest

Use only synthetic names and test sign-in emails in automated checks. The v9 migration creates empty referral and interest tables; it does not import a roster, change sales or send mail. Protect existing authorised pilot data: never reseed the pilot, commit volunteer sheets, or copy staging records to production as part of deployment. Verify per-account isolation in My INFINIA. Test sold-out interest and queue modes separately with fixtures: the interest list reserves nothing, while enabling Waitlist lets the queue reserve released passes. The pilot may intentionally hide the public workshops. Never disable pilot protections to preview them.

## Duty desk and rollback

- Incident lead owns the timeline, pauses, incident log and restart approval. Web lead checks staging fingerprint, health, jobs, disk, restore point and cache headers before shift handoff. Entry lead assigns one manual lane per roster partition during connectivity loss; log timestamp, operator and opaque reference on a controlled offline roster; reconcile before returning to other lanes. No cross-device guarantees offline. Stop if identity or prior use cannot be determined. Destroy reconciled rosters per retention policy.
- Proposed alerts, **not provisioned**: web lead on two failed health checks in a minute, disk >80%, backup older than 24h or job lag >2 min. Finance lead for any mismatched amount, late money, duplicate admission, relay signal unknown or heartbeat >2 min. Pause checkout and check provider evidence. Mail lead on terminal failure, oldest urgent queue age >5 min or projected daily cap exhaustion. Do not call accepted mail delivered. Exercise with synthetic errors and a local capture service, never a real page or alert. For interrupted login return via the intended registration URL; don't create a second booking.
- Only a successful `dev` CI deployment may update staging. Check `healthz`, rendered fingerprint, noindex and signed-out guards. For v9 rollback disable sales and revert behaviour **retaining v9 support**. A v8 or older binary must not run against an upgraded volume. If a restore becomes necessary, stop writers with operator approval, verify a matching pre-upgrade staging backup on isolated storage, check integrity and reconcile post-backup writes before switching. Never edit the marker or mount production storage. See [migration rules](sqlite-migrations.md) and [deployment procedures](deployment.md).

## Evidence and limits

Run `bunx tsx tests/integration-festival.mjs` locally on a clean checkout with locked dependencies. It constructs its own temporary database, synthetic records and in-memory provider and mail capture. Local Mac arm64, Node 26, single JS process, overlapping requests, SQLite serialized writes. Not a network benchmark. The six-track fixture accepts 300 of 550 attempts, then exercises 300 simulated payment notifications, replays and admissions. This does not establish live payment capacity. Check each receiving route’s rolling 24-hour budget and phone status before opening.

Provider loss simulation: 20 unavailable reads in ~1.25s, 100 in ~10.1s with synthetic immediate probes. Provider grace of 600s plus the current 600s lookahead makes a 15-minute session eligible immediately. Keep 20 reads per minute and 15s start budget; 100 is not proven safe with network latency or quotas. The 594 allowed adjustments and rejected boundaries are exercised separately. No real provider status, delivery or device evidence is implied.

**Outstanding blockers:** business approvals and deployment-specific configuration; complete personalised eligibility matrix and mode-specific presentation; independent track waitlists and further race coverage for transfers and cancellations; staff-scoped volunteer stations, redemption, financial review and relay monitoring; wallet issuance, trusted offline ticket, consent-based plans, scheduled campaigns, sharing, analytics and media publishing; end-to-end certificate and refund operations; real Android/iOS and assistive tech, operational restore and failover drills. This is not an event-day release.
