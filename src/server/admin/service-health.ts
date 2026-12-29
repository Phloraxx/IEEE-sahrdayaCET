import { query } from "@/lib/db.server";
import {
	hasCapability,
	type Actor,
} from "@/server/authz/capabilities";
import { loadAssignments } from "@/server/workspace/service";
import { fail } from "@/server/http/errors";
import { integrationReport } from "@/server/integrations.server";
import { paymentHealth } from "@/server/jobs/scheduler.server";
import { latestBackupMs } from "@/server/jobs/backup";
import { readinessReport } from "@/server/readiness.server";
import { num } from "./service-shared";

/** One row of `dataHealth`'s UNION ALL count query. */
interface TableCountRow {
	table_name: string;
	count: number;
}

/** A single data-health finding, rendered as one row of the triage list. */
export interface DataHealthIssue {
	id: string;
	severity: "critical" | "warning";
	category: string;
	title: string;
	detail: string;
	/** How many/what records are affected, in operator terms. */
	affected?: string;
	/** The safe next step (and where it is done) — this page itself is read-only. */
	remediation?: string;
	href?: string;
}

/** Read one table's count out of the UNION ALL result, defaulting to 0. */
function tableCount(rows: readonly TableCountRow[], table: string): number {
	return num(rows.find((row) => row.table_name === table)?.count);
}

// ---------------------------------------------------------------------------
// Data health
// ---------------------------------------------------------------------------

