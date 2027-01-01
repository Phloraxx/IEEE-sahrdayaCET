# INFINIA 3.0 · local implementation plan

Base: origin/dev 02942718. Local worktree, no remote writes, live credentials, live mail, production migration or staging changes. Replace draft copy through source / existing event editor, not a new CMS.

## Fixed facts & boundaries

- Sat 16 and Sun 17 January 2027 · Sahrdaya College of Engineering and Technology, Kodakara. Registration and workshop selection open together during the approved registration window (IST). Use the configured event start-of-sales time, not an assumed launch hour. No automatic opening from date alone.
- 6 simultaneous workshops × 50 seats, one required per participant, total 300 including pending holds and outstanding offers. No unnamed or deferred workshop booking. Keep unannounced names, fees, room assignments, artists and instructors out of the teaser. Default to closed. No sample content in the build.
- Preserve authentication, finance, eligibility, refund, waitlist, audit and attendance safeguards. The referral directory uses schema v9. No offline admission or financial decisions.

## Sequence

1. **Booking contract first.** Reuse the edition/registration transactions, constrain the edition on the server, guard other admission paths, publish pass terms/eligibility from manually edited reviewed source using a deliberate action. Small desk: link a closed event once; check six real sessions; prepare the edition; register on/off; keep pause/resume and metrics. Test on fresh isolated v8 data with 300 seats, contention, cancellation, payment and waitlist.
2. **Announcement.** Hero with the festival dates and Explore the fest. Keep the opening date private. Calendar at the bottom. Show the ₹1,600 fee only in active registration and private management surfaces. Keep the pixel world, Pip, games, archive, manual replay and reduced motion. Make fresh visits immediately useful. Shared public information + no-store account action. Current CTA across home, events and festival; previous editions secondary. Dated link preview and event metadata. No sensitive details in cache, public art or analytics.
3. **Experience.** Campus field guide from PDF: strip baked markers, create a dusk pixel map, numbered keyboard/touch destinations, searchable floor/room directory, text fallback, light alternative, location sharing, personal workshop link. Interactive features enhance real HTML. No claimed indoor path, event gate, accessibility or support location without verification. Workshop preview stays “Coming soon” until actual release; show six real options then, plus full/remaining/paused handling. Stable saved picks and migration. Avoid promises of unconfirmed stage content.
4. **Participant companion.** Separate saved plans, drafts and official pass. Improve access to QR, support, receipt, deadline, venue, prerequisites, final workshop choice, travel and actual attendance. Pip suggestions, local stamps and a shareable recap without personal data. Use existing certificate workflow. No fake attendance or guessed benefits.
5. **Site polish.** Align search, upcoming events, societies and focus, archive and no-script fallback, low-motion and responsive behaviour. Provide local campaign assets and implementation notes for manual approvals. Aggregate measurement only where available; do not add third-party trackers.
6. **Prove locally.** Source checks, build, fresh database tests and mobile/desktop browser tests for links, layout, controls and JS-off states. Keep synthetic fixture runs separate from the preview. Record remaining real-device, payment, volunteer, inbox, migration and operations checks as release tasks.

## Later · explicitly out of this local change

Finance approval of ₹1,600, pass terms, exact opening time, booking cutoff, approved workshops and instructors, physical route walk, accessibility directions, performer and partner approvals, press and poster publication, physical QR testing, provider rehearsal, production load, production data/backup restore and deployment require organiser action. Use the release checklist before promotion. No real marketing, mail or payment from a local demo.
