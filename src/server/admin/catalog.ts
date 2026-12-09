/**
 * Explicit typed persistence for admin catalog entities: societies, execom, and events.
 *
 * Replaces generic POST/PATCH/DELETE writes on `/api/records/:name` with explicit
 * field allow-lists, schema validation, capability scoping, and transactional audits.
 */

import { resolve } from "node:path";
import { getEnv } from "@/lib/env.server";
import {
	isCheckViolation,
	isForeignKeyViolation,
	isUniqueViolation,
	query,
	withTransaction,
} from "@/lib/db.server";
import {
	hasCapability,
	hasEventCapability,
	type Actor,
	type Capability,
} from "@/server/authz/capabilities";
import { auditCollectionWrite } from "@/server/admin/audit-collection";
import { reconcileEventWaitlist } from "@/server/registration/waitlist";
import {
	COLLECTION_POLICIES,
	actorAllows,
	auditPreimage,
	hasFullVisibility,
	projectRow,
	requiredColumns,
	resolveColumn,
	resolveProjection,
	safeIdentifier,
	sameFieldValue,
	tableColumns,
	type CollectionPolicy,
} from "@/server/admin/catalog-policy";
import { loadAssignments } from "@/server/workspace/service";

export const MAX_JSON_VALUE_BYTES = 16 * 1024;
import type { ActionFunctionArgs } from "react-router";
import { requireApiUser } from "@/server/auth/session.server";
import { json, methodNotAllowed, readJsonBody, toErrorResponse } from "@/server/http/api";
import { safeUnlinkUpload } from "@/server/uploads/paths";
import { WorkspaceError } from "@/server/workspace/service";

export type AdminCatalogEntity = "events" | "societies" | "execom";

export interface AdminCatalogSpec {
	entity: AdminCatalogEntity;
	table: AdminCatalogEntity;
	capability: Capability;
	aliases: Readonly<Record<string, string>>;
	createFields: readonly string[];
	updateFields: readonly string[];
	createDefaults: Readonly<Record<string, unknown>>;
	/** Columns only a branch-wide capability holder may update. */
	branchOnlyUpdateFields?: readonly string[];
	/** Known form-only keys a client may resend; never written to this table. */
	ignoredFields?: readonly string[];
	/** Upload columns managed by `/api/uploads/...`; JSON writes may only clear them. */
	fileFields: readonly string[];
	jsonArrayFields?: readonly string[];
	maxTextBytes: Readonly<Record<string, number>>;
}

