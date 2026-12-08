import { describe, expect, it } from "vitest";

import {
	mayGrantAssignmentTo,
	mayGrantRole,
	mayManageAssignments,
	type Assignment,
	type AssignmentTarget,
} from "../../../src/server/authz/capabilities";

function assignment(overrides: Partial<Assignment> = {}): Assignment {
	return {
		id: "a1",
		userId: "u1",
		roleCode: "society_chair",
		scopeType: "society",
		societyId: "socA",
		eventId: null,
		active: true,
		startsAt: null,
		endsAt: null,
		source: null,
		...overrides,
	};
}

const societyChairA = assignment({ id: "chair-a", roleCode: "society_chair", societyId: "socA" });
const societyChairB = assignment({ id: "chair-b", roleCode: "society_chair", societyId: "socB" });
const eventLeadB = assignment({
	id: "lead-b",
	roleCode: "event_lead",
	scopeType: "event",
	societyId: null,
	eventId: "evB1",
});
const branchManager = assignment({
	id: "branch",
	roleCode: "branch_secretary",
	scopeType: "branch",
	societyId: null,
	eventId: null,
});

/** The event target as `resolveAssignmentTarget` derives it from `events.society_id`. */
const eventInB: AssignmentTarget = { scopeType: "event", eventId: "evB1", societyId: "socB" };
const eventWithoutSociety: AssignmentTarget = { scopeType: "event", eventId: "evB1", societyId: "" };
const societyB: AssignmentTarget = { scopeType: "society", societyId: "socB" };

describe("workspace assignment grant authorization", () => {
	it("denies an event organizer a finance grant on another society's event (unrelated society chair)", () => {
		// F1: event_lead@evB1 + society_chair@socA must not compose into authority
		// over evB1, which belongs to socB.
		const actor = { id: "u1", role: "user" };
		const held = [eventLeadB, societyChairA];

		expect(mayGrantRole(actor, held, "event_finance", eventInB)).toBe(false);
		expect(mayGrantRole(actor, held, "event_lead", eventInB)).toBe(false);
		// The actor may still staff the event they lead; only the higher-scope
		// roles are refused.
		expect(mayGrantRole(actor, held, "event_registration", eventInB)).toBe(true);
		// And the same assignments do not grant management of a foreign society.
		expect(mayManageAssignments(actor, held, societyB)).toBe(false);
	});

	it("allows a society chair to grant event finance on its own society's event", () => {
		const actor = { id: "u1", role: "user" };
		expect(mayGrantRole(actor, [societyChairB], "event_finance", eventInB)).toBe(true);
		expect(mayGrantRole(actor, [societyChairB], "event_lead", eventInB)).toBe(true);
	});

	it("allows a branch organizer to grant event finance on any event", () => {
		const actor = { id: "u1", role: "user" };
		expect(mayGrantRole(actor, [branchManager], "event_finance", eventInB)).toBe(true);
		expect(mayGrantRole(actor, [branchManager], "event_finance", eventWithoutSociety)).toBe(true);
	});

	it("denies organizer and finance at society scope without a branch manager", () => {
		// Pins today's policy: a society chair cannot appoint a peer officer.
		const actor = { id: "u1", role: "user" };
		expect(mayGrantRole(actor, [societyChairB], "society_treasurer", societyB)).toBe(false);
		expect(mayGrantRole(actor, [societyChairB], "society_chair", societyB)).toBe(false);
		// The staff-equivalent role at society scope is still grantable.
		expect(mayGrantRole(actor, [societyChairB], "society_content", societyB)).toBe(true);
		expect(mayGrantRole(actor, [branchManager], "society_chair", societyB)).toBe(true);
	});

	it("denies an escalating grant when the target event has no society, but keeps staff grantable", () => {
		const actor = { id: "u1", role: "user" };
		expect(mayGrantRole(actor, [eventLeadB], "event_finance", eventWithoutSociety)).toBe(false);
		expect(mayGrantRole(actor, [eventLeadB], "event_registration", eventWithoutSociety)).toBe(true);
	});

	it("an empty society id never matches a society assignment", () => {
		const actor = { id: "u1", role: "user" };
		const emptySocietyChair = assignment({
			id: "chair-empty",
			roleCode: "society_chair",
			societyId: "",
		});
		expect(mayGrantRole(actor, [eventLeadB, emptySocietyChair], "event_finance", eventWithoutSociety)).toBe(false);
	});

	it("a staff role still requires scope management", () => {
		const actor = { id: "u1", role: "user" };
		expect(mayGrantRole(actor, [], "event_registration", eventInB)).toBe(false);
	});

	it("branch-scope grants stay admin-only", () => {
		const actor = { id: "u1", role: "user" };
		expect(mayGrantRole(actor, [branchManager], "branch_chair", { scopeType: "branch" })).toBe(false);
		expect(mayGrantRole({ id: "u2", role: "admin" }, [], "branch_chair", { scopeType: "branch" })).toBe(
			true,
		);
	});
});

describe("workspace assignment self-grant policy", () => {
	it("denies self-grant to a non-admin and allows it for an admin", () => {
		const actor = { id: "u1", role: "user" };
		expect(mayGrantAssignmentTo(actor, "u1")).toBe(false);
		expect(mayGrantAssignmentTo(actor, "u2")).toBe(true);
		expect(mayGrantAssignmentTo(actor, "")).toBe(false);
		expect(mayGrantAssignmentTo(null, "u2")).toBe(false);
		expect(mayGrantAssignmentTo({ id: "u-admin", role: "admin" }, "u-admin")).toBe(true);
	});
});
