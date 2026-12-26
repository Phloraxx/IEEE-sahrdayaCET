import { query, withTransaction } from "@/lib/db.server";
import { sessions } from "@/server/auth/identity.server";
import { audit } from "@/server/audit";
import { type Actor } from "@/server/authz/capabilities";
import { fail } from "@/server/http/errors";
import { num } from "./service-shared";

// ---------------------------------------------------------------------------
// User directory
// ---------------------------------------------------------------------------

export interface AdminUserFilters {
	q?: string;
	role?: string;
	page?: number;
	perPage?: number;
}

export interface AdminUserRow {
	id: string;
	name: string;
	email: string;
	updatedAt: string;
	canEditEmail: boolean;
	role: string;
	avatar: string;
	createdAt: string;
	registrationsCount: number;
}

/**
 * `GET /api/admin/users` — the branch user directory.
 *
 * This exists because `/api/records/users` is a **self** policy: it is
 * always filtered to the caller's own row, and an admin capability deliberately
 * does not widen it (see `collections/policy.ts` and the e2e test that pins
 * that behaviour). The admin page therefore needs its own route, the same way
 * registrations and payments have one.
 *
 * Admin-only by role, not capability — matching `changeUserRole` and the
 * sidebar gate in `workspace-permissions.ts`, which already restricts
 * `/admin/users` to `legacyRole === "admin"`.
 */
export async function listAdminUsers(
  actor: Actor,
  filters: AdminUserFilters = {},
) {
  if (actor.role !== "admin") {
    fail(403, "FORBIDDEN", "Only a branch administrator can list users");
  }

  const page = Math.max(1, filters.page ?? 1);
  const perPage = Math.min(100, Math.max(1, filters.perPage ?? 40));

  const where: string[] = [];
  const params: unknown[] = [];

  if (filters.q) {
    // `instr`, not `LIKE`: a search term containing `%` or `_` must not become
    // a wildcard. Same reasoning as `listRegistrations`.
    const term = filters.q.toLowerCase();
    where.push(
      "(instr(lower(COALESCE(NULLIF(u.display_name,''),u.name, '')), ?) > 0 OR instr(lower(COALESCE(u.email, '')), ?) > 0)",
    );
    params.push(term, term);
  }
  if (filters.role && filters.role !== "all") {
    where.push("u.role = ?");
    params.push(filters.role);
  }

  const whereSql = where.length ? ` WHERE ${where.join(" AND ")}` : "";

  const total =
    (
      await query<{ count: number }>(
        `SELECT COUNT(*) AS count FROM users u${whereSql}`,
        params,
      )
    ).rows[0]?.count ?? 0;

  const rows = await query<{
    id: string;
    name: string | null;
    email: string | null;
    role: string | null;
    avatar: string | null;
    created_at: string | null;
    updated_at: string;
    can_edit_email: number;
    registrations_count: number;
  }>(
    `SELECT u.id, COALESCE(NULLIF(u.display_name,''),u.name) name, u.email, u.role, u.avatar, u.created_at, u.updated_at,
        (u.google_sub IS NULL AND u.email_verified=0 AND u.role='user' AND NOT EXISTS (SELECT 1 FROM organization_assignments a WHERE a.user_id=u.id)) can_edit_email,
		        (SELECT COUNT(*) FROM registrations r WHERE r.user_id = u.id) AS registrations_count
		   FROM users u${whereSql}
		  ORDER BY name, u.email
		  LIMIT ? OFFSET ?`,
    [...params, perPage, (page - 1) * perPage],
  );

  return {
    users: rows.rows.map((row) => ({
      id: row.id,
      name: row.name ?? "",
      email: row.email ?? "",
      updatedAt:row.updated_at, canEditEmail:!!row.can_edit_email,
      role: row.role ?? "user",
      avatar: row.avatar ? `/files/users/${row.id}/${row.avatar}` : "",
      createdAt: row.created_at ?? "",
      registrationsCount: num(row.registrations_count),
    })),
    total: num(total),
    page,
    perPage,
    hasMore: page * perPage < num(total),
  };
}

// ---------------------------------------------------------------------------
// Role change
// ---------------------------------------------------------------------------

const ASSIGNABLE_ROLES = ["user", "execom", "admin"];

export async function changeUserRole(actor: Actor, userId: string, role: string) {
	if (actor.role !== "admin") {
		fail(403, "FORBIDDEN", "Only a branch administrator can change a user role");
	}
	if (!ASSIGNABLE_ROLES.includes(role)) {
		fail(400, "INVALID_ROLE", "Unknown role");
	}

	let result: { user: { id: string; role: string } } | null = null;

	await withTransaction(async () => {
		// Target, administrator count and mutation share one transaction. Read
		// outside it, two concurrent demotions both see two admins and both
		// commit, leaving the application with none.
		const target = await query<{ id: string; role: string | null; google_sub: string | null }>(
			`SELECT id, role, google_sub FROM users WHERE id = ?`,
			[userId],
		);
		const row = target.rows[0];
		if (!row) fail(404, "USER_NOT_FOUND", "User not found");

		if (role !== "user" && !row.google_sub) fail(409, "ACCOUNT_REQUIRED", "Ask this person to sign in before granting access");
		if (row.role === "admin" && role !== "admin") {
			const admins = await query<{ count: number }>(
				`SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`,
			);
			if ((admins.rows[0]?.count ?? 0) <= 1) {
				fail(409, "LAST_ADMIN", "Cannot remove the last branch administrator");
			}
		}

		await query(`UPDATE users SET role = ?, updated_at = ? WHERE id = ?`, [
			role,
			new Date().toISOString(),
			userId,
		]);
		if (row.role !== role) {
			// Demoting an account must not reactivate older, more powerful grants.
			if (role !== "admin") {
				const removed = await query<{id:string; event_id:string|null}>(
					`UPDATE organization_assignments SET active=0,updated_at=? WHERE user_id=? AND active=1 RETURNING id,event_id`, [new Date().toISOString(),userId]);
				for (const grant of removed.rows) await audit({actorId:actor.id, action:"access.assignment-deactivate", eventId:grant.event_id,
					entityType:"organization_assignment", entityId:grant.id, before:{active:true},after:{active:false},note:"Account role changed"});
			}
			await sessions.deleteForUser(userId);
		}
		await audit({
			actorId: actor.id,
			action: "access.role-change",
			entityType: "user",
			entityId: userId,
			before: { role: row.role },
			after: { role },
		});
		result = { user: { id: userId, role } };
	});

	return result ?? { user: { id: userId, role } };
}
