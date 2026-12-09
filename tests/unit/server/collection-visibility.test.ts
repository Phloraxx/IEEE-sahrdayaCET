import { describe, expect, it } from "vitest";

import {
	COLLECTION_POLICIES,
	hasFullVisibility,
	projectRow,
	resolveProjection,
} from "../../../src/server/admin/catalog-policy";

describe("collection publication visibility", () => {
	it("declares publication state for the content collections", () => {
		expect(COLLECTION_POLICIES.events!.publicRead?.sql).toContain("published");
		expect(COLLECTION_POLICIES.societies!.publicRead?.sql).toContain("is_hidden");
		expect(COLLECTION_POLICIES.events!.publicRead?.capability).toBe("events.edit");
		expect(COLLECTION_POLICIES.blogs).toBeUndefined();
	});

	it("strips execom contact details without the manage capability", () => {
		expect(COLLECTION_POLICIES.execom!.publicFields).not.toContain("email");
		expect(COLLECTION_POLICIES.execom!.publicFields).not.toContain("phone");
		expect(COLLECTION_POLICIES.execom!.publicOmitBypass).toBe("execom.manage");
	});
});

describe("full visibility is the bypass capability, not the absence of a deny-list", () => {
	/**
	 * `events` is allow-listed (`publicFields`) and has no `publicOmit` deny-list,
	 * so `omitsPublicColumns` is false for every reader. A projection that read
	 * that as "staff" served anonymous callers the whole row: approval trail,
	 * finance sign-off, attendance snapshot. Anonymous is never full-visibility.
	 */
	it("denies full visibility to an anonymous reader of an allow-listed collection", async () => {
		await expect(hasFullVisibility(COLLECTION_POLICIES.events!, null)).resolves.toBe(false);
		const projection = resolveProjection(COLLECTION_POLICIES.events!, false);
		expect(projection.columns).not.toBeNull();
		const projected = projectRow(
			{ id: "e1", title: "Fixture", status: "published", approval_status: "approved", finance_approval_status: "approved", coupons: "[]" },
			projection,
		);
		expect(projected).toEqual({ id: "e1", title: "Fixture", status: "published" });
	});

	it("denies full visibility to a collection that declares no bypass capability", async () => {
		await expect(
			hasFullVisibility(
				{ table: "t", read: "public", publicFields: ["id"] },
				{ id: "u1", role: "user" },
			),
		).resolves.toBe(false);
	});
});
