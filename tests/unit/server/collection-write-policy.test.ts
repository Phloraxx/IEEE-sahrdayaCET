import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
	COLLECTION_POLICIES,
	auditPreimage,
	projectRelated,
	projectRow,
	resolveProjection,
	type CollectionPolicy,
	type ExpandSpec,
} from "@/server/records/policy";
import { ADMIN_CATALOG_SPECS, prepareCatalogPayload } from "@/server/admin/catalog";
import { action as recordCollectionAction } from "@/routes/api.records.$name";
import { action as recordItemAction } from "@/routes/api.records.$name.$id";
import { collectionAuditInput } from "@/server/records/audit";
import { parseRegistrationBody } from "@/routes/api.events.$id.register";

/**
 * The access policy of `/api/records/:name`.
 *
 * Every assertion is a documented allow/deny decision, written from the
 * outside: what an anonymous visitor, a member, a scoped organiser and a
 * full-visibility admin each get. The routes are thin wrappers over
 * `resolveProjection`, `validateWriteBody`, `createEntries`, `updateEntries`
 * and `projectRelated`, so a policy regression fails here without a database, a
 * server or a network. The registration body parser is the one route import,
 * because the shape check *is* the boundary; it is pure.
 */

/** The columns `pragma_table_info` would report, read from the schema file. */
function schemaColumns(table: string): Set<string> {
	const schema = readFileSync(resolve(process.cwd(), "sqlite/schema.sql"), "utf8");
	const start = schema.indexOf(`CREATE TABLE IF NOT EXISTS ${table} (`);
	if (start < 0) throw new Error(`no table ${table}`);
	const end = schema.indexOf("\n);", start);
	const columns = new Set<string>();
	for (const line of schema.slice(start, end).split("\n").slice(1)) {
		const column = /^\t([a-z_][a-z0-9_]*)\s/.exec(line);
		if (column) {
			columns.add(column[1] as string);
			continue;
		}
		// Table-level `PRIMARY KEY (a, b)` / `UNIQUE (a, b)` clauses.
		const clause = /^\t(?:PRIMARY\s+KEY|UNIQUE)\s*\(([^)]*)\)/.exec(line);
		for (const name of clause?.[1]?.split(",") ?? []) {
			const trimmed = name.trim();
			if (trimmed) columns.add(trimmed);
		}
	}
	return columns;
}

const entries = (list: Array<[string, unknown]> | undefined): Record<string, unknown> =>
	Object.fromEntries(list ?? []);

/** The columns `pragma_table_info` would report `notnull` for, with no default. */
function schemaRequiredColumns(table: string): string[] {
	const schema = readFileSync(resolve(process.cwd(), "sqlite/schema.sql"), "utf8");
	const start = schema.indexOf(`CREATE TABLE IF NOT EXISTS ${table} (`);
	const end = schema.indexOf("\n);", start);
	const required: string[] = [];
	for (const line of schema.slice(start, end).split("\n").slice(1)) {
		const column = /^\t([a-z_][a-z0-9_]*)\s+(.*)$/.exec(line);
		if (!column) continue;
		const rest = column[2] as string;
		const [, type] = /^\S+/.exec(rest) ?? [];
		if (type?.includes("PRIMARY")) continue;
		if (!/\bNOT NULL\b/.test(rest)) continue;
		if (/\bDEFAULT\b/.test(rest)) continue;
		required.push(column[1] as string);
	}
	return required;
}

