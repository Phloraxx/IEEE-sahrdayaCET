# IEEE Sahrdaya Event Lifecycle Programme

This directory is the implementation plan for turning the existing event, registration, payment, check-in and certificate features into one coherent event operating system.

## Product boundary

The canonical event lifecycle is:

`Draft → Published → Completed → Archived`

`Cancelled` is a separate terminal outcome. Registration, payment, attendee
self-service, attendance, closeout and certificates remain operational state
around that lifecycle; they are not additional publication approvals.

The system is for IEEE Sahrdaya Student Branch operations. It is **not** intended to become a generic commercial ticketing platform.

IEEE vTools/L31 reporting is explicitly out of scope. Completed events may later expose internal summaries, exports and archival records, but this programme does not add vTools submission or reporting workflows.

## Documents

- [Lifecycle architecture](./01-lifecycle-architecture.md) — state and invariants.
- [Attendee experience](./02-attendee-experience.md) — public journey and My Events.
- [Organizer operations](./03-organizer-operations.md) — setup, event workspace, and closeout.
- [Attendance V2](./04-attendance-v2.md) — sessions and checkpoints.
- [Waitlists, cancellations, and refunds](./05-waitlist-cancellations-refunds.md) — capacity and attendee self-service.
- [UI and UX](./06-ui-ux-system.md) — interaction, mobile, and accessibility.
- [Testing, migrations, and release](./07-testing-migrations-release.md) — original rollout gates.
- [Research decisions](./08-research-decisions.md) — patterns considered and adopted.
- [Roadmap](./09-roadmap.md) — delivery order and dependencies.
- [Audience and pricing](./14-event-audience-pricing-requirements.md) — eligibility, pricing, and attendee links.
- [Event closeout](./15-phase-5-closeout-implementation-plan.md) — attendance qualification, certificate progress, and archive gating.

The one-off phase 0–4 acceptance notes remain in Git history. Use the
[release checklist](../../release-checklist.md) for current validation steps.