export const ADMIN_CATALOG_SPECS: Record<AdminCatalogEntity, AdminCatalogSpec> = {
	events: {
		entity: "events",
		table: "events",
		capability: "events.edit",
		aliases: { society: "society_id" },
		createFields: [
			"title",
			"slug",
			"description",
			"date",
			"end_date",
			"time_tbc",
			"timezone",
			"venue",
			"location_address",
			"price",
			"base_fee_paise",
			"banner",
			"max_capacity",
			"registration_open",
			"registration_start",
			"registration_deadline",
			"registration_mode",
			"check_in_enabled",
			"contact_email",
			"contact_phone",
			"tags",
			"form_template",
			"collect_ieee_member",
			"external_form_url",
			"external_link",
			"whatsapp_link",
			"attendance_mode",
			"allow_self_cancellation",
			"self_cancellation_until",
			"refund_request_until",
			"refund_policy",
			"waitlist_enabled",
			"waitlist_offer_minutes",
			"eligible_semesters",
			"eligible_programmes",
			"ieee_member_discount_percent",
			"requirements",
			"attendee_note",
			"society_id",
		],
		updateFields: [
			"title",
			"slug",
			"description",
			"date",
			"end_date",
			"time_tbc",
			"timezone",
			"venue",
			"location_address",
			"price",
			"base_fee_paise",
			"banner",
			"max_capacity",
			"registration_open",
			"registration_start",
			"registration_deadline",
			"registration_mode",
			"check_in_enabled",
			"contact_email",
			"contact_phone",
			"tags",
			"form_template",
			"collect_ieee_member",
			"external_form_url",
			"external_link",
			"whatsapp_link",
			"attendance_mode",
			"allow_self_cancellation",
			"self_cancellation_until",
			"refund_request_until",
			"refund_policy",
			"waitlist_enabled",
			"waitlist_offer_minutes",
			"eligible_semesters",
			"eligible_programmes",
			"ieee_member_discount_percent",
			"requirements",
			"attendee_note",
		],
		createDefaults: { status: "draft" },
		// The event editor also carries a coupon sheet; it is persisted by the
		// dedicated coupon sync, so resending it here must not fail the save.
		ignoredFields: ["coupons"],
		fileFields: ["banner"],
		jsonArrayFields: ["form_template", "eligible_semesters", "eligible_programmes", "requirements"],
		maxTextBytes: {
			title: 200,
			slug: 160,
			description: 20_000,
			venue: 240,
			refund_policy: 8_000,
			attendee_note: 4_000,
			tags: 1_000,
		},
	},
	societies: {
		entity: "societies",
		table: "societies",
		capability: "societies.edit",
		aliases: {},
		createFields: ["name", "slug", "bio", "logo", "banner", "default_whatsapp_link"],
		updateFields: ["name", "slug", "bio", "logo", "banner", "is_hidden", "default_whatsapp_link"],
		createDefaults: { is_hidden: 1 },
		branchOnlyUpdateFields: ["is_hidden"],
		fileFields: ["logo", "banner"],
		maxTextBytes: { name: 120, slug: 80, bio: 8_000, default_whatsapp_link: 500 },
	},
	execom: {
		entity: "execom",
		table: "execom",
		capability: "execom.manage",
		aliases: { order: "sort_order" },
		createFields: [
			"name",
			"position",
			"society_id",
			"photo",
			"section_id",
			"sort_order",
			"batch",
			"department",
			"linkedin",
			"instagram",
			"section",
			"email",
			"phone",
			"portfolio",
			"term",
			"active_from",
			"active_until",
		],
		updateFields: [
			"name",
			"position",
			// `society_id` is intentionally absent: moving an existing committee
			// member to another society would let a scoped editor write into a
			// scope they never authorized. Reassignment needs a separate command.
			"photo",
			"section_id",
			"sort_order",
			"batch",
			"department",
			"linkedin",
			"instagram",
			"section",
			"email",
			"phone",
			"portfolio",
			"term",
			"active_from",
			"active_until",
		],
		createDefaults: {},
		fileFields: ["photo"],
		maxTextBytes: { name: 120, position: 120, department: 120, section: 80, term: 80 },
	},
};

function utf8Bytes(value: string): number {
	return Buffer.byteLength(value, "utf8");
}

/**
 * Columns whose change can alter seat supply or queue eligibility. Editing any
 * of them re-runs the waitlist reconciliation in the same transaction.
 */
const WAITLIST_AFFECTING_COLUMNS = new Set([
	"max_capacity",
	"waitlist_enabled",
	"waitlist_max_offers",
	"registration_open",
	"registration_start",
	"registration_deadline",
]);

/** Columns stored as 0/1 integers; the API accepts either form. */
const BOOLEAN_COLUMNS = new Set([
	"time_tbc",
	"registration_open",
	"check_in_enabled",
	"collect_ieee_member",
	"allow_self_cancellation",
	"waitlist_enabled",
	"is_hidden",
]);

/** Columns stored as whole numbers. Anything else is a client error. */
const INTEGER_COLUMNS = new Set([
	"price",
	"base_fee_paise",
	"max_capacity",
	"waitlist_offer_minutes",
	"waitlist_max_offers",
	"ieee_member_discount_percent",
	"sort_order",
]);

/** Columns whose non-empty value must parse as a date/time. */
const DATE_COLUMNS = new Set([
	"date",
	"end_date",
	"registration_start",
	"registration_deadline",
	"self_cancellation_until",
	"refund_request_until",
	"active_from",
	"active_until",
]);

function canonicalizeBody(
	spec: AdminCatalogSpec,
	body: Record<string, unknown>,
	columns: ReadonlySet<string>,
): Record<string, unknown> {
	const resolved: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(body)) {
		if (value === undefined) continue;
		if (spec.ignoredFields?.includes(key)) continue;
		const column = resolveColumn(key, columns, spec.aliases);
		if (!column) {
			// Silently dropping a mistyped field returns 200 with the old value,
			// which reads as success. An admin API must say no.
			throw new WorkspaceError(400, "UNKNOWN_FIELD", `${key} is not a recognised field`);
		}
		// An empty relation selector (`society: ""`) is "not chosen", not FK "".
		if (value === "" && key !== column) continue;
		if (Object.hasOwn(resolved, column) && !sameFieldValue(resolved[column], value)) {
			throw new WorkspaceError(
				400,
				"CONFLICTING_FIELDS",
				`${key} and ${column} both name ${column} with different values`,
			);
		}
		resolved[column] = value;
	}
	return resolved;
}

