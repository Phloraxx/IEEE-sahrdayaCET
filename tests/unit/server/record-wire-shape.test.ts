import { describe, expect, it } from "vitest";

import {
	COLLECTION_POLICIES,
	projectRow,
	resolveColumn,
	resolveProjection,
	wireKey,
} from "@/server/admin/catalog-policy";

/**
 * The catalog row contract.
 *
 * Returned rows read camelCase (`maxCapacity`, `formTemplate`) while SQLite
 * columns are snake_case. Returning raw column names made the contract
 * one-way: the admin event editor hydrated every multi-word field from
 * `undefined`, fell back to its defaults, and wrote those defaults back. These
 * tests pin both halves: the rename, and that only column names are renamed —
 * the contents of a JSON value are the client's own data.
 */

function policy(table: "events" | "societies" | "execom") {
	const found = COLLECTION_POLICIES[table];
	if (!found) throw new Error(`no collection policy for ${table}`);
	return found;
}

function staffProjection(table: "events" | "societies") {
	return resolveProjection(policy(table), true);
}

describe("catalog row wire shape", () => {
	it("maps column names to the camelCase the browser reads", () => {
		expect(wireKey("id")).toBe("id");
		expect(wireKey("max_capacity")).toBe("maxCapacity");
		expect(wireKey("registration_open")).toBe("registrationOpen");
		expect(wireKey("waitlist_offer_minutes")).toBe("waitlistOfferMinutes");
		expect(wireKey("ieee_member_discount_percent")).toBe("ieeeMemberDiscountPercent");
	});

	it("projects a full-visibility row in camelCase", () => {
		const row = projectRow(
			{
				id: "evt-1",
				title: "Sold out workshop",
				max_capacity: 71,
				registration_open: 0,
				registration_deadline: "2026-12-01T00:00:00.000Z",
				society_id: "soc-1",
				ieee_member_discount_percent: 20,
				waitlist_enabled: 1,
			},
			staffProjection("events"),
		);

		expect(row).toEqual({
			id: "evt-1",
			title: "Sold out workshop",
			maxCapacity: 71,
			registrationOpen: 0,
			registrationDeadline: "2026-12-01T00:00:00.000Z",
			societyId: "soc-1",
			ieeeMemberDiscountPercent: 20,
			waitlistEnabled: 1,
		});
		expect(row).not.toHaveProperty("max_capacity");
	});

	it("returns declared JSON columns as values, not stored text", () => {
		const questions = [
			{ id: "q1", label: "IEEE membership ID", type: "text", options: [], required: true },
		];
		const row = projectRow(
			{
				id: "evt-1",
				form_template: JSON.stringify(questions),
				eligible_semesters: JSON.stringify(["S5", "S6"]),
				requirements: JSON.stringify(["Laptop"]),
			},
			staffProjection("events"),
		);

		expect(row.formTemplate).toEqual(questions);
		expect(row.eligibleSemesters).toEqual(["S5", "S6"]);
		expect(row.requirements).toEqual(["Laptop"]);
	});

	it("keeps a value's own keys exactly as stored", () => {
		// A stored JSON payload is the client's own data: nothing inside it is a
		// column, so snake_case keys inside survive untouched.
		const answers = { full_name: "Ada", max_capacity: "not a column", nested: { is_hidden: 1 } };
		const row = projectRow(
			{ id: "evt-1", title: "Workshop", form_template: JSON.stringify([answers]) },
			staffProjection("events"),
		);

		expect(row.formTemplate).toEqual([answers]);
	});

	it("hides non-public columns before renaming them", () => {
		const row = projectRow(
			{ id: "evt-1", title: "Public", finance_approval_status: "pending", approval_note: "secret" },
			resolveProjection(policy("events"), false),
		);

		expect(row).toMatchObject({ id: "evt-1", title: "Public" });
		expect(row).not.toHaveProperty("financeApprovalStatus");
		expect(row).not.toHaveProperty("approvalNote");
		expect(row).not.toHaveProperty("finance_approval_status");
	});

	it("accepts the same names on the way in", () => {
		const columns = new Set(["id", "title", "max_capacity", "registration_open"]);

		expect(resolveColumn("maxCapacity", columns, {})).toBe("max_capacity");
		expect(resolveColumn("max_capacity", columns, {})).toBe("max_capacity");
		expect(resolveColumn("finance_approval_note", columns, {})).toBeNull();
	});
});