export async function dataHealth(actor: Actor) {
	const assignments = await loadAssignments(actor.id);
	if (!hasCapability(actor, "reports.view", {}, assignments)) {
		fail(403, "FORBIDDEN", "You cannot view data health");
	}

	const counts = await query<{ table_name: string; count: number }>(
		`SELECT 'users' AS table_name, COUNT(*) AS count FROM users
		 UNION ALL SELECT 'events', COUNT(*) FROM events
		 UNION ALL SELECT 'registrations', COUNT(*) FROM registrations
		 UNION ALL SELECT 'societies', COUNT(*) FROM societies
		 UNION ALL SELECT 'organization_assignments', COUNT(*) FROM organization_assignments
		 UNION ALL SELECT 'payment_attempts', COUNT(*) FROM payment_attempts
		 UNION ALL SELECT 'admin_audit_log', COUNT(*) FROM admin_audit_log`,
	);

	const integrity = await query<{ integrity_check: string }>("PRAGMA integrity_check");
	const fk = await query<{ table: string; rowid: number; parent: string }>("PRAGMA foreign_key_check");

	const orphanTickets = await query<{ count: number }>(
		`SELECT COUNT(*) AS count FROM registrations
		  WHERE payment_status = 'paid' AND (ticket_id IS NULL OR ticket_id = '')`,
	);

	const integrityResult = integrity.rows[0]?.integrity_check ?? "unknown";
	const foreignKeyViolations = fk.rows.length;
	const paidWithoutTicket = num(orphanTickets.rows[0]?.count);

	// The page renders a triage list, not a wall of counts: each check below is
	// projected as an issue so the operator sees what is wrong and where to go.
	// A clean database yields an empty list, which the page shows as "No
	// inconsistencies found".
	const issues: DataHealthIssue[] = [];

	if (integrityResult !== "ok") {
		issues.push({
			id: "integrity",
			severity: "critical",
			category: "database",
			title: "Database integrity check failed",
			detail: `PRAGMA integrity_check returned ${JSON.stringify(integrityResult)}. Back up before writing anything further.`,
			affected: "The whole database file",
			remediation:
				"Stop making changes, take a verified backup first (scripts/ieee-backup-export.sh), then restore from the newest verified copy. Never rebuild the live database in place.",
		});
	}

	if (foreignKeyViolations > 0) {
		issues.push({
			id: "foreign-keys",
			severity: "critical",
			category: "database",
			title: `${foreignKeyViolations} orphaned foreign-key ${foreignKeyViolations === 1 ? "row" : "rows"}`,
			detail: "Rows reference a parent that no longer exists. They will not appear in joined views.",
			affected: `${foreignKeyViolations} row${foreignKeyViolations === 1 ? "" : "s"}`,
			remediation:
				"Identify the parent-missing rows before touching anything; restore the missing parents from backup where possible. There is deliberately no delete button for this on the read-only Technical page.",
		});
	}

	if (paidWithoutTicket > 0) {
		issues.push({
			id: "paid-without-ticket",
			severity: "warning",
			category: "payments",
			title: `${paidWithoutTicket} paid ${paidWithoutTicket === 1 ? "registration has" : "registrations have"} no ticket`,
			detail: "The payment is recorded but no ticket id was issued, so the attendee cannot be checked in.",
			affected: `${paidWithoutTicket} registration${paidWithoutTicket === 1 ? "" : "s"}`,
			remediation:
				"Open the paid registrations via the link on this finding, confirm the payment evidence in the registration detail, and re-queue the ticket from there. Do not mark them checked in manually.",
			href: "/admin/events/registrations?payment=paid",
		});
	}

	// Deployment health belongs on this page because it is the triage surface an
	// operator already opens: a database that stopped answering, a backup that is
	// past its cadence, or a PayGate endpoint that refuses initiation for want of
	// `PAYGATE_SANDBOX=true` are all "something is wrong with this environment".
	//
	// A stale backup or a paused runner is reported here as a warning, not as a
	// readiness failure: it must not take the site out of rotation, and this page
	// is where an operator fixes it. `/healthz` carries the same check names
	// without the reasons.
	//
	// The readiness view here evaluates what it can without the job runner. The
	// scheduler's liveness is the web process's own healthcheck, and judging it
	// from inside the same process would be circular; the watchdog reads it from
	// outside.
	const readiness = await readinessReport({
		probeDatabase: async () => {
			await query("SELECT 1 AS ok");
		},
		lastTickMs: () => 0,
		lastError: () => "",
		expectJobs: false,
		paymentIssue: paymentHealth,
		latestBackupMs,
	});
	for (const check of readiness.checks) {
		if (check.status === "ok") continue;
		// "This build has no tree" is a deploy-gate fact (CD refuses to certify
		// it), not an operational problem for whoever is reading this page. It is
		// shown in the identity section, not as a triage row.
		if (check.name === "identity") continue;
		const deploymentCritical = check.role === "readiness";
		const readinessRemediation: Record<string, string> = {
			database: "Check the app container and its SQLite volume on the host first; /healthz mirrors this failure as 503.",
			schema: "Deploy the matching build (schema is upgraded in place at boot) — do not hand-edit the live database.",
			jobs: "Inspect the job runner/watchdog on the host; mail and reconciliation jobs are paused until it ticks again.",
			payments: "Open Finance exceptions and registration details to reconcile the affected payments from provider evidence.",
			backups: "Run scripts/ieee-backup-export.sh on the host and confirm the offsite verification marker is fresh.",
			identity: "This is a deploy-gate fact, not an operational fix — redeploy a numbered build.",
		};
		const readinessAffected: Record<string, string> = {
			database: "All reads and writes",
			schema: "All records (boot refuses to serve a mismatched shape)",
			jobs: "Mail, reconciliation and scheduled jobs",
			payments: "Unreconciled payment attempts",
			backups: "Recovery point freshness",
			identity: "Release identification only",
		};
		issues.push({
			id: `readiness-${check.name}`,
			severity: deploymentCritical ? "critical" : "warning",
			category: "deployment",
			title:
				check.name === "database"
					? "The database is not answering"
					: check.name === "schema"
						? "The database schema is behind this build"
						: check.name === "jobs"
							? "The job runner has stopped"
							: check.name === "payments"
								? "Payment reconciliation needs attention"
								: check.name === "backups"
									? "Backups are past their cadence"
									: "This build cannot be matched to a release",
			detail: deploymentCritical
				? `${check.detail}. /healthz is reporting 503 for this deployment.`
				: `${check.detail}. The site is still serving; this needs attention but does not take it offline.`,
			affected: readinessAffected[check.name] ?? check.name,
			remediation: readinessRemediation[check.name] ?? "Follow the check detail above on the host / in Finance.",
		});
	}
	for (const integration of integrationReport()) {
		if (integration.status !== "blocked") continue;
		issues.push({
			id: `integration-${integration.name}`,
			severity: "warning",
			category: "integrations",
			title:
				integration.name === "paygate"
					? "The UPI gateway is configured but refused"
					: "Mail is configured but refused",
			detail: integration.reason.replace(/paygate/gi, "gateway"),
			affected: integration.name === "paygate" ? "New paid registrations" : "Outgoing mail (tickets, receipts)",
			remediation:
				integration.name === "paygate"
					? "Fix the payment gateway configuration named in the reason (environment-level, on the host) and re-run these checks — paid initiation fails closed until then."
					: "Fix the mail configuration named in the reason (environment-level, on the host) and re-run these checks — queued mail keeps its backoff meanwhile.",
		});
	}

	// Severity-ordered triage: critical findings always lead the page.
	issues.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "critical" ? -1 : 1));

	return {
		// camelCase keys for the client type; the raw table names are not a stable
		// contract and the page labels them itself.
		counts: {
			users: tableCount(counts.rows, "users"),
			events: tableCount(counts.rows, "events"),
			registrations: tableCount(counts.rows, "registrations"),
			societies: tableCount(counts.rows, "societies"),
			organizationAssignments: tableCount(counts.rows, "organization_assignments"),
			paymentAttempts: tableCount(counts.rows, "payment_attempts"),
			auditLogEntries: tableCount(counts.rows, "admin_audit_log"),
		},
		integrity: integrityResult,
		foreignKeyViolations,
		paidWithoutTicket,
		issues,
		checkedAt: new Date().toISOString(),
	};
}

