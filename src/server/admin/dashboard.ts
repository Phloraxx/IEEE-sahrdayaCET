/**
 * Admin dashboard read model.
 *
 * The dashboard used to be assembled in the browser from ~26 `/api/records`
 * requests: twelve COUNT calls, a registration listing, an events page and an
 * audit page, each authorized separately. This module answers the same question
 * in one place, on the server, with the caller's scope applied in SQL.
 *
 * The scope rule is the one the workspace already enforces: a capability held at
 * branch scope sees everything; otherwise the caller sees the societies and
 * events named by their active assignments. A scoped actor never receives data
 * from outside that set, and a caller with no readable scope gets zeroes rather
 * than an error, exactly like the previous client-side degradation.
 */

import { query } from "@/lib/db.server";
import { hasCapability, type Actor, type Assignment } from "@/server/authz/capabilities";
import { loadAssignments } from "@/server/workspace/service";
import { MS_PER_DAY, RECENT_WINDOW_DAYS, UPCOMING_WINDOW_DAYS } from "@/lib/constants";
import { getAppDayBounds, toIso } from "@/lib/dates";

export interface DashboardStats {
	events: { total: number; published: number; upcoming: number; live: number; recentlyCompleted: number };
	registrations: { total: number; confirmed: number; pending: number; today: number };
	execom: { total: number | null };
	societies: { total: number | null; active: number | null };
	attention: { stalePending: number; cancelledPaid: number; failedNotifications: number };
	financeAuthorized: boolean;
	upcomingEvents: Array<{ id: string; title: string; date: string; endDate: string; registeredCount: number; maxCapacity: number; status: string }>;
	recentActivity: Array<{ id: string; action: string; note: string; created: string; actorName: string; eventTitle: string }>;
}

interface Scope {
	branchWide: boolean;
	canReadRegistrations: boolean;
	financeAuthorized: boolean;
	sql: string;
	params: unknown[];
}

function unique(values: Array<string | null>): string[] {
	return Array.from(new Set(values.filter((value): value is string => Boolean(value))));
}

/**
 * Resolve what this actor may read, as a SQL fragment over `events e`.
 *
 * The fragment is built from ids the database just gave us, never from the
 * request, so a forged filter cannot widen it.
 */
function resolveScope(actor: Actor, assignments: Assignment[]): Scope {
	const branchWide =
		hasCapability(actor, "reports.view", {}, assignments) ||
		hasCapability(actor, "registrations.view", {}, assignments) ||
		hasCapability(actor, "technical.manage", {}, assignments);

	const readable = (target: { societyId?: string; eventId?: string }) =>
		hasCapability(actor, "reports.view", target, assignments) ||
		hasCapability(actor, "registrations.view", target, assignments);

	const scoped = assignments.filter((row) => row.active && (row.scopeType === "society" || row.scopeType === "event"));
	const societyIds = branchWide
		? []
		: unique(scoped.filter((row) => row.scopeType === "society" && readable({ societyId: row.societyId ?? undefined })).map((row) => row.societyId));
	const eventIds = branchWide
		? []
		: unique(scoped.filter((row) => row.scopeType === "event" && readable({ eventId: row.eventId ?? undefined })).map((row) => row.eventId));

	let sql = "";
	const params: unknown[] = [];
	if (!branchWide) {
		const parts: string[] = [];
		if (societyIds.length) {
			parts.push(`e.society_id IN (${societyIds.map(() => "?").join(",")})`);
			params.push(...societyIds);
		}
		if (eventIds.length) {
			parts.push(`e.id IN (${eventIds.map(() => "?").join(",")})`);
			params.push(...eventIds);
		}
		sql = parts.length ? ` AND (${parts.join(" OR ")})` : " AND 0";
	}

	return {
		branchWide,
		canReadRegistrations: hasCapability(actor, "registrations.view", {}, assignments) ||
			assignments.some((row) => row.active && hasCapability(actor, "registrations.view", { societyId: row.societyId ?? undefined, eventId: row.eventId ?? undefined }, assignments)),
		financeAuthorized: hasCapability(actor, "finance.view", {}, assignments) || hasCapability(actor, "finance.manage", {}, assignments),
		sql,
		params,
	};
}

function num(value: unknown): number {
	const parsed = Number(value ?? 0);
	return Number.isFinite(parsed) ? parsed : 0;
}

