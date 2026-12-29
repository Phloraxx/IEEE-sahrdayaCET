/**
 * Certificate registry.
 *
 * Ported from `certificate-registry.pb.js` (10 LOC) and
 * `certificate-registry-helpers.js` (308 LOC).
 *
 * A cross-event list of issued credentials, scoped by the events the actor can
 * actually see. The scoping happens in SQL (`event_id IN (...)`), not by
 * filtering afterwards, so a page cannot leak a row it should not have counted.
 */

import { query } from "@/lib/db.server";
import { hasCapability, hasEventCapability, type Actor } from "@/server/authz/capabilities";
import { loadAssignments } from "@/server/workspace/service";
import { accessibleEventIds } from "@/server/admin/service";
import { certificateVerificationUrl } from "@/server/certificates/render.server";

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
	const parsed = Number(value);
	if (!Number.isFinite(parsed)) return fallback;
	return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

/** One credential row, typed once for the registry page and its export. */
export interface CertificateRegistryRow {
	id: string;
	eventId: string;
	eventTitle: string;
	registrationId: string;
	volunteerId: string | null;
	batchId: string;
	templateId: string;
	certificateType: string;
	credentialId: string;
	recipientName: string;
	recipientEmail: string;
	issuedAt: string;
	status: string;
	revokedAt: string;
	revocationReason: string;
	supersedesId: string;
	supersededById: string;
	deliveryStatus: string;
	deliveryAttempts: number;
	deliveryError: string;
	verificationUrl: string;
	issuerName: string;
	attempts: number;
	sentAt: string;
	lastError: string;
}

export interface RegistryQuery {
	eventId?: string;
	status?: string;
	certificateType?: string;
	search?: string;
	delivery?: string;
	page?: number;
	perPage?: number;
}

