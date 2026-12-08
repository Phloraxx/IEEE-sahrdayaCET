/**
 * Event closeout readiness.
 *
 * The closeout tab asks one question: may this event be archived without
 * hiding an unresolved obligation? The answer is derived here, from the
 * database, so the answer is the same whether the admin page or the archive
 * endpoint asks it.
 *
 * Two kinds of item, and the distinction is deliberate:
 *
 *   - a **blocker** is an unresolved state that would be hidden by archive:
 *     a registration awaiting a final decision, refund money in flight, a
 *     cancelled seat that still holds collected money, a waitlist offer that
 *     still promises a seat, or an attendance schedule that cannot be scored;
 *   - a **warning** is evidence worth reading but not a state to resolve:
 *     legacy check-in flags with no attendance record, draft templates, or a
 *     qualification that has not been locked.
 *
 * Archive readiness is `blockers.length === 0`. Warnings never block.
 */

import { query } from "@/lib/db.server";

export type CloseoutArea = "overview" | "attendees" | "attendance" | "payments";

export interface CloseoutIssue {
	code: string;
	label: string;
	count: number;
	area: CloseoutArea;
	/** True when resolving it needs a finance capability the caller may not hold. */
	restricted?: boolean;
}

export interface EventCloseoutSummary {
	applicable: boolean;
	readyToArchive: boolean;
	blockers: CloseoutIssue[];
	warnings: CloseoutIssue[];
	attendanceQualification: {
		locked: boolean;
		version: number;
		lockedAt: string;
		requiredSessionCount: number;
		sessionCount: number;
	};
	certificateProgress: {
		templateCount: number;
		publishedTemplateCount: number;
		issuedBatchCount: number;
		issuedCertificateCount: number;
		activeCertificateCount: number;
		emailEligibleCount: number;
		sentCount: number;
		failedCount: number;
		missingEmailCount: number;
	};
	metrics: {
		pendingRegistrations: number;
		unresolvedRefundRequests: number;
		paymentExceptions: number;
		activeWaitlist: number;
		attendanceSessions: number;
		attendanceCorrections: number;
		attendanceScheduleAnomalies: number;
	};
}

interface EventRow {
	status: string | null;
	is_deleted: number | null;
	attendance_qualification_locked: number | null;
	attendance_qualification_version: number | null;
	attendance_qualification_locked_at: string | null;
}

interface CountRow {
	n: number | null;
}

async function count(sql: string, params: unknown[]): Promise<number> {
	const result = await query<CountRow>(sql, params);
	return Number(result.rows[0]?.n ?? 0);
}