describe("read projection is deny-by-default", () => {
	it("gives every collection an explicit allow-list", () => {
		const withoutAllowList = Object.entries(COLLECTION_POLICIES)
			.filter(([, policy]) => !policy.publicFields?.length)
			.map(([name]) => name);
		expect(withoutAllowList, "collections with no projection decision").toEqual([]);
	});

	it("answers with no columns when a policy declares no public allow-list", () => {
		const bare: CollectionPolicy = { table: "x", read: "public" };
		expect(resolveProjection(bare, false).columns).toEqual(new Set());
	});

	it("serves the public event shape and nothing else to an anonymous reader", () => {
		const projection = resolveProjection(COLLECTION_POLICIES.events as CollectionPolicy, false);
		const row = {
			id: "evt-1",
			title: "Workshop",
			status: "published",
			registered_count: 12,
			approval_status: "approved",
			approval_note: "Approved with an unusual venue",
			finance_approval_status: "approved",
			finance_approval_note: "Reimbursed",
			attendance_qualification_snapshot: '{"locked":true}',
			submitted_by: "user-9",
			coupons: '["EARLY"]',
			is_deleted: 0,
		};

		// The wire names are camelCase; the projection is still the allow-list.
		expect(projectRow(row, projection)).toEqual({
			id: "evt-1",
			title: "Workshop",
			status: "published",
			registeredCount: 12,
		});
	});

	it("serves the whole row only with the full-visibility capability", () => {
		const projection = resolveProjection(COLLECTION_POLICIES.events as CollectionPolicy, true);
		expect(projection.columns).toBeNull();
		expect(projectRow({ id: "evt-1", approval_note: "x" }, projection)).toEqual({ id: "evt-1", approvalNote: "x" });
	});

	it("keeps the approval-trail columns out of every collection's allow-list", () => {
		// The list is positive, so this is the same statement as the projection
		// test above, made over the table rather than one row.
		const hidden = ["approval_status", "approval_note", "finance_approval_status", "finance_approved_by", "before", "after"];
		const leaking = Object.entries(COLLECTION_POLICIES).flatMap(([name, policy]) =>
			(policy.publicFields ?? []).filter((field) => hidden.includes(field)).map((field) => `${name}.${field}`),
		);
		expect(leaking).toEqual([]);
	});

	it("keeps execom contact details and the account link out of a member read", () => {
		const projection = resolveProjection(COLLECTION_POLICIES.execom as CollectionPolicy, false);
		const row = { id: "m1", name: "A Member", position: "Chair", email: "person@example.com", phone: "+91", user_id: "user-7" };
		expect(projectRow(row, projection)).toEqual({ id: "m1", name: "A Member", position: "Chair" });
	});

	it("lets a member read their own address but not their role or OAuth link", () => {
		const projection = resolveProjection(COLLECTION_POLICIES.users as CollectionPolicy, false);
		const row = { id: "member-1", email: "member@example.com", name: "Member", role: "admin", google_sub: "123", email_verified: 1 };
		expect(projectRow(row, projection)).toEqual({ id: "member-1", email: "member@example.com", name: "Member" });
	});
});

describe("relation expansion needs its own scoped visibility and summary", () => {
	const societySpec: ExpandSpec = {
		column: "society_id",
		table: "societies",
		policy: COLLECTION_POLICIES.societies,
		visibility: { sql: "is_hidden = 0", capability: "societies.edit" },
		fields: ["id", "name"],
	};

	it("returns only the display fields the UI renders", () => {
		const related = projectRelated(
			{ id: "soc-1", name: "Computer Society", bio: "…", default_whatsapp_link: "https://chat", is_hidden: 1 },
			societySpec,
			false,
		);
		expect(related).toEqual({ id: "soc-1", name: "Computer Society" });
	});

	it("omits a relation with no visibility predicate instead of serving it raw", () => {
		const unguarded: ExpandSpec = { column: "society_id", table: "societies", fields: ["id", "name"] };
		expect(projectRelated({ id: "soc-1", name: "Computer Society" }, unguarded, true)).toBeNull();
	});

	it("omits a relation with no positive field list", () => {
		const noFields: CollectionPolicy = {
			table: "registrations",
			read: "capability",
		};
		const spec: ExpandSpec = {
			column: "registration_id",
			table: "registrations",
			policy: noFields,
			visibility: { sql: "1 = 1", capability: "reports.view" },
		};
		expect(projectRelated({ id: "reg-1", user_email: "person@example.com", payment_data: "{}" }, spec, false)).toBeNull();
	});

	it("does not widen the summary for a staff reader, only the redacted columns", () => {
		const spec: ExpandSpec = { ...societySpec, fields: ["id", "name", "bio"], redact: ["bio"] };
		expect(projectRelated({ id: "s", name: "S", bio: "b" }, spec, false)).toEqual({ id: "s", name: "S" });
		expect(projectRelated({ id: "s", name: "S", bio: "b" }, spec, true)).toEqual({ id: "s", name: "S", bio: "b" });
	});

	it("returns nothing when every field of the summary is redacted", () => {
		const spec: ExpandSpec = { ...societySpec, fields: ["id"], redact: ["id"] };
		expect(projectRelated({ id: "s" }, spec, false)).toBeNull();
	});
});

