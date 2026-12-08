/**
 * Collection access policy and filter translation.
 *
 * The browser client keeps a record-shaped surface (`records("events")
 * .getList({ filter, sort, expand })`), so this module turns that surface into
 * parameterised SQL. Two rules keep it safe:
 *
 *   1. **Allow-list.** A collection that is not listed cannot be read or written
 *      through this endpoint at all.
 *   2. **Fail closed.** The filter translator understands a small grammar and
 *      rejects anything else with a 400. It never passes text through to SQL.
 *
 * Column names are validated against the real table schema, so even a crafted
 * field name cannot reach the query.
 */

import { query } from "@/lib/db.server";
import {
	activeAssignments,
	capabilitiesForRole,
	hasCapability,
	type Actor,
	type Assignment,
	type Capability,
} from "@/server/authz/capabilities";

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

/** `IN (?, ?, …)`, or a predicate that matches nothing. */
function inList(column: string, values: string[]): { sql: string; params: unknown[] } | null {
	if (!values.length) return null;
	return { sql: `${column} IN (${values.map(() => "?").join(", ")})`, params: [...values] };
}

/** Combine predicates with OR; an empty set matches nothing. */
function anyOf(parts: Array<{ sql: string; params: unknown[] } | null>): {
	sql: string;
	params: unknown[];
} {
	const present = parts.filter((part): part is { sql: string; params: unknown[] } => part !== null);
	if (!present.length) return { sql: "0 = 1", params: [] };
	return {
		sql: `(${present.map((part) => part.sql).join(" OR ")})`,
		params: present.flatMap((part) => part.params),
	};
}

/** The collections the browser may touch, and under what terms. */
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
	users: {
		table: "users",
		read: "self",
		ownerColumn: "id",
		publicFields: ["id", "email", "name", "display_name", "avatar", "created_at", "updated_at"],
	},
	coupons: {
		table: "coupons",
		read: "capability",
		readCapability: "events.edit",
		aliases: { event: "event_id", society: "society_id" },
		publicFields: [
			"id",
			"event_id",
			"society_id",
			"code",
			"discount_percent",
			"max_uses",
			"used_count",
			"expires_at",
			"is_active",
			"description",
			"created_at",
			"updated_at",
		],
		scopedRead: {
			capability: "events.edit",
			predicate: (scope) =>
				anyOf([
					inList("event_id", scope.eventIds),
					inList("society_id", scope.societyIds),
				]),
		},
	},
	admin_audit_log: {
		table: "admin_audit_log",
		read: "capability",
		readCapability: "reports.view",
		aliases: { event: "event_id", registration: "registration_id", actor: "actor_id" },
		publicFields: [
			"id",
			"event_id",
			"registration_id",
			"actor_id",
			"action",
			"note",
			"entity_type",
			"entity_id",
			"outcome",
			"request_id",
			"created_at",
		],
		scopedRead: {
			capability: "reports.view",
			predicate: (scope) =>
				anyOf([
					inList("event_id", scope.eventIds),
					{
						sql: "event_id IN (SELECT id FROM events WHERE society_id IN (SELECT value FROM json_each(?)))",
						params: [JSON.stringify(scope.societyIds)],
					},
				]),
		},
	},
	notification_outbox: {
		table: "notification_outbox",
		read: "capability",
		readCapability: "reports.view",
		publicFields: [
			"id",
			"registration_id",
			"kind",
			"status",
			"attempts",
			"next_attempt_at",
			"last_attempt_at",
			"sent_at",
			"certificate_batch_id",
			"created_at",
			"updated_at",
		],
		scopedRead: {
			capability: "reports.view",
			predicate: (scope) =>
				anyOf([
					{
						sql: "registration_id IN (SELECT r.id FROM registrations r WHERE r.event_id IN (SELECT value FROM json_each(?)))",
						params: [JSON.stringify(scope.eventIds)],
					},
					{
						sql: "registration_id IN (SELECT r.id FROM registrations r JOIN events e ON e.id = r.event_id WHERE e.society_id IN (SELECT value FROM json_each(?)))",
						params: [JSON.stringify(scope.societyIds)],
					},
				]),
		},
	},
};

