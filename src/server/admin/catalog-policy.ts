/**
 * Catalog write policy: the parts of the retired generic-records layer that
 * the administrative catalog still needs.
 *
 * The records endpoint, its filter grammar, sort translation and relation
 * expansion are gone. What remains is what a typed catalog write genuinely
 * requires: which collections exist here, how a client field name resolves to
 * a column, what a returned row may contain (projection + camelCase wire
 * names + JSON columns), what a required insert must carry, how an audit
 * preimage avoids leaking hidden columns, and whether an actor holds the
 * capability a write needs. Assignments come from the one reader in
 * `server/workspace/service`.
 */

import { query } from "@/lib/db.server";
import { hasCapability, type Actor, type Capability } from "@/server/authz/capabilities";
import { loadAssignments } from "@/server/workspace/service";


export type Access = "public" | "self" | "capability";

export interface CollectionPolicy {
	table: string;
	/** Who may read. */
	read: Access;
	/** Capability required when `read` is "capability". */
	readCapability?: Capability;
	/** Extra SQL predicate applied to every read (visibility rules). */
	readPredicate?: string;
	/**
	 * Rows a non-staff caller may see, on top of `readPredicate`.
	 */
	publicRead?: {
		sql: string;
		capability: Capability;
		scope?: { societyColumn?: string; eventColumn?: string };
	};
	/** Capability that may see non-public columns (staff view). */
	publicOmitBypass?: Capability;
	/** The columns a reader without the full-visibility capability may see. */
	publicFields?: readonly string[];
	/**
	 * Legacy field names this collection answers to, mapped to the real column.
	 */
	aliases?: Readonly<Record<string, string>>;
	/**
	 * Columns stored as JSON text (`json_valid()` in the schema) that a client
	 * reads as structured values. Only these are parsed on the way out; the
	 * contents of every other value stay exactly as stored.
	 */
	jsonColumns?: readonly string[];
	/** Column that ties a row to its owner, for `read: "self"`. */
	ownerColumn?: string;
	/**
	 * Read access for an actor who holds `capability` only through a scoped assignment.
	 */
	scopedRead?: {
		capability: Capability;
		predicate: (scope: ScopedReadScope) => { sql: string; params: unknown[] };
	};
}

export interface ScopedReadScope {
	societyIds: string[];
	eventIds: string[];
}

export const COLLECTION_POLICIES: Record<string, CollectionPolicy> = {
	events: {
		table: "events",
		read: "public",
		aliases: { society: "society_id" },
		readPredicate: "is_deleted = 0",
		publicRead: {
			sql: "status IN ('published', 'completed')",
			capability: "events.edit",
			scope: { societyColumn: "society_id", eventColumn: "id" },
		},
		publicOmitBypass: "events.edit",
		publicFields: [
			"id",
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
			"society_id",
			"banner",
			"status",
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
			"registered_count",
			"checked_in_count",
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
			"waitlist_reserved_count",
			"eligible_semesters",
			"eligible_programmes",
			"ieee_member_discount_percent",
			"requirements",
			"attendee_note",
			"created_at",
			"updated_at",
		],
		jsonColumns: [
			"form_template",
			"eligible_semesters",
			"eligible_programmes",
			"requirements",
			"coupons",
		],
	},
	societies: {
		table: "societies",
		read: "public",
		publicRead: {
			sql: "is_hidden = 0",
			capability: "societies.edit",
			scope: { societyColumn: "id" },
		},
		publicFields: [
			"id",
			"name",
			"slug",
			"bio",
			"logo",
			"banner",
			"is_hidden",
			"default_whatsapp_link",
			"created_at",
			"updated_at",
		],
	},
	execom: {
		table: "execom",
		read: "public",
		publicOmitBypass: "execom.manage",
		publicFields: [
			"id",
			"name",
			"position",
			"society_id",
			"photo",
			"section_id",
			"sort_order",
			"batch",
			"department",
			"instagram",
			"section",
			"portfolio",
			"term",
			"role_code",
			"active_from",
			"active_until",
			"created_at",
			"updated_at",
		],
		aliases: { order: "sort_order" },
	},
};

/**
 * Field aliases applied to every catalog collection: the schema uses the
 * `_at` suffix throughout, and write bodies may say `created` / `updated`.
 */
const FIELD_ALIASES: Readonly<Record<string, string>> = {
	created: "created_at",
	updated: "updated_at",
};


/**
 * Resolve a legacy backend field name to the column it means, or null.
 *
 * Validation stays here: an alias only ever yields a column that the live table
 * schema actually has, so a crafted alias cannot reach the query.
 */
export function resolveColumn(
	field: string,
	allowedColumns: ReadonlySet<string>,
	aliases: Readonly<Record<string, string>>,
): string | null {
	const column = field.replace(/([A-Z])/g, "_$1").toLowerCase();
	if (allowedColumns.has(column)) return column;
	const aliased = aliases[field] ?? aliases[column] ?? FIELD_ALIASES[field] ?? FIELD_ALIASES[column];
	if (aliased && allowedColumns.has(aliased)) return aliased;
	return null;
}

/** The columns that actually exist on a table. */
export async function tableColumns(table: string): Promise<Set<string>> {
	const result = await query<{ name: string }>(
		"SELECT name FROM pragma_table_info(?)",
		[table],
	);
	return new Set(result.rows.map((row) => row.name));
}

