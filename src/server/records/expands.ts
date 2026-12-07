/**
 * Read-side relation expansion and SQLite identifier helpers for `/api/records/:name`.
 */

import { query } from "@/lib/db.server";
import {
	COLLECTION_POLICIES,
	actorAllows,
	projectRelated,
	type resolveProjection,
	resolvePublicRead,
	type CollectionPolicy,
	type ExpandSpec,
} from "@/server/records/policy";

/**
 * Relationship names a client may expand, where they point, and what may be
 * returned about them.
 */
export const EXPANDABLE: Record<string, ExpandSpec> = {
	society: {
		column: "society_id",
		table: "societies",
		policy: COLLECTION_POLICIES.societies,
		visibility: { sql: "is_hidden = 0", capability: "societies.edit" },
		fields: ["id", "name"],
	},
	actor: {
		column: "actor_id",
		table: "users",
		visibility: { sql: "1 = 1", capability: "reports.view" },
		// No email: a scoped organizer reading their own audit slice would
		// otherwise get every colleague's address, which `/users` does not serve
		// to them. Names are enough for the activity feed.
		fields: ["id", "name"],
	},
	event: {
		column: "event_id",
		table: "events",
		policy: COLLECTION_POLICIES.events,
		visibility: {
			sql: "is_deleted = 0 AND status IN ('published', 'completed')",
			capability: "events.edit",
		},
		fields: ["id", "title"],
	},
};

const MAX_EXPAND_NAMES = 3;

async function expandVisibility(
	spec: ExpandSpec,
	actor: { id: string; role: string } | null,
): Promise<{ sql: string; params: unknown[] } | null> {
	const config = spec.visibility;
	if (!config) return null;
	if (actor && (await actorAllows("capability", config.capability, actor))) {
		return { sql: config.sql, params: [] };
	}
	const policy: CollectionPolicy = spec.policy ?? {
		table: spec.table,
		read: "capability",
		publicRead: { sql: config.sql, capability: config.capability },
	};
	const publicRead = await resolvePublicRead(policy, actor);
	return publicRead ?? { sql: config.sql, params: [] };
}

/** Attach `expand` objects to rows using each relation's own visibility and display projection. */
export async function expandRows(
	rows: Record<string, unknown>[],
	expand: string,
	actor: { id: string; role: string } | null,
	staff: boolean,
): Promise<Record<string, unknown>[]> {
	const names = expand
		.split(",")
		.map((name) => name.trim())
		.filter((name): name is string => Boolean(name) && name in EXPANDABLE)
		.slice(0, MAX_EXPAND_NAMES);
	if (!names.length || !rows.length) return rows;

	const visibility = new Map<string, { sql: string; params: unknown[] } | null>();
	for (const name of names) {
		visibility.set(name, await expandVisibility(EXPANDABLE[name] as ExpandSpec, actor));
	}

	const idsByRelation = new Map<string, Set<string>>();
	for (const name of names) {
		const spec = EXPANDABLE[name] as ExpandSpec;
		const ids = new Set<string>();
		for (const row of rows) {
			const value = row[spec.column];
			if (typeof value === "string" && value) ids.add(value);
		}
		idsByRelation.set(name, ids);
	}

	const fetched = new Map<string, Map<string, Record<string, unknown>>>();
	for (const name of names) {
		const ids = idsByRelation.get(name) ?? new Set<string>();
		const scope = visibility.get(name);
		if (!ids.size || !scope) continue;
		const spec = EXPANDABLE[name] as ExpandSpec;
		const list = [...ids];
		const result = await query<Record<string, unknown>>(
			`SELECT * FROM "${spec.table}" WHERE "id" IN (${list.map(() => "?").join(", ")}) AND (${scope.sql})`,
			[...list, ...scope.params],
		);
		fetched.set(name, new Map(result.rows.map((row) => [String(row.id), row])));
	}

	return rows.map((row) => {
		const expandMap: Record<string, Record<string, unknown>> = {};
		for (const name of names) {
			const spec = EXPANDABLE[name] as ExpandSpec;
			const value = row[spec.column];
			if (typeof value !== "string" || !value) continue;
			const related = fetched.get(name)?.get(value);
			if (!related) continue;
			const summary = projectRelated(related, spec, staff);
			if (summary) expandMap[name] = summary;
		}
		return Object.keys(expandMap).length ? { ...row, expand: expandMap } : row;
	});
}

/** Quote a column or table identifier verified against an allow-list. */
export function safeIdentifier(name: string, allowed: ReadonlySet<string>): string {
	if (!allowed.has(name) || !/^[a-z_][a-z0-9_]*$/.test(name)) {
		throw new Error(`Refusing unknown identifier: ${JSON.stringify(name)}`);
	}
	return `"${name}"`;
}

/** Columns a reader may filter or sort by: restricted to their readable projection. */
export function readableColumns(
	columns: ReadonlySet<string>,
	projection: ReturnType<typeof resolveProjection>,
): ReadonlySet<string> {
	if (!projection.columns) return columns;
	return new Set([...columns].filter((column) => projection.columns?.has(column)));
}
