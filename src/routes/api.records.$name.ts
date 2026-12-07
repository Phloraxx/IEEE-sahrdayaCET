/**
 * `GET /api/records/:name` — read-only generic collection query endpoint.
 *
 * Writes were moved to explicit typed admin command endpoints (`/api/admin/*`).
 * Every read is deny-by-default twice over: the WHERE clause decides which rows,
 * and the projection decides which columns.
 */

import type { LoaderFunctionArgs } from "react-router";
import { getSessionUser } from "@/server/auth/session.server";
import { query } from "@/lib/db.server";
import { expandRows, readableColumns } from "@/server/records/expands";
import {
	COLLECTION_POLICIES,
	actorAllows,
	actorReadScope,
	hasFullVisibility,
	projectRow,
	resolveProjection,
	resolvePublicRead,
	tableColumns,
	translateFilter,
	translateSort,
} from "@/server/records/policy";
import { json, methodNotAllowed } from "@/server/http/api";

function badRequest(message: string, code = "INVALID_QUERY"): Response {
	return json({ error: message, code }, 400);
}

export async function loader({ request, params }: LoaderFunctionArgs) {
	const name = params.name ?? "";
	const policy = COLLECTION_POLICIES[name];
	if (!policy) return json({ error: "Unknown collection" }, 404);

	const context = await getSessionUser(request);
	const actor = context ? { id: context.user.id, role: context.user.role } : null;

	let scoped: { sql: string; params: unknown[] } | null = null;
	if (!(await actorAllows(policy.read, policy.readCapability, actor))) {
		if (policy.scopedRead && actor) {
			const scope = await actorReadScope(actor, policy.scopedRead.capability);
			if (scope) scoped = policy.scopedRead.predicate(scope);
		}
		if (!scoped) return json({ error: "Not authorized" }, actor ? 403 : 401);
	}

	const url = new URL(request.url);
	const columns = await tableColumns(policy.table);
	const staff = await hasFullVisibility(policy, actor);
	const projection = resolveProjection(policy, staff);
	const readable = readableColumns(columns, projection);

	const where: string[] = [];
	const bindings: unknown[] = [];

	if (policy.readPredicate) where.push(`(${policy.readPredicate})`);
	const publicRead = await resolvePublicRead(policy, actor);
	if (publicRead) {
		where.push(publicRead.sql);
		bindings.push(...publicRead.params);
	}
	if (scoped) {
		where.push(`(${scoped.sql})`);
		bindings.push(...scoped.params);
	}
	if (policy.read === "self" && policy.ownerColumn) {
		where.push(`"${policy.ownerColumn}" = ?`);
		bindings.push(actor?.id ?? "");
	}

	const filter = url.searchParams.get("filter");
	if (filter) {
		try {
			const translated = translateFilter(filter, readable, policy.aliases);
			where.push(`(${translated.sql})`);
			bindings.push(...translated.params);
		} catch (error) {
			return badRequest((error as Error).message);
		}
	}

	let orderBy = "";
	const sort = url.searchParams.get("sort");
	if (sort) {
		try {
			orderBy = translateSort(sort, readable, policy.aliases);
		} catch (error) {
			return badRequest((error as Error).message);
		}
	}

	const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
	const perPage = Math.min(500, Math.max(1, Number(url.searchParams.get("perPage") ?? 30) || 30));
	const skipTotal = url.searchParams.get("skipTotal") === "1";

	const whereSql = where.length ? ` WHERE ${where.join(" AND ")}` : "";
	const totalItems = skipTotal
		? -1
		: (
				await query<{ count: number }>(
					`SELECT COUNT(*) AS count FROM "${policy.table}"${whereSql}`,
					bindings,
				)
			).rows[0]?.count ?? 0;

	const rows = await query<Record<string, unknown>>(
		`SELECT * FROM "${policy.table}"${whereSql}${orderBy} LIMIT ? OFFSET ?`,
		[...bindings, perPage, (page - 1) * perPage],
	);

	const expand = url.searchParams.get("expand") ?? "";
	const expanded = expand ? await expandRows(rows.rows, expand, actor, staff) : rows.rows;

	const items = expanded.map((row) => {
		const related = (row.expand ?? null) as Record<string, Record<string, unknown>> | null;
		return projectRow(row, projection, related);
	});

	return json({
		page,
		perPage,
		totalItems,
		totalPages: totalItems < 0 ? -1 : Math.ceil(totalItems / perPage),
		items,
	});
}

export function action() {
	return methodNotAllowed();
}