describe("the policy table agrees with the schema", () => {
	it("names only columns the table really has", () => {
		for (const [name, policy] of Object.entries(COLLECTION_POLICIES)) {
			const columns = schemaColumns(policy.table);
			const unknown = (policy.publicFields ?? []).filter((column) => !columns.has(column));
			expect(unknown, `${name}: publicFields the schema does not have`).toEqual([]);
		}
		for (const spec of Object.values(ADMIN_CATALOG_SPECS)) {
			const columns = schemaColumns(spec.table);
			const misSized = Object.keys(spec.maxTextBytes).filter((column) => !columns.has(column));
			expect(misSized, `${spec.entity}: maxTextBytes for a missing column`).toEqual([]);
			const defaults = Object.keys(spec.createDefaults).filter((column) => !columns.has(column));
			expect(defaults, `${spec.entity}: createDefaults for a missing column`).toEqual([]);
			for (const column of spec.jsonArrayFields ?? []) {
				expect(columns.has(column), `${spec.entity}: json column ${column}`).toBe(true);
			}
		}
	});

	it("keeps every self policy scoped to its owner column", () => {
		const broken = Object.entries(COLLECTION_POLICIES)
			.filter(([, policy]) => policy.read === "self" && !policy.ownerColumn)
			.map(([name]) => name);
		expect(broken).toEqual([]);
	});

	it("keeps typed catalog fields aligned with the schema", () => {
		for (const spec of Object.values(ADMIN_CATALOG_SPECS)) {
			const cols = schemaColumns(spec.table);
			for (const col of [...spec.createFields, ...spec.updateFields]) {
				expect(cols.has(col), `${spec.entity}.${col}`).toBe(true);
			}
		}
	});
});