/**
 * legacy field names that mean a column with a different name.
 *
 * Applied to every collection: the schema uses the `_at` suffix throughout, and
 * the client modules still ask for `created` / `updated` because that is what
 * The legacy API exposed. A collection can add its own aliases on top.
 */
const FIELD_ALIASES: Readonly<Record<string, string>> = {
	created: "created_at",
	updated: "updated_at",
};

// ---------------------------------------------------------------------------
// Filter translation
// ---------------------------------------------------------------------------

const OPERATORS: Record<string, string> = {
	"=": "=",
	"!=": "<>",
	">": ">",
	">=": ">=",
	"<": "<",
	"<=": "<=",
};

interface Token {
	kind: "field" | "op" | "value" | "and" | "or" | "lparen" | "rparen";
	text: string;
}

function tokenize(filter: string): Token[] {
	const tokens: Token[] = [];
	let index = 0;

	while (index < filter.length) {
		const char = filter[index] as string;

		if (/\s/.test(char)) {
			index += 1;
			continue;
		}
		if (char === "(") {
			tokens.push({ kind: "lparen", text: "(" });
			index += 1;
			continue;
		}
		if (char === ")") {
			tokens.push({ kind: "rparen", text: ")" });
			index += 1;
			continue;
		}
		if (filter.startsWith("&&", index) || filter.startsWith("||", index)) {
			tokens.push({ kind: filter.startsWith("&&", index) ? "and" : "or", text: filter.slice(index, index + 2) });
			index += 2;
			continue;
		}
		if (char === "'") {
			// Quoted string; '' is an escaped quote.
			let value = "";
			index += 1;
			while (index < filter.length) {
				if (filter[index] === "'") {
					if (filter[index + 1] === "'") {
						value += "'";
						index += 2;
						continue;
					}
					index += 1;
					break;
				}
				value += filter[index];
				index += 1;
			}
			tokens.push({ kind: "value", text: value });
			continue;
		}
		// Operator or bare word/number. `~` / `!~` are the legacy backend's contains and
		// not-contains operators; the admin event and society searches still use
		// them, so the grammar has to accept what the client modules emit.
		const operatorMatch = /^(>=|<=|!=|!~|=|>|<|~)/.exec(filter.slice(index));
		if (operatorMatch) {
			tokens.push({ kind: "op", text: operatorMatch[1] as string });
			index += operatorMatch[1]!.length;
			continue;
		}
		const wordMatch = /^[A-Za-z0-9_.-]+/.exec(filter.slice(index));
		if (wordMatch) {
			const text = wordMatch[0];
			// A word followed by an operator is a field; otherwise it is a value.
			const rest = filter.slice(index + text.length).trimStart();
			const isField = /^(=|!=|!~|>=|<=|>|<|~)/.test(rest);
			tokens.push({ kind: isField ? "field" : "value", text });
			index += text.length;
			continue;
		}
		throw new Error(`Unsupported filter token near "${filter.slice(index, index + 12)}"`);
	}
	return tokens;
}

export interface TranslatedFilter {
	sql: string;
	params: unknown[];
}

/** Public filter limits. A legitimate admin search is far below all three. */
const MAX_FILTER_LENGTH = 512;
const MAX_FILTER_TOKENS = 128;
const MAX_FILTER_DEPTH = 16;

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

/**
 * Translate a record-style filter into SQL.
 *
 * Supports `field <op> value` joined by `&&` / `||` and parentheses, with the
 * comparison operators `= != > >= < <=` and the grammar's `~` / `!~` contains
 * operators. Field names are validated against `allowedColumns`; values are
 * always bound.
 */