function validateCanonicalBody(
	spec: AdminCatalogSpec,
	body: Record<string, unknown>,
	columns: ReadonlySet<string>,
): void {
	const files = new Set(spec.fileFields);
	const arrays = new Set(spec.jsonArrayFields ?? []);
	const sizes = spec.maxTextBytes;

	for (const [key, value] of Object.entries(body)) {
		if (!columns.has(key) || value === undefined) continue;

		if (typeof value === "number" && !Number.isFinite(value)) {
			throw new WorkspaceError(400, "INVALID_FIELD", `${key} must be a finite number`);
		}
		if (!arrays.has(key) && value !== null && typeof value === "object") {
			throw new WorkspaceError(400, "INVALID_FIELD", `${key} must be a plain value`);
		}

		if (files.has(key)) {
			if (value !== "" && value !== null) {
				throw new WorkspaceError(
					400,
					"INVALID_FIELD",
					`${key} cannot be set directly; use the upload endpoint`,
				);
			}
			continue;
		}

		if (typeof value === "string") {
			const bound = sizes[key];
			if (arrays.has(key)) {
				// A JSON column is bounded as a blob, not by the text limit below.
				if (utf8Bytes(value) > MAX_JSON_VALUE_BYTES) {
					throw new WorkspaceError(
						413,
						"FIELD_TOO_LARGE",
						`${key} is larger than ${MAX_JSON_VALUE_BYTES} bytes`,
					);
				}
				if (value.trim() !== "") {
					let parsed: unknown;
					try {
						parsed = JSON.parse(value);
					} catch {
						parsed = undefined;
					}
					if (!Array.isArray(parsed)) {
						throw new WorkspaceError(400, "INVALID_FIELD", `${key} must be a JSON array`);
					}
				}
				continue;
			}
			if (bound !== undefined && utf8Bytes(value) > bound) {
				throw new WorkspaceError(
					400,
					"FIELD_TOO_LONG",
					`${key} is longer than ${bound} characters`,
				);
			}
			if (bound === undefined && utf8Bytes(value) > MAX_JSON_VALUE_BYTES) {
				throw new WorkspaceError(
					413,
					"FIELD_TOO_LARGE",
					`${key} is larger than ${MAX_JSON_VALUE_BYTES} bytes`,
				);
			}
			if (DATE_COLUMNS.has(key) && value.trim() !== "" && !Number.isFinite(Date.parse(value))) {
				throw new WorkspaceError(400, "INVALID_FIELD", `${key} must be a valid date`);
			}
			continue;
		}

		if (arrays.has(key)) {
			if (!Array.isArray(value)) {
				throw new WorkspaceError(400, "INVALID_FIELD", `${key} must be an array`);
			}
			if (value.length > 200) {
				throw new WorkspaceError(400, "FIELD_TOO_LONG", `${key} has more than 200 entries`);
			}
			continue;
		}

		if (sizes[key] !== undefined && value !== null && typeof value === "object") {
			throw new WorkspaceError(400, "INVALID_FIELD", `${key} must be a plain value`);
		}
	}
}

function serialiseFieldValue(spec: AdminCatalogSpec, key: string, value: unknown): unknown {
	if (BOOLEAN_COLUMNS.has(key)) {
		if (typeof value === "boolean") return value ? 1 : 0;
		if (value === 1 || value === 0) return value;
		if (typeof value === "string") {
			const normalised = value.trim().toLowerCase();
			if (normalised === "true" || normalised === "1") return 1;
			if (normalised === "false" || normalised === "0" || normalised === "") return 0;
		}
		throw new WorkspaceError(400, "INVALID_FIELD", `${key} must be true or false`);
	}
	if (INTEGER_COLUMNS.has(key)) {
		if (typeof value === "string" && value.trim() === "") {
			throw new WorkspaceError(400, "INVALID_FIELD", `${key} must be a number`);
		}
		const parsed = typeof value === "number" ? value : Number(String(value ?? "").trim());
		if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0) {
			throw new WorkspaceError(400, "INVALID_FIELD", `${key} must be a non-negative whole number`);
		}
		return parsed;
	}
	if (spec.jsonArrayFields?.includes(key) && value !== undefined && value !== null && typeof value !== "string") {
		return JSON.stringify(value);
	}
	if (typeof value === "boolean") return value ? 1 : 0;
	return value;
}