describe("typed admin catalog policy is a positive field list", () => {
	it("takes an event's approval, finance and counter columns out of reach on every operation", () => {
		const spec = ADMIN_CATALOG_SPECS.events;
		const columns = schemaColumns(spec.table);
		const body = {
			title: "New title",
			venue: "Hall",
			registered_count: 99,
			approval_status: "approved",
			finance_approval_status: "approved",
			submitted_by: "user-9",
			is_deleted: 1,
			status: "published",
		};
		const updated = entries(prepareCatalogPayload(spec, "update", body, columns, true));
		const created = entries(prepareCatalogPayload(spec, "create", body, columns, true));
		for (const dropped of ["registered_count", "approval_status", "finance_approval_status", "submitted_by", "is_deleted"]) {
			expect(updated, `update ${dropped}`).not.toHaveProperty(dropped);
			expect(created, `create ${dropped}`).not.toHaveProperty(dropped);
		}
		expect(updated).toEqual({ title: "New title", venue: "Hall" });
	});

	it("never makes a schema column client-writable by existing alone", () => {
		const spec = ADMIN_CATALOG_SPECS.events;
		const columns = new Set([...schemaColumns(spec.table), "future_review_note", "future_billing_state"]);
		expect(entries(prepareCatalogPayload(spec, "update", { future_review_note: "x", future_billing_state: "x" }, columns, true))).toEqual({});
		expect(entries(prepareCatalogPayload(spec, "create", { future_review_note: "x" }, columns, true))).toEqual({ status: "draft" });
	});

	it("creates an event as a draft, keeping the host society the client named", () => {
		const spec = ADMIN_CATALOG_SPECS.events;
		const columns = schemaColumns(spec.table);
		const body = { title: "Workshop", slug: "workshop", date: "2026-12-01", society_id: "soc-1", status: "published" };
		expect(entries(prepareCatalogPayload(spec, "create", body, columns, true))).toMatchObject({
			status: "draft",
			title: "Workshop",
			society_id: "soc-1",
		});
	});

	it("does not let an event edit move the event to another society", () => {
		const spec = ADMIN_CATALOG_SPECS.events;
		const columns = schemaColumns(spec.table);
		expect(entries(prepareCatalogPayload(spec, "update", { society_id: "soc-2", title: "T" }, columns, true))).toEqual({ title: "T" });
	});

	it("creates a society hidden and lets only a full-visibility actor hide it", () => {
		const spec = ADMIN_CATALOG_SPECS.societies;
		const columns = schemaColumns(spec.table);
		expect(entries(prepareCatalogPayload(spec, "create", { name: "New", slug: "new" }, columns, true))).toEqual({
			name: "New",
			slug: "new",
			is_hidden: 1,
		});
		expect(entries(prepareCatalogPayload(spec, "update", { bio: "b", is_hidden: 1 }, columns, false))).toEqual({ bio: "b" });
		expect(entries(prepareCatalogPayload(spec, "update", { bio: "b", is_hidden: 1 }, columns, true))).toEqual({ bio: "b", is_hidden: 1 });
	});

	it("keeps execom account and assignment links out of the member form", () => {
		const spec = ADMIN_CATALOG_SPECS.execom;
		const columns = schemaColumns(spec.table);
		const body = { name: "A", position: "Chair", user_id: "u2", role_code: "organizer", assignment_id: "a1", email: "e@x" };
		expect(entries(prepareCatalogPayload(spec, "update", body, columns, false))).toEqual({ name: "A", position: "Chair", email: "e@x" });
		expect(entries(prepareCatalogPayload(spec, "create", body, columns, true))).not.toHaveProperty("user_id");
	});

	it("refuses a structured field with the wrong shape", () => {
		const spec = ADMIN_CATALOG_SPECS.events;
		const columns = schemaColumns(spec.table);
		expect(() => prepareCatalogPayload(spec, "update", { form_template: { not: "an array" } }, columns, true)).toThrow(/array/);
		expect(() => prepareCatalogPayload(spec, "update", { form_template: "[not json" }, columns, true)).toThrow(/JSON/);
		expect(entries(prepareCatalogPayload(spec, "update", { form_template: '[{"label":"Name"}]' }, columns, true))).toEqual({
			form_template: '[{"label":"Name"}]',
		});
	});

	it("accepts the arrays the admin form sends and stores them as JSON text", () => {
		const spec = ADMIN_CATALOG_SPECS.events;
		const columns = schemaColumns(spec.table);
		const body: Record<string, unknown> = {
			title: "Fixture",
			eligible_semesters: ["S5", "S6"],
			eligible_programmes: ["CSE"],
			requirements: [{ label: "Laptop", required: true }],
			form_template: [{ label: "Name" }],
		};
		const kept = entries(prepareCatalogPayload(spec, "create", body, columns, true));
		expect(kept.eligible_semesters).toBe('["S5","S6"]');
		expect(kept.eligible_programmes).toBe('["CSE"]');
		expect(JSON.parse(kept.requirements as string)).toEqual([{ label: "Laptop", required: true }]);
		expect(kept.title).toBe("Fixture");
	});

	it("leaves a JSON string and a plain value alone", () => {
		const spec = ADMIN_CATALOG_SPECS.events;
		const columns = schemaColumns(spec.table);
		const body: Record<string, unknown> = { eligible_semesters: '["S5"]', tags: "workshop, security", title: "x" };
		expect(entries(prepareCatalogPayload(spec, "update", body, columns, true))).toEqual(body);
	});

	it("reports a required column the body left out, so a create cannot 500", () => {
		const spec = ADMIN_CATALOG_SPECS.events;
		const columns = schemaColumns(spec.table);
		const required = schemaRequiredColumns(spec.table);
		expect(required).toEqual(expect.arrayContaining(["title", "slug", "date"]));
		const entriesFor = entries(prepareCatalogPayload(spec, "create", {}, columns, true));
		expect(entriesFor).toEqual({ status: "draft" });
		const supplied = new Set(Object.keys(entriesFor));
		const missing = required.filter((column) => !supplied.has(column));
		expect(missing).toEqual(expect.arrayContaining(["title", "slug", "date"]));
	});

	it("bounds a sized text column and a JSON value with the shared cap", () => {
		const spec = ADMIN_CATALOG_SPECS.events;
		const columns = schemaColumns(spec.table);
		expect(() => prepareCatalogPayload(spec, "update", { title: "x".repeat(201) }, columns, true)).toThrow(/longer/);
		expect(() => prepareCatalogPayload(spec, "update", { description: "x".repeat(20_001) }, columns, true)).toThrow(/longer/);
		expect(entries(prepareCatalogPayload(spec, "update", { venue: "Hall" }, columns, true))).toEqual({ venue: "Hall" });
	});
});