export async function buildEventCloseout(eventId: string): Promise<EventCloseoutSummary> {
	const [eventResult, sessionResult, pending, cancelledWithMoney, unresolvedRefunds, corrections, waiting, offered, templates, batches, certificates] =
		await Promise.all([
			query<EventRow>(
				`SELECT status, is_deleted, attendance_qualification_locked,
				        attendance_qualification_version, attendance_qualification_locked_at
				   FROM events WHERE id = ?`,
				[eventId],
			),
			query<{ sessions: number | null; required: number | null; anomalies: number | null }>(
				`SELECT COUNT(*) AS sessions,
				        SUM(CASE WHEN required_for_certificate = 1 THEN 1 ELSE 0 END) AS required,
				        SUM(CASE WHEN ends_at IS NOT NULL AND ends_at <= starts_at THEN 1 ELSE 0 END) AS anomalies
				   FROM event_sessions WHERE event_id = ?`,
				[eventId],
			),
			count(
				`SELECT COUNT(*) AS n FROM registrations WHERE event_id = ? AND registration_status = 'pending'`,
				[eventId],
			),
			count(
				`SELECT COUNT(*) AS n FROM registrations
				  WHERE event_id = ? AND registration_status = 'cancelled' AND payment_status = 'paid'`,
				[eventId],
			),
			count(
				`SELECT COUNT(*) AS n FROM payment_refunds r
				   JOIN payments p ON p.id = r.payment_id
				  WHERE p.event_id = ? AND r.status IN ('queued', 'submitted')`,
				[eventId],
			),
			count(
				`SELECT COUNT(*) AS n FROM attendance_records
				  WHERE event_id = ? AND (source = 'manual' OR type IN ('manual_add', 'manual_remove'))`,
				[eventId],
			),
			count(`SELECT COUNT(*) AS n FROM event_waitlist WHERE event_id = ? AND status = 'waiting'`, [eventId]),
			count(`SELECT COUNT(*) AS n FROM event_waitlist WHERE event_id = ? AND status = 'offered'`, [eventId]),
			query<{ total: number | null; published: number | null }>(
				`SELECT COUNT(*) AS total,
				        SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) AS published
				   FROM certificate_templates WHERE event_id = ?`,
				[eventId],
			),
			query<{
				issued_batches: number | null;
				email_eligible: number | null;
				sent: number | null;
				failed: number | null;
				missing_email: number | null;
			}>(
				`SELECT SUM(CASE WHEN status IN ('issued', 'sending', 'sent', 'partial_failure') THEN 1 ELSE 0 END) AS issued_batches,
				        SUM(email_eligible_count) AS email_eligible,
				        SUM(sent_count) AS sent,
				        SUM(failed_count) AS failed,
				        SUM(missing_email_count) AS missing_email
				   FROM certificate_batches WHERE event_id = ?`,
				[eventId],
			),
			query<{ total: number | null; active: number | null }>(
				`SELECT COUNT(*) AS total,
				        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active
				   FROM certificates WHERE event_id = ?`,
				[eventId],
			),
		]);

	const event = eventResult.rows[0];
	if (!event) {
		// Callers authorize before asking; a missing event is a programming error,
		// not a state to describe.
		return emptyCloseout(false);
	}

	const sessions = Number(sessionResult.rows[0]?.sessions ?? 0);
	const requiredSessionCount = Number(sessionResult.rows[0]?.required ?? 0);
	const scheduleAnomalies = Number(sessionResult.rows[0]?.anomalies ?? 0);
	const locked = Number(event.attendance_qualification_locked ?? 0) === 1;

	const templateCount = Number(templates.rows[0]?.total ?? 0);
	const publishedTemplateCount = Number(templates.rows[0]?.published ?? 0);
	const issuedBatchCount = Number(batches.rows[0]?.issued_batches ?? 0);
	const issuedCertificateCount = Number(certificates.rows[0]?.total ?? 0);
	const activeCertificateCount = Number(certificates.rows[0]?.active ?? 0);

	const blockers: CloseoutIssue[] = [];
	if (pending > 0) {
		blockers.push({
			code: "pending_registrations",
			label: "Pending registrations still need a final decision",
			count: pending,
			area: "attendees",
		});
	}
	if (unresolvedRefunds > 0) {
		blockers.push({
			code: "unresolved_refunds",
			label: "Refund requests are not settled",
			count: unresolvedRefunds,
			area: "payments",
			restricted: true,
		});
	}
	if (cancelledWithMoney > 0) {
		blockers.push({
			code: "cancelled_collected_money",
			label: "Cancelled registrations still hold collected money",
			count: cancelledWithMoney,
			area: "payments",
			restricted: true,
		});
	}
	if (offered > 0) {
		blockers.push({
			code: "open_waitlist_offers",
			label: "Waitlist offers still promise seats",
			count: offered,
			area: "attendees",
		});
	}
	if (scheduleAnomalies > 0) {
		blockers.push({
			code: "attendance_schedule",
			label: "Attendance sessions have an end before their start",
			count: scheduleAnomalies,
			area: "attendance",
		});
	}

	const warnings: CloseoutIssue[] = [];
	if (corrections > 0) {
		warnings.push({
			code: "attendance_corrections",
			label: "Attendance was corrected by hand",
			count: corrections,
			area: "attendance",
		});
	}
	if (sessions > 0 && !locked) {
		warnings.push({
			code: "attendance_qualification_unlocked",
			label: "Attendance qualification is not locked",
			count: sessions,
			area: "attendance",
		});
	}
	if (templateCount > 0 && publishedTemplateCount === 0) {
		warnings.push({
			code: "certificate_templates_draft",
			label: "Certificate templates are still drafts",
			count: templateCount,
			area: "overview",
		});
	}
	if (publishedTemplateCount > 0 && issuedBatchCount === 0) {
		warnings.push({
			code: "certificates_not_issued",
			label: "A published template has no issued batch",
			count: publishedTemplateCount,
			area: "overview",
		});
	}

	return {
		applicable: true,
		readyToArchive: blockers.length === 0,
		blockers,
		warnings,
		attendanceQualification: {
			locked,
			version: Number(event.attendance_qualification_version ?? 0),
			lockedAt: event.attendance_qualification_locked_at ?? "",
			requiredSessionCount,
			sessionCount: sessions,
		},
		certificateProgress: {
			templateCount,
			publishedTemplateCount,
			issuedBatchCount,
			issuedCertificateCount,
			activeCertificateCount,
			emailEligibleCount: Number(batches.rows[0]?.email_eligible ?? 0),
			sentCount: Number(batches.rows[0]?.sent ?? 0),
			failedCount: Number(batches.rows[0]?.failed ?? 0),
			missingEmailCount: Number(batches.rows[0]?.missing_email ?? 0),
		},
		metrics: {
			pendingRegistrations: pending,
			unresolvedRefundRequests: unresolvedRefunds,
			paymentExceptions: cancelledWithMoney,
			activeWaitlist: waiting + offered,
			attendanceSessions: sessions,
			attendanceCorrections: corrections,
			attendanceScheduleAnomalies: scheduleAnomalies,
		},
	};
}

function emptyCloseout(applicable: boolean): EventCloseoutSummary {
	return {
		applicable,
		readyToArchive: false,
		blockers: [],
		warnings: [],
		attendanceQualification: { locked: false, version: 0, lockedAt: "", requiredSessionCount: 0, sessionCount: 0 },
		certificateProgress: {
			templateCount: 0,
			publishedTemplateCount: 0,
			issuedBatchCount: 0,
			issuedCertificateCount: 0,
			activeCertificateCount: 0,
			emailEligibleCount: 0,
			sentCount: 0,
			failedCount: 0,
			missingEmailCount: 0,
		},
		metrics: {
			pendingRegistrations: 0,
			unresolvedRefundRequests: 0,
			paymentExceptions: 0,
			activeWaitlist: 0,
			attendanceSessions: 0,
			attendanceCorrections: 0,
			attendanceScheduleAnomalies: 0,
		},
	};
}