const emptySummary=()=>({total:0,active:0,revoked:0,superseded:0,accepted:0,failed:0,missingEmail:0});
export async function registry(actor: Actor, input: RegistryQuery) {
	// A branch-level view sees every event; otherwise only the events where an
	// assignment grants certificates.view.
	const assignments = await loadAssignments(actor.id);
	const branchWide = hasCapability(actor, "certificates.view", {}, assignments);

	let allowed: string[] | null = null;
	if (!branchWide) {
		allowed = await accessibleEventIds(actor, "certificates.view");
		if (allowed === null) allowed = null;
	}

	// A specific event must be one the actor can see.
	if (input.eventId && input.eventId!=="all") {
		if (allowed !== null && !allowed.includes(input.eventId)) {
			return { forbidden: true };
		}
		const event = await query<{ id: string; society_id: string | null }>(
			`SELECT id, society_id FROM events WHERE id = ?`,
			[input.eventId],
		);
		const scope = event.rows[0];
		if (!scope) return { forbidden: true };
		const canSee = branchWide || hasEventCapability(actor, "certificates.view", { id: scope.id, societyId: scope.society_id }, assignments);
		if (!canSee) return { forbidden: true };
	} else if (allowed !== null && allowed.length === 0) {
		return {
			certificates: [],
			total: 0,
			page: 1,
			perPage: 25,
			hasMore: false,
			summary: emptySummary(),
			events: [],
		};
	}

	const page = clampInt(input.page, 1, 1, 100_000);
	const perPage = clampInt(input.perPage, 25, 1, 100);

	const where: string[] = [];
	const params: unknown[] = [];

	if (input.eventId && input.eventId!=="all") {
		where.push("c.event_id = ?");
		params.push(input.eventId);
	} else if (allowed !== null) {
		where.push(`c.event_id IN (${allowed.map(() => "?").join(", ")})`);
		params.push(...allowed);
	}

	// The page sends its "no filter" sentinel as the literal string `all`; an
	// equality filter on that value matched nothing, so the registry showed zero
	// credentials until every dropdown was touched.
	if (input.status && input.status !== "all") {
		where.push("c.status = ?");
		params.push(input.status);
	}
	if (input.certificateType && input.certificateType !== "all") {
		where.push("c.certificate_type = ?");
		params.push(input.certificateType);
	}
	if (input.search) {
		where.push(
			"(instr(lower(c.recipient_name_snapshot), lower(?)) > 0 OR instr(lower(c.credential_id), lower(?)) > 0 OR instr(lower(c.recipient_email_snapshot), lower(?)) > 0 OR instr(lower(coalesce(e.title,c.event_title_snapshot)),lower(?))>0)",
		);
		params.push(input.search,input.search,input.search,input.search);
	}
 // Resolve the most recent delivery before applying filters. Summary counts
 // honour search, event and status filters but let users switch mail states.
 const state=`CASE WHEN o.status='sent' THEN 'accepted' WHEN o.status IS NOT NULL THEN o.status
   WHEN c.status <> 'active' THEN 'not_active'
   WHEN trim(coalesce(c.recipient_email_snapshot,''))='' THEN 'missing_email'
   ELSE 'not_queued' END`;
 const base=`FROM certificates c LEFT JOIN events e ON e.id=c.event_id
   LEFT JOIN (SELECT *,row_number() OVER (PARTITION BY certificate_id ORDER BY updated_at DESC,id DESC) AS latest
     FROM notification_outbox WHERE certificate_id IS NOT NULL) o ON o.certificate_id=c.id AND o.latest=1
   ${where.length ? ` WHERE ${where.join(' AND ')}` : ' WHERE 1=1'}`;
 const filter = input.delivery==='sent'?'accepted':input.delivery==='queued'?'pending':input.delivery;
 const filtered = filter && filter!=='all';
 const summaryRows=await query<{status:string;delivery:string;count:number}>(
   `SELECT c.status,${state} AS delivery,COUNT(*) AS count ${base} GROUP BY c.status,delivery`,params);
 const summary=emptySummary(); let totalCount=0;
 for (const row of summaryRows.rows){
   summary.total+=row.count;
   if(row.delivery==='failed')summary.failed+=row.count;
   if(row.delivery==='accepted')summary.accepted+=row.count;
   if(row.delivery==='missing_email')summary.missingEmail+=row.count;
   if(filtered && filter!==row.delivery)continue;
   totalCount+=row.count;
   if(row.status==='active'||row.status==='revoked'||row.status==='superseded')summary[row.status]+=row.count;
 }
 if(filtered)params.push(filter);
	const rows = await query<Record<string, unknown>>(
		`SELECT c.id, c.event_id, c.registration_id, c.volunteer_id, c.batch_id, c.template_id,
		        c.certificate_type, c.credential_id, c.verification_token, c.issuer_name_snapshot,
		        c.recipient_name_snapshot, c.recipient_email_snapshot, c.event_title_snapshot, c.issued_at,
		        c.status, c.revoked_at, c.revocation_reason, c.supersedes, c.superseded_by,
		        e.title AS event_title,
            ${state} AS delivery_status,o.attempts AS delivery_attempts,o.sent_at AS delivery_sent_at,
            o.last_error AS delivery_error
            ${base} ${filtered?`AND (${state})=?`:''}
		  ORDER BY c.issued_at DESC, c.credential_id DESC
		  LIMIT ? OFFSET ?`,
		[...params, perPage, (page - 1) * perPage],
	);

	const eventRows = await query<{ id: string; title: string | null }>(
		`SELECT DISTINCT e.id, e.title FROM certificates c JOIN events e ON e.id = c.event_id
		 ${allowed !== null ? `WHERE c.event_id IN (${allowed.map(() => "?").join(", ")})` : ""}
		 ORDER BY e.title`,
		allowed ?? [],
	);



	return {
		certificates: rows.rows.map((row): CertificateRegistryRow => ({
			id: String(row.id),
			eventId: String(row.event_id ?? ""),
			eventTitle: String(row.event_title ?? row.event_title_snapshot ?? ""),
			registrationId: String(row.registration_id ?? ""),
			volunteerId: row.volunteer_id ? String(row.volunteer_id) : null,
			batchId: String(row.batch_id ?? ""),
			templateId: String(row.template_id ?? ""),
			certificateType: String(row.certificate_type ?? ""),
			credentialId: String(row.credential_id ?? ""),
			recipientName: String(row.recipient_name_snapshot ?? ""),
			recipientEmail: String(row.recipient_email_snapshot ?? ""),
			issuedAt: String(row.issued_at ?? ""),
			status: String(row.status ?? "active"),
			revokedAt: String(row.revoked_at ?? ""),
			revocationReason: String(row.revocation_reason ?? ""),
			supersedesId: String(row.supersedes ?? ""),
			supersededById: String(row.superseded_by ?? ""),
			deliveryStatus: String(row.delivery_status ?? "not_queued"),
			deliveryAttempts: Number(row.delivery_attempts ?? 0),
			deliveryError: String(row.delivery_error ?? ""),
			// The client renders a "Verify" action for every row. Without this the
			// anchor had no href and the registry offered no way to open a credential.
			verificationUrl: String(row.verification_token ?? "").length
				? certificateVerificationUrl(String(row.verification_token))
				: "",
			issuerName: String(row.issuer_name_snapshot ?? ""),
			attempts: Number(row.delivery_attempts ?? 0),
			sentAt:String(row.delivery_sent_at ?? ""),
			lastError: String(row.delivery_error ?? ""),
		})),
		total: totalCount,
		page,
		perPage,
		hasMore: (page - 1) * perPage + rows.rows.length < totalCount,
		summary,
		events: eventRows.rows.map((row) => ({ id: row.id, title: row.title ?? "" })),
	};
}