describe("generic /api/records surface is strictly read-only", () => {
	it("returns 405 on collection and item write actions", () => {
		expect(recordCollectionAction().status).toBe(405);
		expect(recordItemAction().status).toBe(405);
	});

	it("rejects arbitrary file-reference writes on typed admin payloads", () => {
		const spec = ADMIN_CATALOG_SPECS.events;
		const columns = schemaColumns(spec.table);
		expect(() => prepareCatalogPayload(spec, "update", { banner: "../../../portal.db" }, columns, true)).toThrow(/upload endpoint/);
		expect(entries(prepareCatalogPayload(spec, "update", { banner: "" }, columns, true))).toEqual({ banner: "" });
		expect(entries(prepareCatalogPayload(spec, "update", { banner: null }, columns, true))).toEqual({ banner: null });
	});

	it("does not expose an audit snapshot in the feed", () => {
		const projection = resolveProjection(COLLECTION_POLICIES.admin_audit_log as CollectionPolicy, false);
		const row = { id: "a1", action: "event.update", note: "Updated title", before: '{"email":"x@y"}', after: '{"email":"x@y"}' };
		expect(projectRow(row, projection)).toEqual({ id: "a1", action: "event.update", note: "Updated title" });
	});

	it("does not send a recipient address with the failed-notification counter", () => {
		const projection = resolveProjection(COLLECTION_POLICIES.notification_outbox as CollectionPolicy, false);
		const row = { id: "o1", status: "failed", attempts: 9, recipient: "person@example.com", last_error: "boom", dedupe_key: "k" };
		expect(projectRow(row, projection)).toEqual({ id: "o1", status: "failed", attempts: 9 });
	});
});

describe("audit pre-image records only what the actor could read", () => {
	it("redacts a hidden column the actor tried to change", () => {
		const policy = COLLECTION_POLICIES.events as CollectionPolicy;
		const before = auditPreimage({ id: "evt-1", title: "Old", approval_note: "private" }, policy, false, ["title", "approval_note"]);
		expect(before).toEqual({ id: "evt-1", title: "Old", approval_note: "[redacted]" });
	});

	it("keeps the whole row for a full-visibility actor", () => {
		const policy = COLLECTION_POLICIES.events as CollectionPolicy;
		expect(auditPreimage({ id: "evt-1", title: "Old", approval_note: "private" }, policy, true, ["title"])).toEqual({
			id: "evt-1",
			title: "Old",
			approval_note: "private",
		});
	});
});

describe("audit redaction of the recorded pre-image", () => {
	it("keeps a hidden column the actor could not read marked as redacted", () => {
		// The route hands the mapper a pre-image in which a stripped column is
		// `[redacted]`; the marker survives into the log unchanged.
		const input = collectionAuditInput({
			actorId: "organizer-1",
			collection: "events",
			kind: "update",
			row: { id: "evt-1", title: "New", approval_note: "[redacted]" },
			before: { id: "evt-1", title: "Old", approval_note: "[redacted]" },
			changed: ["title", "approval_note"],
		});
		expect(input.before).toEqual({ title: "Old", approval_note: "[redacted]" });
		expect(input.after).toEqual({ title: "New", approval_note: "[redacted]" });
	});
});

describe("registration command body shape", () => {
	it("accepts the answers the form sends", () => {
		const parsed = parseRegistrationBody({
			formResponses: { name: "A Participant", semester: "S5", isIeeeMember: true, answers: [true, false] },
			couponCode: "early",
		});
		expect(parsed.ok).toBe(true);
		if (parsed.ok) {
			expect(parsed.formResponses).toEqual({ name: "A Participant", semester: "S5", isIeeeMember: true, answers: [true, false] });
			expect(parsed.couponCode).toBe("early");
		}
	});

	it("refuses an object or a nested array where an answer belongs", () => {
		expect(parseRegistrationBody({ formResponses: { name: { nested: true } } })).toMatchObject({ ok: false, code: "INVALID_BODY" });
		expect(parseRegistrationBody({ formResponses: { role: [["admin"]] } })).toMatchObject({ ok: false, code: "INVALID_BODY" });
	});

	it("refuses an oversized answer and too many answers", () => {
		expect(parseRegistrationBody({ formResponses: { note: "x".repeat(5 * 1024) } })).toMatchObject({ ok: false, code: "BODY_TOO_LARGE" });
		const many = Object.fromEntries(Array.from({ length: 101 }, (_, index) => [`q${index}`, "y"]));
		expect(parseRegistrationBody({ formResponses: many })).toMatchObject({ ok: false, code: "BODY_TOO_LARGE" });
	});

	it("refuses a coupon code that is not a string", () => {
		expect(parseRegistrationBody({ couponCode: { $ne: null } })).toMatchObject({ ok: false, code: "INVALID_BODY" });
	});

	it("treats a missing answer set as an empty one", () => {
		expect(parseRegistrationBody({})).toEqual({ ok: true, formResponses: {}, couponCode: undefined });
	});
});