/**
 * Normalise, validate, and filter an incoming create/update payload onto DB entries.
 * Pure helper exported for unit testing.
 */
export function prepareCatalogPayload(
	spec: AdminCatalogSpec,
	mode: "create" | "update",
	rawBody: Record<string, unknown>,
	columns: ReadonlySet<string>,
	branchWide: boolean,
): Array<[string, unknown]> {
	const canonical = canonicalizeBody(spec, rawBody, columns);
	validateCanonicalBody(spec, canonical, columns);

	const allowed = mode === "create" ? spec.createFields : spec.updateFields;
	const branchOnly = new Set(
		mode === "update" && !branchWide ? (spec.branchOnlyUpdateFields ?? []) : [],
	);

	const entries: Array<[string, unknown]> = [];
	for (const [key, value] of Object.entries(canonical)) {
		if (!columns.has(key) || value === undefined || key === "id") continue;
		if (!allowed.includes(key) || branchOnly.has(key)) continue;
		entries.push([key, serialiseFieldValue(spec, key, value)]);
	}

	if (mode === "create") {
		for (const [key, value] of Object.entries(spec.createDefaults)) {
			if (!columns.has(key) || entries.some(([name]) => name === key)) continue;
			entries.push([key, value]);
		}
	}

	return entries;
}

function mapSqliteWriteError(error: unknown): never {
	if (isUniqueViolation(error)) {
		throw new WorkspaceError(409, "ALREADY_EXISTS", "A record with this value already exists");
	}
	if (isForeignKeyViolation(error)) {
		throw new WorkspaceError(409, "IN_USE", "This record references or is referenced by existing data");
	}
	if (isCheckViolation(error)) {
		throw new WorkspaceError(400, "INVALID_FIELD", "Invalid field value");
	}
	throw error;
}

async function cleanupUploadFiles(
	table: AdminCatalogEntity,
	id: string,
	row: Record<string, unknown>,
	fields: readonly string[],
): Promise<void> {
	const uploadsDir = resolve(getEnv().UPLOADS_DIR);
	for (const field of fields) {
		const filename = typeof row[field] === "string" ? row[field].trim() : "";
		if (filename) {
			await safeUnlinkUpload(uploadsDir, [table, id], filename);
		}
	}
}

function requireNotEmptyObject(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== "object" || Array.isArray(value)) {
		throw new WorkspaceError(400, "INVALID_BODY", "Expected JSON object");
	}
	return value as Record<string, unknown>;
}

/**
 * A branch-wide writer may name any existing society as the host. Scoped
 * event creation is intentionally not enabled (see `createCatalogRecord`'s
 * branch-wide gate); this only stops a dangling destination.
 */
async function validateEventSociety(entries: Array<[string, unknown]>): Promise<void> {
	const societyId = entries.find(([key]) => key === "society_id")?.[1];
	if (typeof societyId === "string" && societyId) {
		const known = await query<{ id: string }>("SELECT id FROM societies WHERE id = ?", [societyId]);
		if (!known.rows[0]) {
			throw new WorkspaceError(400, "INVALID_FIELD", "The host society does not exist");
		}
	}
}

/**
 * Derive the immutable public slug for a new event.
 *
 * The create form asks for the title and date, not a slug, and the slug becomes
 * the crawlable leaf URL (`/events/:slug`). Creating without one used to fail
 * with `MISSING_FIELD slug`, so an organiser could not create an event at all.
 * The derivation happens exactly once, at creation; the column is never rewritten
 * afterwards, matching the "slugs are immutable" rule.
 */
function slugifyEventTitle(title: string): string {
	const base = title
		.normalize("NFKD")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 72);
	return base || "event";
}

