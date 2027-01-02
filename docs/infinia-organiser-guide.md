# INFINIA 3.0 · Organiser guide

**16–17 January 2027 · Sahrdaya, Kodakara · all times IST**
Registration and workshop selection open together during the configured registration window (IST) only when enabled. Six workshops, **50 seats each**. Standard **₹1,600** · declared IEEE member **₹1,200**. Each pass includes exactly one workshop; selection is final at registration. The provider may add a separate payment-matching adjustment at checkout. No automatic sale just because the date changed.

Use “UPI” or “payment gateway” in attendee and organiser messages. Keep provider IDs, verification headers, transaction references and stored payment records unchanged.

**Collected** on the INFINIA, event and finance dashboards counts the registration fee after discounts, excluding gateway fees, GST on those fees and matching adjustments. Refunds reduce the net by at most the registration fee per payment. Individual payment records retain the full transaction amounts.

## Right now — keep the announcement live locally

Leave the lineup empty and the switch off. The public site shows the dates, a two-day calendar download and “Coming soon”. The programme is a preview, not confirmed timings. The six map buildings are landmarks, not six workshop assignments. Flight Plan is a local bookmark, never a booking. The calendar’s exclusive end date of Jan 18 means Jan 16 and 17 only.

| Local preview | What to check |
| --- | --- |
| [Festival](http://127.0.0.1:3763/infinia) | Explore the fest scrolls to the story. Calendar at the bottom. No public price or opening date. |
| [Workshops](http://127.0.0.1:3763/infinia#workshop) | Tap the lab for six pixel monitors, each with its own planet and Coming Soon message. The archive is marked 2025. |
| [Inline map](http://127.0.0.1:3763/infinia#campus) | Search 3207 or Library. 1216 and 1217 have two matches in the source. |
| [Decennial Block](http://127.0.0.1:3763/infinia#block-5) | The fifth pin and its floors should be selected. Arrow keys move between buildings. |

This preview uses a separate empty local database. It has **no real Google sign-in, payments or outgoing mail**. No local administrator bypass. The signed-in pages require the normal app session or the isolated test fixtures.

## Local review only

The separate rehearsal at 127.0.0.1:3873 uses test accounts, its own fixture DB, a simulated date, the Go PayGate lab and captured mail. Run the workspace launcher `Open INFINIA preview.command` to reopen the admin and participant windows. The extra public preview tab is independent and stays closed for registration. In the participant window, select a track, accept terms and continue. Use **Simulate payment · no money** at the bottom right on checkout. Never scan a payment code in a rehearsal. Check **My pass** after confirmation, then **Refresh** in the admin desk. The test hour, sample titles, programme slots and transactions are not live data. None of the rehearsal tooling ships in the app.

## Before opening · set up once

1. **Programme lead:** Create one closed **draft** in Events, with INFINIA in its name, actual Jan 16 start / Jan 17 end, confirmed venue and internal registration. Leave event registration disabled while linking. Set max capacity to **300**, opening to the approved date and time in IST, and deadline before the workshops. Set the fee to ₹1,600 (160000 paise), then confirm pass inclusions, eligibility, refund terms, waitlist choice and any extra required questions. Don't mark paid admission free to pass the checks.
2. **Admin:** In `/admin/infinia`, select the correct draft and **Link this draft permanently**. Check its ID first. Do not publish a second, unlinked event that could accept bookings outside the festival rules.
3. **Programme lead:** In INFINIA → One-time setup, supply approved event start/end, registration window and the day-two lab start in IST. The initial opening suggestion is 1 January 2027 at 18:00 IST (12:30 UTC). The closing time must be confirmed. Do not use placeholder times. The form creates six parallel three-hour sessions on Jan 17 with 50 seats each. Only use it before adding sessions; existing bookings and sessions are protected.
4. **Admin:** Paste a private JSON array in track order. Each of the six objects needs `title`, `instructor` (including required credits) and `prerequisites`; `venue` is optional. Keep the actual file and contact details out of Git. Confirm pass terms, eligibility, dates and prices. **Approve setup · keep sales off** records the details, 25% IEEE discount, schedule, tracks and audit together. It does not enable sales, attendance or scanning. Review the resulting event and finance approvals.
5. **Payments:** Live INFINIA requires an approved production polling collector, HTTPS, production namespace, status reads, beneficiary, dedicated merchant credentials, jobs and payments enabled. No generic pilot key, sandbox or legacy webhook secret. Check the receiving phones, daily budgets and exceptional orders separately. Production checks collector mode before enabling sales or resuming. Confirm both base prices through receipt and ticket with authorised payments before public launch.
6. **Admin:** Review **checks remaining** and confirm the time window. When authorised, turn on Registration, Reservations and Checkout. The time gate still applies. Switching **Reservations** off pauses new bookings immediately but preserves existing holds and payment access. **Checkout** also blocks new payment starts. Neither cancels an already-issued provider order. Recheck as a signed-out participant and keep the desk open.

**Schedule later:** A prepared pass can be sold with the venue and both full festival days confirmed, without publishing clock times. Keep the timetable hidden and the event date-only until the programme is final. Personal calendars then show an all-day festival with no provisional workshop time. Confirm event hours and all six rooms and times before switching on timetable publication. This does not change the registration window, approval, payment, pause or capacity checks.

## Desk & pass policy

- **Overview**: counts include pending holds in seats used. **Payments & mail**: check cases and the message queue. **Controls** opens first. Each switch saves immediately, logs the change and needs no reason. The registration master respects approvals and the booking window. Reservations and Checkout independently stop new holds and payment starts. They do not stop payment verification. Waitlist cannot be disabled while active entries exist. Entry QR & scanning controls gate codes, not the payment QR.
- **Festival page** switches: show pass prices while open, instructors, and all rooms & timings. The first two affect the poster only. Inventory totals are admin-only. Public pages and the picker show Open, Filling fast (70% or more) or Full, never exact counts. The schedule switch also affects participant schedules. Sold-out tracks still say Full. Check the public view after a refresh.
- **After simulated payment**, look for the approval tick, Pip and the animated pass. Use Replay on an active paid ticket, or Skip to ticket during the reveal. Reduced-motion users go straight to the pass.
- **You → College → Workshop → Pass → Review**. Before submitting, you can revisit each chapter. Edits resume on the same browser and account, not across devices. They do not reserve a seat. The selected workshop locks at submission, not at check-in. Workshop rooms and times are separate from the public building map.
- The optional IEEE claim accepts 8 or 9 digits. A format check and an active-pass duplicate check are not proof of active IEEE membership. Ask for proof at entry; agree how to handle discrepancies before selling. A claim never verifies a student's whole account. Authorised officers can check the number or primary email in [IEEE Membership Validator](https://ieee.org/mv/). The link on the admin registration record sends no ID. A declared ID is not verified automatically.
- **Sold out, waitlist off:** “I’m interested” opens My INFINIA. The signed-in attendee must opt in before their email is listed under **Overview → Pass interest**. One entry per account, removable by that attendee. No automatic mail, offer, payment, or hold. Contact only for reopened passes. Registration clears the request. Enabling the waitlist replaces the interest button, never auto-enrols interested users, and uses the normal reservation rules.
- **INFINIA → Referrals** (admin only): paste approved name/email pairs separated by a comma or tab, one per line, without headers. Only the volunteer response sheet determines who gets a code. Use their Sahrdaya Google sign-in address (@sahrdaya.ac.in). The EXECOM sheet is for address lookup only. If a campus address is missing or ambiguous, use the email the volunteer submitted in their own response, never a personal address taken from EXECOM. Do not add extra committee members. Codes use the first name, then 02, 03 on collision. Reimporting identical pairs keeps existing codes. A conflicting email rejects the whole batch. Keep rosters and exports private, never in source control.
- The private referral leaderboard at `/admin/infinia?tab=referrals` scores each confirmed paid pass by the referred attendee’s college at registration: 1 point if the name contains “Sahrdaya” (case-insensitive), 2 for another college. Missing colleges, pending, cancelled and refunded passes earn no points. Ties share rank; zero stays unranked. Search and the pending-payment filter preserve overall ranks. CSV always exports the full roster.
- `/infinia?ref=CODE` carries a code through sign-in to the editable pass step. Only known codes are accepted. Tracking only: no discount, rewards or public ranking. Confirmed paid passes count, pending is separate. Cancelled/refunded registrations do not count. Volunteers see only their own code, link, points and totals in My INFINIA after signing in with the matching verified email; no ticket is required.
- Workshop transfers: admin only, via Registrations → Edit attendee, before check-in and the destination session start, subject to availability. The desk records the change.
- For rehearsal only, use an unused synthetic ID, e.g. `89264018`, and a code imported with a synthetic email. Check that clearing the ID restores ₹1,600. Do not enter real member details in the test database.

## PayGate v1 · server only

Tested against `Phloraxx/paygate` at `5a3e19d3` using its local Go test harness. The application defaults to legacy unless `PAYGATE_MODE=polling`. Before enabling polling, verify a polling-enabled `/health` and the correct lab/live flags, set `PAYGATE_URL`, server-only `PAYGATE_API_KEY`, the bank-approved `PAYGATE_BENEFICIARY`, `PAYGATE_STATUS_READ=1` and enable the job worker (`JOBS_ENABLED=1`). Non-production requires an isolated lab and `PAYGATE_SANDBOX=1`; keep live keys out of development. Use HTTPS outside loopback. The polling collector does not use a webhook. Do not switch the protocol on a ledger with pending legacy orders. Follow the gateway's cutover guide separately; no cutover here.

PayGate receives a registration reference and base INR amount, not the member ID or referral. Never substitute the base amount at checkout. The exact amount includes an adjustment that varies by order. Stop accepting new transfers after the five-minute QR window. The collector can match until minute ten; a timeout or unavailable read isn't proof of failure. If debited, wait for server confirmation; do not pay twice. Escalate ambiguous cases for manual review. Check refund, settlement, load and live timing on authorised infrastructure before launch.

## Day-to-day

- Turning **Registration** off stops new bookings; use reservation or checkout pause for incidents. Turning off new sales does not cancel old tickets, reverse money or necessarily halt an existing checkout. Read the status, refresh counts and document the reason for a pause.
- A paid or pending booking occupies a workshop seat. Unexpired waitlist offers reserve overall capacity, not a specific track. Waitlisting is not an admission. Choices remain editable until submission. Once registered there is no self-service switch, even when a different track has availability.
- **My INFINIA** is the private participant page for ticket, status, requirements, calendar, directions, workshop and attendance. If money was sent, check payment status rather than paying twice. The printable campus signs are **directions, not admission codes**. A local planner or game stamp never counts as official attendance.
- The desk shows aggregate bookings, holds, receipts/refunds, review, queue, attendance and workshop occupancy. No external analytics tracker was added. Watch the mail backlog and keep the on-site pass accessible independent of inbox delivery.

## Still to verify outside this worktree

- Walk the PDF locations, resolve duplicate room numbers and confirm accessible paths, gate/help/medical locations, reporting times and event-day contacts. No unverified turn-by-turn directions are shown. Verify the final website links on a physical phone before printing any sign. Current QR proofs target `ieeesahrdaya.com/infinia/campus#block-…` and will require a later release.
- Approve the copy and logos, names, performer, programme, workshop artwork and partners with the relevant owners. Export final print work from full-resolution design originals. This pack contains digital previews, not publisher-ready venue instructions.
- Test authenticated journeys on physical phones, QR readers, keyboard, screen readers and weak connectivity. Verify cancellation, receipt, server-side payment confirmation, inbox throughput and certificate criteria. Rehearse with volunteers and two scanners.
- Later only: staging, production backup/restore and migration rehearsal, deployment checks, rollback and go/no-go. None of those is required to inspect this local preview.

## Developer quick check

From `site/` use a compatible Node + Bun, `bun install --frozen-lockfile`, `bun run typecheck`, `bun run lint`, `bun run test`, `bun run build` and `node_modules/.bin/tsx tests/integration-festival.mjs`. The last command uses disposable data and synthetic payment/mail. For the focused browser spec: `node tests/e2e/prepare.mjs && HOST=127.0.0.1 node_modules/.bin/playwright test infinia-launch.e2e.ts`. Do not use a production env file or run fixture setup against real data. The workspace-level `bash start-preview` serves the compiled app locally at port 3763; restart after a rebuild.

### Checkout and admission codes

The local rehearsal uses the newer polling protocol against the isolated Go lab. The lab QR encodes an invalid test payee. Use **Simulate payment** in the rehearsal window, never a banking app. A payment QR comes from the validated exact-amount UPI request and disappears at the display cutoff. An **entry QR** is different: Open my ticket goes to the existing ticket, subject to the normal check-in controls.

When the configured payee labels are the receiving UPI IDs themselves, `PAYGATE_BENEFICIARY=route-upi-id` uses the validated order’s assigned UPI ID for both address and label. Never reuse a rehearsal label. A shared physical PayGate collector requires an explicit production merchant scope, never the staging key. With `INFINIA_MERCHANT=production`, provision the dedicated merchant secret through deployment configuration only. The server pins the HTTPS origin, checks the authenticated `infinia-3-production` scope and requires at least one ready receiving route before enabling or resuming. A public pilot response alone never qualifies. New orders are limited to the linked event’s two pass prices. The pilot and production share phone and quota capacity; verify remaining budgets before announcing availability. Preserve existing order lookups and avoid concurrent test traffic during the launch.

### Manual confirmation after a retry

Verify the current order’s exact credit in the bank statement and enter its real UTR once. If the latest QR expired but the registration is still pending, record only an already verified transfer. Never request a new payment to an expired QR. An older failed PayGate order with no funds or review flags does not block confirmation. A second live order, disputed credit or payment against an older QR still needs finance review.