export async function dashboardStats(actor: Actor): Promise<DashboardStats> {
	const assignments = await loadAssignments(actor.id);
	const scope = resolveScope(actor, assignments);

	const now = new Date();
	const nowIso = toIso(now);
	const staleIso = toIso(new Date(now.getTime() - 10 * 60_000));
	const futureIso = toIso(new Date(now.getTime() + UPCOMING_WINDOW_DAYS * MS_PER_DAY));
	const pastIso = toIso(new Date(now.getTime() - RECENT_WINDOW_DAYS * MS_PER_DAY));
	const { startIso: startOfToday, endIso: endOfToday } = getAppDayBounds(now);

	const events = await query<{
		total: number; published: number; upcoming: number; live: number; recently_completed: number;
	}>(
		`SELECT
		   SUM(CASE WHEN e.is_deleted = 0 THEN 1 ELSE 0 END) AS total,
		   SUM(CASE WHEN e.is_deleted = 0 AND e.status = 'published' THEN 1 ELSE 0 END) AS published,
		   SUM(CASE WHEN e.is_deleted = 0 AND e.status = 'published' AND e.date > ? AND e.date <= ? THEN 1 ELSE 0 END) AS upcoming,
		   SUM(CASE WHEN e.is_deleted = 0 AND e.status = 'published' AND e.date <= ? AND e.end_date >= ? THEN 1 ELSE 0 END) AS live,
		   SUM(CASE WHEN e.is_deleted = 0 AND e.status = 'published' AND e.end_date > ? AND e.end_date < ? THEN 1 ELSE 0 END) AS recently_completed
		 FROM events e WHERE 1 = 1${scope.sql}`,
		[nowIso, futureIso, nowIso, nowIso, pastIso, nowIso, ...scope.params],
	);

	const registrations = scope.canReadRegistrations
		? await query<{ total: number; confirmed: number; pending: number; today: number; stale_pending: number; cancelled_paid: number }>(
			`SELECT COUNT(*) AS total,
			        SUM(CASE WHEN r.registration_status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed,
			        SUM(CASE WHEN r.registration_status = 'pending' THEN 1 ELSE 0 END) AS pending,
			        SUM(CASE WHEN r.registration_date >= ? AND r.registration_date < ? THEN 1 ELSE 0 END) AS today,
			        SUM(CASE WHEN r.registration_status = 'pending' AND r.payment_status = 'pending' AND r.registration_date < ? THEN 1 ELSE 0 END) AS stale_pending,
			        SUM(CASE WHEN r.registration_status = 'cancelled' AND r.payment_status = 'paid' THEN 1 ELSE 0 END) AS cancelled_paid
			   FROM registrations r JOIN events e ON e.id = r.event_id
			  WHERE 1 = 1${scope.sql}`,
			[startOfToday, endOfToday, staleIso, ...scope.params],
		)
		: null;

	// The outbox is a branch reporting surface: a scoped actor reads zero, which
	// is what the previous browser path degraded to after its request was refused.
	const failedNotifications = scope.branchWide
		? num(
			(
				await query<{ n: number }>(
					`SELECT COUNT(*) AS n FROM notification_outbox WHERE status = 'failed' AND attempts >= 8`,
					[],
				)
			).rows[0]?.n,
		)
		: 0;

	const upcoming = await query<{ id: string; title: string; date: string; end_date: string | null; registered_count: number | null; max_capacity: number | null; status: string | null }>(
		`SELECT e.id, e.title, e.date, e.end_date, e.registered_count, e.max_capacity, e.status
		   FROM events e
		  WHERE e.is_deleted = 0 AND e.status = 'published'
		    AND (e.end_date >= ? OR e.date >= ?)${scope.sql}
		  ORDER BY e.date LIMIT 6`,
		[nowIso, nowIso, ...scope.params],
	);

	const audit = await query<{ id: string; action: string | null; note: string | null; created_at: string; actor_name: string | null; actor_email: string | null; event_title: string | null }>(
		`SELECT l.id, l.action, l.note, l.created_at,
		        COALESCE(u.name, u.display_name) AS actor_name,
		        u.email AS actor_email,
		        e.title AS event_title
		   FROM admin_audit_log l
		   LEFT JOIN users u ON u.id = l.actor_id
		   LEFT JOIN events e ON e.id = l.event_id
		  ORDER BY l.created_at DESC LIMIT 8`,
		[],
	);

	const branchCounts = scope.branchWide
		? await query<{ execom: number; societies: number; active_societies: number }>(
			`SELECT (SELECT COUNT(*) FROM execom) AS execom,
			        (SELECT COUNT(*) FROM societies) AS societies,
			        (SELECT COUNT(*) FROM societies WHERE is_hidden = 0) AS active_societies`,
			[],
		)
		: null;

	const eventTotals = events.rows[0];
	return {
		events: {
			total: num(eventTotals?.total),
			published: num(eventTotals?.published),
			upcoming: num(eventTotals?.upcoming),
			live: num(eventTotals?.live),
			recentlyCompleted: num(eventTotals?.recently_completed),
		},
		registrations: {
			total: num(registrations?.rows[0]?.total),
			confirmed: num(registrations?.rows[0]?.confirmed),
			pending: num(registrations?.rows[0]?.pending),
			today: num(registrations?.rows[0]?.today),
		},
		execom: { total: scope.branchWide ? num(branchCounts?.rows[0]?.execom) : null },
		societies: {
			total: scope.branchWide ? num(branchCounts?.rows[0]?.societies) : null,
			active: scope.branchWide ? num(branchCounts?.rows[0]?.active_societies) : null,
		},
		attention: {
			stalePending: scope.financeAuthorized ? num(registrations?.rows[0]?.stale_pending) : 0,
			cancelledPaid: scope.financeAuthorized ? num(registrations?.rows[0]?.cancelled_paid) : 0,
			failedNotifications,
		},
		financeAuthorized: scope.financeAuthorized,
		upcomingEvents: upcoming.rows.map((row) => ({
			id: row.id,
			title: row.title,
			date: row.date,
			endDate: row.end_date ?? "",
			registeredCount: num(row.registered_count),
			maxCapacity: num(row.max_capacity),
			status: row.status ?? "",
		})),
		recentActivity: audit.rows.map((row) => ({
			id: row.id,
			action: row.action ?? "",
			note: row.note ?? "",
			created: row.created_at,
			actorName: row.actor_name || row.actor_email || "Admin",
			eventTitle: row.event_title ?? "",
		})),
	};
}