async function uniqueEventSlug(title: string): Promise<string> {
	const base = slugifyEventTitle(title);
	for (let attempt = 1; attempt < 1000; attempt += 1) {
		const candidate = attempt === 1 ? base : `${base}-${attempt}`;
		const existing = await query<{ id: string }>("SELECT id FROM events WHERE slug = ? LIMIT 1", [candidate]);
		if (!existing.rows[0]) return candidate;
	}
	return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}

export async function createCatalogRecord(
	actor: Actor,
	entity: AdminCatalogEntity,
	rawBody: unknown,
): Promise<Record<string, unknown>> {
	const spec = ADMIN_CATALOG_SPECS[entity];
	const body = requireNotEmptyObject(rawBody);
	const allowed = await actorAllows("capability", spec.capability, actor);
	if (!allowed) {
		// Deliberate product decision: catalog writes are branch-wide. The UI
		// may show "New event" to a scoped organizer, but the API fails closed;
		// enabling scoped creation needs a separate destination-scope review.
		throw new WorkspaceError(403, "FORBIDDEN", "Not authorized");
	}

	const assignments = await loadAssignments(actor.id);
	const branchWide = hasCapability(actor, spec.capability, {}, assignments);
	if (entity === "societies" && !branchWide) {
		throw new WorkspaceError(403, "FORBIDDEN", "Only branch officers can create societies");
	}

	const columns = await tableColumns(spec.table);
	const entries = prepareCatalogPayload(spec, "create", body, columns, branchWide);
	if (entity === "events" && !entries.some(([key]) => key === "slug")) {
		entries.push(["slug", await uniqueEventSlug(String(body.title ?? ""))]);
	}
	if (!entries.length) {
		throw new WorkspaceError(400, "NO_WRITABLE_FIELDS", "None of the supplied fields can be set");
	}

	const present = new Set(entries.map(([key]) => key));
	const missing = (await requiredColumns(spec.table)).filter((col) => !present.has(col));
	if (missing.length) {
		throw new WorkspaceError(400, "MISSING_FIELD", `Missing required fields: ${missing.join(", ")}`);
	}

	if (entity === "events") {
		await validateEventSociety(entries);
	}

	const id = crypto.randomUUID();
	const table = safeIdentifier(spec.table, new Set([spec.table]));
	const namesSql = ["id", ...entries.map(([key]) => key)]
		.map((name) => safeIdentifier(name, columns))
		.join(", ");
	const placeholders = Array.from({ length: entries.length + 1 }, () => "?").join(", ");
	const values = [id, ...entries.map(([, value]) => value)];

	const policy = COLLECTION_POLICIES[entity] as CollectionPolicy;
	const projection = resolveProjection(policy, true);

	try {
		// pi-lens-ignore: sql-injection — every identifier here passed safeIdentifier(); every value is bound.
		const created = await withTransaction(async () => {
			await query(`INSERT INTO ${table} (${namesSql}) VALUES (${placeholders})`, values);
			const row = (await query<Record<string, unknown>>(`SELECT * FROM ${table} WHERE "id" = ?`, [id])).rows[0];
			if (!row) throw new Error(`${entity} row vanished after insert`);
			await auditCollectionWrite({
				actorId: actor.id,
				collection: spec.entity,
				kind: "create",
				row,
			});
			return row;
		});
		return projectRow(created, projection);
	} catch (error) {
		mapSqliteWriteError(error);
	}
}

async function authorizeExistingRecord(
	actor: Actor,
	spec: AdminCatalogSpec,
	existing: Record<string, unknown>,
): Promise<boolean> {
	const assignments = await loadAssignments(actor.id);
	const branchWide = hasCapability(actor, spec.capability, {}, assignments);
	if (branchWide) return true;

	const id = String(existing.id ?? "");
	if (spec.entity === "societies") {
		return hasCapability(actor, "societies.edit", { societyId: id }, assignments);
	}
	if (spec.entity === "execom") {
		const societyId = typeof existing.society_id === "string" ? existing.society_id : undefined;
		return hasCapability(actor, "execom.manage", { societyId }, assignments);
	}
	const societyId = typeof existing.society_id === "string" ? existing.society_id : undefined;
	return hasEventCapability(actor, "events.edit", { id, societyId }, assignments);
}