export function translateFilter(
	filter: string,
	allowedColumns: ReadonlySet<string>,
	aliases: Readonly<Record<string, string>> = {},
): TranslatedFilter {
	if (filter.length > MAX_FILTER_LENGTH) {
		throw new Error(`Filter is longer than ${MAX_FILTER_LENGTH} characters`);
	}
	const tokens = tokenize(filter);
	if (tokens.length > MAX_FILTER_TOKENS) {
		throw new Error(`Filter has more than ${MAX_FILTER_TOKENS} tokens`);
	}
	const params: unknown[] = [];
	let position = 0;
	let depth = 0;

	function parseExpression(): string {
		let left = parseTerm();
		while (tokens[position]?.kind === "or") {
			position += 1;
			const right = parseTerm();
			left = `(${left} OR ${right})`;
		}
		return left;
	}

	function parseTerm(): string {
		let left = parseFactor();
		while (tokens[position]?.kind === "and") {
			position += 1;
			const right = parseFactor();
			left = `(${left} AND ${right})`;
		}
		return left;
	}

	function parseFactor(): string {
		const token = tokens[position];
		if (token?.kind === "lparen") {
			depth += 1;
			if (depth > MAX_FILTER_DEPTH) {
				throw new Error(`Filter is nested deeper than ${MAX_FILTER_DEPTH} levels`);
			}
			position += 1;
			const inner = parseExpression();
			if (tokens[position]?.kind !== "rparen") throw new Error("Unbalanced filter parentheses");
			position += 1;
			depth -= 1;
			return inner;
		}

		const field = tokens[position];
		const op = tokens[position + 1];
		const value = tokens[position + 2];
		if (field?.kind !== "field" || op?.kind !== "op" || value?.kind !== "value") {
			throw new Error("Unsupported filter expression");
		}
		position += 3;

		const column = resolveColumn(field.text, allowedColumns, aliases);
		if (!column) {
			throw new Error(`Unknown filter field: ${field.text}`);
		}

		// Contains / not-contains. `instr` is deliberate: a search term with `%`
		// or `_` stays a literal, which `LIKE` would turn into a wildcard.
		if (op.text === "~" || op.text === "!~") {
			params.push(value.text);
			return `instr(lower(COALESCE("${column}", '')), lower(?)) ${op.text === "~" ? ">" : "="} 0`;
		}

		const sqlOp = OPERATORS[op.text];
		if (!sqlOp) throw new Error(`Unsupported operator: ${op.text}`);

		let bound: unknown = value.text;
		if (bound === "true") bound = 1;
		else if (bound === "false") bound = 0;
		else if (/^-?\d+$/.test(String(bound))) bound = Number(bound);

		params.push(bound);
		return `"${column}" ${sqlOp} ?`;
	}

	const sql = parseExpression();
	if (position !== tokens.length) throw new Error("Trailing tokens in filter");
	return { sql, params };
}

