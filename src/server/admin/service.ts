/**
 * Administrative reads and commands.
 *
 * Ported from `admin-registrations.pb.js`, `admin-payments.pb.js`,
 * `admin-data-health.pb.js` and the event-lifecycle routes in
 * `admin-operations.pb.js`.
 *
 * The authorization shape is the same one the hooks used:
 *
 *   - a **branch** capability (`registrations.view`, `finance.view`, …) sees
 *     every event;
 *   - otherwise the actor sees only the events where they hold the capability
 *     through an assignment.
 *
 * That second case is the one that matters for IDOR: an admin capability is
 * never inferred from a user-scoped query, and a scoped actor's list is filtered
 * by event id in SQL rather than after the fact.
 */

// The implementation is split by subdomain into the sibling modules;
// this barrel keeps the historical `@/server/admin/service` import path
// (and its public API) unchanged for every existing caller.

export { accessibleEventIds } from "./service-shared";
export {
	listRegistrations,
	getRegistration,
	type RegistrationFilters,
	type AdminRegistrationRow,
} from "./service-registrations";
export {
	listPayments,
	paymentsSummary,
	type PaymentLedgerFilters,
} from "./service-payments";
export { dataHealth, type DataHealthIssue } from "./service-health";
export {
	listAdminUsers,
	changeUserRole,
	type AdminUserFilters,
	type AdminUserRow,
} from "./service-users";
export { archiveEvent, cancelEvent, recomputeEvent } from "./service-events";
