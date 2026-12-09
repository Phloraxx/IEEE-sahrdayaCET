import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { COLLECTION_POLICIES } from "@/server/admin/catalog-policy";

/**
 * Structural invariants for the catalog policy table.
 *
 * The generic records endpoint is retired; what remains is the write-side
 * policy the typed catalog needs. These assertions run over the whole table
 * so an entry added later cannot quietly re-open a surface.
 */

const entries = Object.entries(COLLECTION_POLICIES);

describe("catalog policy invariants", () => {
	it("covers exactly the three catalog collections, and nothing readable by the public", () => {
		expect(entries.map(([name]) => name).sort()).toEqual(["events", "execom", "societies"]);
		for (const gone of ["users", "registrations", "coupons", "admin_audit_log", "notification_outbox", "certificates", "payments"]) {
			expect(COLLECTION_POLICIES[gone], `${gone} must not be a catalog collection`).toBeUndefined();
		}
	});

	it("gives every collection an explicit public allow-list, so projection fails closed", () => {
		const withoutAllowList = entries.filter(([, policy]) => !policy.publicFields?.length).map(([name]) => name);
		expect(withoutAllowList, "collections with no projection decision").toEqual([]);
	});

	it("only names tables that exist in the schema", () => {
		const schema = readFileSync(resolve(process.cwd(), "sqlite/schema.sql"), "utf8");
		const missing = entries
			.map(([, policy]) => policy.table)
			.filter((table) => !new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`).test(schema));
		expect(missing, "policies pointing at a table the schema does not create").toEqual([]);
	});

	it("keeps approval, finance and contact columns out of every public allow-list", () => {
		const hidden = ["approval_status", "approval_note", "finance_approval_status", "finance_approval_note", "email", "phone", "user_id"];
		const leaking = entries.flatMap(([name, policy]) =>
			(policy.publicFields ?? []).filter((field) => hidden.includes(field)).map((field) => `${name}.${field}`),
		);
		expect(leaking).toEqual([]);
	});
});