/**
 * Columns that must carry a value on insert: `NOT NULL` with no default and not
 * the primary key (the route supplies the id).
 *
 * The create route checked only "no writable fields", so a body that named
 * nothing required (`{}`, or one that set only optional columns) reached the
 * `INSERT` and surfaced `NOT NULL constraint failed: events.title` as a 500.
 * A missing required field is the caller's error, so it is a 400 that names it.
 */
export async function requiredColumns(table: string): Promise<string[]> {
	const result = await query<{ name: string; notnull: number; dflt_value: string | null; pk: number }>(
		"SELECT * FROM pragma_table_info(?)",
		[table],
	);
	return result.rows
		.filter((row) => row.notnull === 1 && row.dflt_value === null && row.pk === 0)
		.map((row) => row.name);
}

/** Does the actor satisfy this access level? */
export async function actorAllows(
	access: Access,
	capability: Capability | undefined,
	actor: Actor | null,
): Promise<boolean> {
	if (access === "public") return true;
	if (!actor) return false;
	if (access === "self") return true;
	if (!capability) return false;
	const assignments = await loadAssignments(actor.id);
	return hasCapability(actor, capability, {}, assignments);
}

// ---------------------------------------------------------------------------
// Response projection
// ---------------------------------------------------------------------------

export interface Projection {
	/** Columns returned to the caller, or `null` for every column. */
	columns: ReadonlySet<string> | null;
	/** Columns whose stored text is JSON a client reads as a value. */
	jsonColumns: ReadonlySet<string>;
}

/**
 * What this reader may see of one row.
 *
 * Fail closed: a collection without `publicFields` serves zero columns to a
 * non-staff reader.
 */
export function resolveProjection(policy: CollectionPolicy, staff: boolean): Projection {
	const jsonColumns = new Set(policy.jsonColumns ?? []);
	if (staff) return { columns: null, jsonColumns };
	if (policy.publicFields?.length) return { columns: new Set(policy.publicFields), jsonColumns };
	return { columns: new Set(), jsonColumns };
}

/**
 * The wire name of a column: `max_capacity` is `maxCapacity` to the browser.
 *
 * The browser mappers read camelCase (`record.maxCapacity`), and `resolveColumn`
 * already accepts camelCase on the way in (filter, sort, write bodies). Returning
 * raw column names made that contract one-way: the admin event editor hydrated
 * every multi-word field from `undefined`, fell back to its defaults, and wrote
 * those defaults back. The conversion is applied per projected column name, never
 * to values, so a JSON column (`form_template`, `payment_data`, `metadata`) keeps
 * whatever keys its own payload has.
 */
export function wireKey(column: string): string {
	return column.replace(/_+([a-z0-9])/g, (_, char: string) => char.toUpperCase());
}

/**
 * The structured value of a JSON column. The schema's `json_valid()` CHECK
 * means stored text parses; a legacy row that does not is returned as stored
 * rather than dropped.
 */
function jsonValue(value: unknown): unknown {
	if (typeof value !== "string") return value;
	try {
		return JSON.parse(value);
	} catch {
		return value;
	}
}

/** One projected row. `expand` is rebuilt from the related, allow-listed rows. */
export function projectRow(
	row: Record<string, unknown>,
	projection: Projection,
	expanded: Record<string, Record<string, unknown>> | null = null,
): Record<string, unknown> {
	const projected: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(row)) {
		if (key === "expand") continue;
		if (projection.columns && !projection.columns.has(key)) continue;
		projected[wireKey(key)] = projection.jsonColumns.has(key) ? jsonValue(value) : value;
	}
	if (expanded && Object.keys(expanded).length) projected.expand = expanded;
	return projected;
}

/**
 * The row before an edit, reduced to what the actor could read plus the fields
 * being changed.
 *
 * The audit row is written for a human to read later, and the same reader can
 * query `admin_audit_log`. Copying an `approval_note` or a `finance_approval_*`
 * value the projection had just removed would undo the projection, so a hidden
 * column is stored as `[redacted]`.
 */
export function auditPreimage(
	row: Record<string, unknown>,
	policy: CollectionPolicy,
	staff: boolean,
	changed: readonly string[],
): Record<string, unknown> {
	const projection = resolveProjection(policy, staff);
	const keep = new Set(changed);
	const preimage: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(row)) {
		if (projection.columns && !projection.columns.has(key)) {
			if (keep.has(key)) preimage[key] = "[redacted]";
			continue;
		}
		preimage[key] = value;
	}
	return preimage;
}

/** SQLite stores booleans as 0/1 and clients pass `true`/`false`. */
export function sameFieldValue(before: unknown, after: unknown): boolean {
	const normalise = (value: unknown): unknown => (value === true ? 1 : value === false ? 0 : value);
	return normalise(before) === normalise(after);
}

/** Does the actor hold the bypass capability (the full-visibility decision)? */
export async function hasFullVisibility(policy: CollectionPolicy, actor: Actor | null): Promise<boolean> {
	const capability = policy.publicOmitBypass ?? policy.publicRead?.capability;
	if (!capability) return false;
	return actorAllows("capability", capability, actor);
}

/** Quote a column or table identifier verified against an allow-list. */
export function safeIdentifier(name: string, allowed: ReadonlySet<string>): string {
	if (!allowed.has(name) || !/^[a-z_][a-z0-9_]*$/.test(name)) {
		throw new Error(`Refusing unknown identifier: ${JSON.stringify(name)}`);
	}
	return `"${name}"`;
}
