/**
 * `GET /api/records/:name/:id` — read-only single collection record endpoint.
 *
 * Ownership and publication scoping are enforced in the SQL WHERE clause, and
 * column visibility follows `resolveProjection`. Writes live on explicit typed
 * `/api/admin/*` endpoints.
 */

import type { LoaderFunctionArgs } from "react-router";
import { getSessionUser } from "@/server/auth/session.server";
import { query } from "@/lib/db.server";
import { safeIdentifier } from "@/server/records/expands";
import {
	COLLECTION_POLICIES,
	actorAllows,
	hasFullVisibility,
	projectRow,
	resolveProjection,
	resolvePublicRead,
	type CollectionPolicy,
} from "@/server/records/policy";
import { json, methodNotAllowed } from "@/server/http/api";

const TABLES = new Set(Object.values(COLLECTION_POLICIES).map((entry) => entry.table));

function scopedWhere(
	policy: CollectionPolicy,
	actorId: string | null,
	publicRead: { sql: string; params: unknown[] } | null,
): { sql: string; params: unknown[] } {
	const parts = [`"id" = ?`];
	const params: unknown[] = [];
	if (policy.readPredicate) parts.push(`(${policy.readPredicate})`);
	if (publicRead) {
		parts.push(publicRead.sql);
		params.push(...publicRead.params);
	}
	if (policy.read === "self" && policy.ownerColumn) {
		parts.push(`"${policy.ownerColumn}" = ?`);
		params.push(actorId ?? "");
	}
	return { sql: parts.join(" AND "), params };
}

export async function loader({ request, params }: LoaderFunctionArgs) {
	const name = params.name ?? "";
	const id = params.id ?? "";
	const policy = COLLECTION_POLICIES[name];
	if (!policy) return json({ error: "Unknown collection" }, 404);

	const context = await getSessionUser(request);
	const actor = context ? { id: context.user.id, role: context.user.role } : null;
	if (!(await actorAllows(policy.read, policy.readCapability, actor))) {
		return json({ error: "Not authorized" }, actor ? 403 : 401);
	}

	const table = safeIdentifier(policy.table, TABLES);
	const publicRead = await resolvePublicRead(policy, actor);
	const scope = scopedWhere(policy, actor?.id ?? null, publicRead);
	const result = await query<Record<string, unknown>>(
		`SELECT * FROM ${table} WHERE ${scope.sql}`,
		[id, ...scope.params],
	);

	const row = result.rows[0];
	if (!row) return json({ error: "The requested resource wasn't found." }, 404);
	const projection = resolveProjection(policy, await hasFullVisibility(policy, actor));
	return json(projectRow(row, projection));
}

export function action() {
	return methodNotAllowed();
}