export async function updateCatalogRecord(
	actor: Actor,
	entity: AdminCatalogEntity,
	id: string,
	rawBody: unknown,
): Promise<Record<string, unknown>> {
	const spec = ADMIN_CATALOG_SPECS[entity];
	if (!id) throw new WorkspaceError(404, "NOT_FOUND", "The requested resource wasn't found.");
	const body = requireNotEmptyObject(rawBody);
	if (!(await actorAllows("capability", spec.capability, actor))) {
		throw new WorkspaceError(403, "FORBIDDEN", "Not authorized");
	}

	const table = safeIdentifier(spec.table, new Set([spec.table]));
	const deletedFilter = entity === "events" ? ' AND is_deleted = 0' : "";
	const readCurrent = async () =>
		(await query<Record<string, unknown>>(`SELECT * FROM ${table} WHERE "id" = ?${deletedFilter}`, [id]))
			.rows[0];

	const preCheck = await readCurrent();
	if (!preCheck) throw new WorkspaceError(404, "NOT_FOUND", "The requested resource wasn't found.");
	if (!(await authorizeExistingRecord(actor, spec, preCheck))) {
		throw new WorkspaceError(403, "FORBIDDEN", "Not authorized for this resource");
	}

	const assignments = await loadAssignments(actor.id);
	const branchWide = hasCapability(actor, spec.capability, {}, assignments);
	const columns = await tableColumns(spec.table);
	const entries = prepareCatalogPayload(spec, "update", body, columns, branchWide);
	if (!entries.length) {
		throw new WorkspaceError(
			400,
			"NO_WRITABLE_FIELDS",
			"None of the supplied fields can be changed here",
		);
	}

	const assignmentsSql = entries
		.map(([key]) => `${safeIdentifier(key, columns)} = ?`)
		.join(", ");
	const values = entries.map(([, value]) => value);

	const policy = COLLECTION_POLICIES[entity] as CollectionPolicy;
	const staff = await hasFullVisibility(policy, actor);
	const projection = resolveProjection(policy, staff);

	try {
		// pi-lens-ignore: sql-injection — every identifier here passed safeIdentifier(); every value is bound.
		const updated = await withTransaction(async () => {
			const existing = await readCurrent();
			if (!existing) throw new WorkspaceError(404, "NOT_FOUND", "The requested resource wasn't found.");
			if (!(await authorizeExistingRecord(actor, spec, existing))) {
				throw new WorkspaceError(403, "FORBIDDEN", "Not authorized for this resource");
			}

			const changed = entries.filter(([key, value]) => !sameFieldValue(existing[key], value));
			await query(`UPDATE ${table} SET ${assignmentsSql} WHERE "id" = ?`, [...values, id]);
			const row = await readCurrent();
			if (!row) throw new WorkspaceError(404, "NOT_FOUND", "The requested resource wasn't found.");

			// Capacity, waitlist and window edits change who may be offered a
			// seat. Reconcile inside the same transaction, or a raised capacity
			// promotes nobody until some unrelated command happens to run.
			if (
				spec.entity === "events" &&
				changed.some(([key]) => WAITLIST_AFFECTING_COLUMNS.has(key))
			) {
				await reconcileEventWaitlist(id, new Date().toISOString());
			}

			if (changed.length) {
				const names = changed.map(([key]) => key);
				await auditCollectionWrite({
					actorId: actor.id,
					collection: spec.entity,
					kind: "update",
					row,
					before: auditPreimage(existing, policy, staff, names),
					changed: names,
				});
			}
			return row;
		});
		return projectRow(updated, projection);
	} catch (error) {
		if (error instanceof WorkspaceError) throw error;
		mapSqliteWriteError(error);
	}
}

