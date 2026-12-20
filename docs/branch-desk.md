# Branch Desk operations

The website and Branch Desk use the same application server, SQLite file, uploads and job runner. The workspace starts at `/admin`. No second service, browser SQL console or duplicate member database is required.

## Access handover

- **User**: public/student account. No workspace by default.
- **Execom**: branch-wide published event schedule and check-in. The scanner shows names, attendance and ticket suffixes, not contact lists. A volunteer can check in a valid ticket, but cannot correct attendance or administer the branch.
- **Admin**: all branch tools, including user roles, record inspection, attendance corrections, mail and certificates.
- **One-event volunteer**: keep the account as User. In the event's Team panel assign check-in with start/end dates. This is a scoped appointment, not a fourth account type. Remove it after the event.

Review People → Members, filter for legacy Chair and Content, and review old appointments in Access and event Team. Record which grants should be retained. New account assignments are limited to the three roles above. Historical access is not silently converted: legacy grants may still give broader permissions until revoked. Changing an account to another non-admin role retires active grants, so reassign any single-event work afterwards. Changing roles invalidates existing sessions. An unchanged User with old assignments needs explicit revocation. Preserve at least one working admin; verify the next committee can sign in before removing the previous one. Editing the public committee title does not confer access.

## Event day

1. Create a free draft, configure capacity, questions and registration, review the public page, then publish. Review existing paid events and any outstanding payments, refunds or coupons separately. No new fee-bearing events; historical checkout and reconciliation support remain for existing commitments. Do not remove payment configuration while those still depend on it.
2. Open Check-in and confirm the event, venue and session. A camera needs localhost or HTTPS and browser permission. Use a saved QR image or the full ticket code as fallback. Image decoding fills the form; select Record to admit. A name match is not admission. Only a confirmed success counts. After a network failure refresh the roster before trying again; there is no offline queue. Admin corrections require a reason.
3. Review attendance and eligibility under the event. In Certificates review the template and names, preview the intended audience, confirm issuance, then open delivery. Issuance creates a verifiable record; it does not send mail. Avoid issuing a second time when only delivery failed.
4. Mail → New announcement supports confirmed, checked-in, expected, or all verified signed-in accounts. Check the event, sample addresses, exclusions and delivery mode before confirming. Disabled mode creates simulated rows only, never a deferred live send. In other modes the outbox applies the configured policy and delivery limits. Messages are private per recipient. Delivery rechecks eligibility. A server acceptance is not proof of inbox delivery. Open the announcement report from history to review statuses.
5. Database is an admin-only view of approved fields. Search by ID, name, status or displayed detail. Display-name edits are logged; follow the record links for access, registrations, events and credentials. No arbitrary SQL or destructive restore via the browser.

## Cutover and recovery

1. Before deployment, freeze writes and take a verified snapshot of the current database and uploads. Review the off-site copy and restore into an empty isolated directory. Check SQLite integrity and foreign keys, row counts, and uploaded assets. See [SQLite migrations](sqlite-migrations.md). A timestamp in the workspace alone is not a recovery test.
2. Rehearse upgrading that copy with external integrations and jobs disabled. Compare users, appointments, registration, ticket, payment, certificate and outbox records. Check a free registration, scoped scanner, duplicate ticket, certificate verification and simulated mail before any live delivery. Review the sender, daily cap and allowed recipients separately.
3. Use the regular deployment workflow. Schema v7 upgrades automatically on startup for supported shapes. If migration refuses an unexpected schema, stop and investigate; do not change version markers or recreate the database. Check health before allowing writes.
4. To roll back, stop writes, retain the failed state for investigation and restore the pre-upgrade database **and matching uploads** into a separate location with the matching older application. Verify before switching. Reconcile any later registrations, mail or payment activity before resuming writes or jobs. Never run both versions against the same volume.

### Inspector and menu patterns

- Use `RecordSheet` for record inspection and edits. Keep the sheet mounted outside the row loop, keep the opener on the page, and do not key a table or reset selection on the detail URL parameter. The right-side sheet uses a full-width phone layout. Escape closes the uppermost layer first.
- Prefer `Select` for values, `DropdownMenu` for actions, `Disclosure` for optional details, and `ConfirmButton` for confirmation. Pass explicit labels to icon-only controls. The admin shell opts into popper positioning; public forms keep their original placement.
- The shared components are adapted from the [shadcn/ui registry](https://ui.shadcn.com/docs/components/sheet), using [Radix Dialog](https://www.radix-ui.com/primitives/docs/components/dialog) and [Dropdown Menu](https://www.radix-ui.com/primitives/docs/components/dropdown-menu). Registry URLs and MIT notice live beside the components. `surfaces.css` contains the admin-only motion, spacing, and phone rules. Maintain reduced-motion and keyboard coverage in `tests/e2e/admin-phase3.e2e.ts`.
