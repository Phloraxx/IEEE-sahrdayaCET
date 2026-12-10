/**
 * Event operations: the workspace feed, manual registration, registration
 * commands and cancellation decisions.
 *
 * Ported from `admin-operations.pb.js` and the cancellation-decision route in
 * `attendee-lifecycle.pb.js`.
 *
 * Two disciplines carry over unchanged:
 *
 *   - **Every mutation runs in one transaction and writes its audit row inside
 *     that transaction.** A command that changes state but loses its audit row
 *     is indistinguishable from one that never ran.
 *   - **Capability is checked against the event, not the actor.** A capability
 *     held at branch scope satisfies every event; one held through an assignment
 *     satisfies only that assignment's event. A foreign event id is a 404, so a
 *     probe cannot tell "exists but forbidden" from "does not exist".
 */

// The implementation is split by subdomain into the sibling modules;
// this barrel keeps the historical `@/server/admin/operations` import
// path (and its public API) unchanged for every existing caller.

export { getEventOperations } from "./operations-read";
export {
	createManualRegistration,
	type ManualRegistrationInput,
} from "./operations-manual";
export {
	runRegistrationCommand,
	type RegistrationCommandInput,
} from "./operations-commands";
export type { RegistrationAdminAction } from "./operations-types";
export { decideCancellationRequest } from "./operations-cancellation";