export async function deleteCatalogRecord(
	actor: Actor,
	entity: AdminCatalogEntity,
	id: string,
): Promise<void> {
	const spec = ADMIN_CATALOG_SPECS[entity];
	if (!id) throw new WorkspaceError(404, "NOT_FOUND", "The requested resource wasn't found.");
	if (!(await actorAllows("capability", spec.capability, actor))) {
		throw new WorkspaceError(403, "FORBIDDEN", "Not authorized");
	}

	const table = safeIdentifier(spec.table, new Set([spec.table]));
	const deletedFilter = entity === "events" ? ' AND is_deleted = 0' : "";
	const readCurrent = async () =>
		(await query<Record<string, unknown>>(`SELECT * FROM ${table} WHERE "id" = ?${deletedFilter}`, [id]))
			.rows[0];

	const preCheck = await readCurrent();
	if (!preCheck) throw new WorkspaceError(404, "NOT_FOUND", "The requested resource wasn't found.");

	const assignments = await loadAssignments(actor.id);
	const branchWide = hasCapability(actor, spec.capability, {}, assignments);
	if (entity === "societies" && !branchWide) {
		throw new WorkspaceError(403, "FORBIDDEN", "Only branch officers can delete societies");
	}
	if (!(await authorizeExistingRecord(actor, spec, preCheck))) {
		throw new WorkspaceError(403, "FORBIDDEN", "Not authorized for this resource");
	}

	if (entity === "events") {
		if (String(preCheck.status ?? "") !== "draft") {
			throw new WorkspaceError(
				409,
				"EVENT_DELETE_FORBIDDEN",
				"Only draft events can be deleted; archive or cancel existing events instead.",
			);
		}
		const regs = await query<{ id: string }>(
			"SELECT id FROM registrations WHERE event_id = ? LIMIT 1",
			[id],
		);
		if (regs.rows[0]) {
			throw new WorkspaceError(
				409,
				"EVENT_HAS_REGISTRATIONS",
				"Cannot delete an event with registrations.",
			);
		}
	}

	const policy = COLLECTION_POLICIES[entity] as CollectionPolicy;
	const staff = await hasFullVisibility(policy, actor);

	let deletedRow: Record<string, unknown> | undefined;
	try {
		deletedRow = await withTransaction(async () => {
			const existing = await readCurrent();
			if (!existing) throw new WorkspaceError(404, "NOT_FOUND", "The requested resource wasn't found.");
			if (entity === "events") {
				if (String(existing.status ?? "") !== "draft") {
					throw new WorkspaceError(
						409,
						"EVENT_DELETE_FORBIDDEN",
						"Only draft events can be deleted; archive or cancel existing events instead.",
					);
				}
				const regs = await query<{ id: string }>(
					"SELECT id FROM registrations WHERE event_id = ? LIMIT 1",
					[id],
				);
				if (regs.rows[0]) {
					throw new WorkspaceError(
						409,
						"EVENT_HAS_REGISTRATIONS",
						"Cannot delete an event with registrations.",
					);
				}
			}

			await query(`DELETE FROM ${table} WHERE "id" = ?`, [id]);
			await auditCollectionWrite({
				actorId: actor.id,
				collection: spec.entity,
				kind: "delete",
				row: auditPreimage(existing, policy, staff, []),
			});
			return existing;
		});
	} catch (error) {
		if (error instanceof WorkspaceError) throw error;
		mapSqliteWriteError(error);
	}

	if (deletedRow && spec.fileFields.length) {
		await cleanupUploadFiles(spec.table, id, deletedRow, spec.fileFields);
	}
}

export async function catalogCollectionAction(
	entity: AdminCatalogEntity,
	{ request }: ActionFunctionArgs,
): Promise<Response> {
	if (request.method !== "POST") return methodNotAllowed();
	try {
		const { user } = await requireApiUser(request);
		const parsed = await readJsonBody(request);
		if (!parsed.ok) return json({ code: parsed.code, error: parsed.error }, parsed.status);
		const created = await createCatalogRecord({ id: user.id, role: user.role }, entity, parsed.body);
		return json(created, 201);
	} catch (error) {
		return toErrorResponse(error);
	}
}

export async function catalogItemAction(
	entity: AdminCatalogEntity,
	{ request, params }: ActionFunctionArgs,
): Promise<Response> {
	const id = params.id ?? "";
	if (request.method === "PATCH") {
		try {
			const { user } = await requireApiUser(request);
			const parsed = await readJsonBody(request);
			if (!parsed.ok) return json({ code: parsed.code, error: parsed.error }, parsed.status);
			const updated = await updateCatalogRecord({ id: user.id, role: user.role }, entity, id, parsed.body);
			return json(updated);
		} catch (error) {
			return toErrorResponse(error);
		}
	}
	if (request.method === "DELETE") {
		try {
			const { user } = await requireApiUser(request);
			await deleteCatalogRecord({ id: user.id, role: user.role }, entity, id);
			return new Response(null, { status: 204 });
		} catch (error) {
			return toErrorResponse(error);
		}
	}
	return methodNotAllowed();
}