/** Sort: `-field` is descending; validated against the column set. */
export function translateSort(
	sort: string,
	allowedColumns: ReadonlySet<string>,
	aliases: Readonly<Record<string, string>> = {},
): string {
	const parts = sort
		.split(",")
		.map((part) => part.trim())
		.filter(Boolean)
		.map((part) => {
			const descending = part.startsWith("-");
			const raw = descending ? part.slice(1) : part;
			const column = resolveColumn(raw, allowedColumns, aliases);
			if (!column) throw new Error(`Unknown sort field: ${raw}`);
			return `"${column}" ${descending ? "DESC" : "ASC"}`;
		});
	if (!parts.length) return "";
	return ` ORDER BY ${parts.join(", ")}`;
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

/** Resolve the actor's assignments for capability checks. */
export async function actorAssignments(userId: string): Promise<Assignment[]> {
	const result = await query<{
		id: string;
		user_id: string;
		role_code: string;
		scope_type: string;
		society_id: string | null;
		event_id: string | null;
		active: number;
		starts_at: string | null;
		ends_at: string | null;
		source: string | null;
	}>(
		`SELECT id, user_id, role_code, scope_type, society_id, event_id, active, starts_at, ends_at, source
		   FROM organization_assignments WHERE user_id = ? AND active = 1`,
		[userId],
	);
	return result.rows.map((row) => ({
		id: row.id,
		userId: row.user_id,
		roleCode: row.role_code,
		scopeType: row.scope_type,
		societyId: row.society_id,
		eventId: row.event_id,
		active: row.active === 1,
		startsAt: row.starts_at,
		endsAt: row.ends_at,
		source: row.source,
	}));
}

/**
 * The scopes an actor holds `capability` in, when they hold it only via
 * assignments.
 *
 * Returns null when the actor holds it branch-wide (the caller has already
 * allowed that case) or not at all.
 */
export async function actorReadScope(
	actor: Actor | null,
	capability: Capability,
): Promise<ScopedReadScope | null> {
	if (!actor?.id) return null;
	const assignments = await actorAssignments(actor.id);
	const societyIds = new Set<string>();
	const eventIds = new Set<string>();
	let matched = false;

	for (const row of activeAssignments(assignments)) {
		if (!capabilitiesForRole(row.roleCode).includes(capability)) continue;
		if (row.scopeType === "branch") return null;
		matched = true;
		if (row.scopeType === "society" && row.societyId) societyIds.add(row.societyId);
		if (row.scopeType === "event" && row.eventId) eventIds.add(row.eventId);
	}

	if (!matched) return null;
	return { societyIds: [...societyIds], eventIds: [...eventIds] };
}

/** Build the "rows in my scope" half of a public visibility predicate. */
export function scopePredicate(
	scope: ScopedReadScope,
	spec: { societyColumn?: string; eventColumn?: string },
): { sql: string; params: unknown[] } | null {
	const parts: Array<{ sql: string; params: unknown[] } | null> = [];
	if (spec.societyColumn) parts.push(inList(spec.societyColumn, scope.societyIds));
	if (spec.eventColumn) parts.push(inList(spec.eventColumn, scope.eventIds));
	const present = parts.filter((part): part is { sql: string; params: unknown[] } => part !== null);
	if (!present.length) return null;
	return {
		sql: `(${present.map((part) => part.sql).join(" OR ")})`,
		params: present.flatMap((part) => part.params),
	};
}

/**
 * The predicate that keeps unpublished rows out of a non-staff read.
 *
 * `null` means "no extra restriction": either the collection has no publication
 * state or the actor holds the bypass capability branch-wide.
 */
export async function resolvePublicRead(
	policy: CollectionPolicy,
	actor: Actor | null,
): Promise<{ sql: string; params: unknown[] } | null> {
	const config = policy.publicRead;
	if (!config) return null;

	if (actor && (await actorAllows("capability", config.capability, actor))) return null;

	const scope = actor ? await actorReadScope(actor, config.capability) : null;
	const scoped = scope && config.scope ? scopePredicate(scope, config.scope) : null;
	if (scoped) return { sql: `(${config.sql} OR ${scoped.sql})`, params: scoped.params };
	return { sql: `(${config.sql})`, params: [] };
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
	const assignments = await actorAssignments(actor.id);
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

/**
 * A summary of a related row, as a relation expansion may return it.
 *
 * `visibility` is the target collection's own scoped predicate, compiled from
 * the reader's assignments. It is required: an expansion of a table without
 * one (a row policy the target collection declares) is never served, so an
 * expand cannot become a side door into a collection that has no scoped read.
 * `fields` is a positive allow-list of display columns; an empty list omits the
 * relation entirely rather than falling back to the source reader's deny-list.
 */
export interface ExpandSpec {
	/** Column on the source row that holds the related id. */
	column: string;
	/** The related table. */
	table: string;
	/**
	 * The related collection's policy, or — when the table is not served on its
	 * own — a spec that names its visibility predicate and its summary fields.
	 */
	policy?: CollectionPolicy;
	visibility?: { sql: string; capability: Capability };
	fields?: readonly string[];
	/** Columns on the related row that must satisfy the capability, if any. */
	redact?: readonly string[];
}

/**
 * A related row reduced to the expansion summary, or `null` when the relation
 * has no positive projection and must be omitted.
 *
 * `readerIsStaff` only widens the *redacted* columns of a spec that names them —
 * it never widens which columns the summary contains.
 */
export function projectRelated(
	row: Record<string, unknown>,
	spec: ExpandSpec,
	readerIsStaff: boolean,
): Record<string, unknown> | null {
	if (!spec.visibility) return null;
	const fields = spec.fields ?? spec.policy?.publicFields;
	if (!fields?.length) return null;
	const redacted = new Set(readerIsStaff ? [] : (spec.redact ?? []));
	const projected: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(row)) {
		if (key === "expand" || !fields.includes(key) || redacted.has(key)) continue;
		projected[wireKey(key)] = value;
	}
	return Object.keys(projected).length ? projected : null;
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
