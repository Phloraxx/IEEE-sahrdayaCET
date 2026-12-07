import { query, withTransaction } from "@/lib/db.server";
import { audit } from "@/server/audit";
import type { Actor } from "@/server/authz/capabilities";
import { fail } from "@/server/http/errors";

const MEMBERSHIP_ACTION = "user.ieee-membership";
const MEMBERSHIP_FIELDS = new Set(["membershipId", "validThrough", "note", "decision", "revoke"]);

export async function verifiedMembership(userId: string): Promise<string> {
	if (!userId) return "";
	const record = await query<{ membership_id: string | null }>(
		`SELECT CASE WHEN json_extract(after, '$.validThrough') >= date('now')
		             THEN json_extract(after, '$.membershipId') END AS membership_id
		   FROM admin_audit_log
		  WHERE entity_type = 'user' AND entity_id = ? AND action = ? AND outcome = 'success'
		  ORDER BY rowid DESC LIMIT 1`,
		[userId, MEMBERSHIP_ACTION],
	);
	return record.rows[0]?.membership_id ?? "";
}

export async function setVerifiedMembership(actor: Actor, userId: string, input: Record<string, unknown>) {
	if (actor.role !== "admin") fail(403, "FORBIDDEN", "Administrator access is required");

	for (const key of Object.keys(input)) {
		if (!MEMBERSHIP_FIELDS.has(key)) fail(400, "UNKNOWN_FIELD", `${key} is not a recognised field`);
	}

	// `decision` is the typed form. `revoke` remains accepted only as a real
	// boolean: a string "true" used to fall through to *grant* a discount.
	let decision: "verify" | "revoke" | "" = "";
	if (input.decision !== undefined) {
		if (input.decision !== "verify" && input.decision !== "revoke") {
			fail(400, "INVALID_DECISION", "decision must be verify or revoke");
		}
		decision = input.decision;
	}
	if (input.revoke !== undefined) {
		if (typeof input.revoke !== "boolean") {
			fail(400, "INVALID_DECISION", "revoke must be a boolean");
		}
		const fromBoolean: "verify" | "revoke" = input.revoke ? "revoke" : "verify";
		if (decision && decision !== fromBoolean) {
			fail(400, "CONFLICTING_FIELDS", "decision and revoke disagree");
		}
		decision = fromBoolean;
	}
	if (!decision) fail(400, "INVALID_DECISION", "Choose verify or revoke");

	const membershipId = typeof input.membershipId === "string" ? input.membershipId.trim() : "";
	const validThrough = typeof input.validThrough === "string" ? input.validThrough.trim() : "";
	const note = typeof input.note === "string" ? input.note.trim() : "";
	if (!note) fail(400, "NOTE_REQUIRED", "Record the source of verification or the reason for revocation");

	if (decision === "verify") {
		const date = new Date(`${validThrough}T00:00:00Z`);
		const today = new Date().toISOString().slice(0, 10);
		const limit = new Date();
		limit.setUTCFullYear(limit.getUTCFullYear() + 10);
		if (!membershipId || membershipId.length > 80 || !/^\d{4}-\d{2}-\d{2}$/.test(validThrough) ||
		    !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== validThrough ||
		    validThrough < today || validThrough > limit.toISOString().slice(0, 10)) {
			fail(400, "INVALID_MEMBERSHIP", "Enter a membership ID and a verification expiry within the next ten years");
		}
	}

	return withTransaction(async () => {
		const found = await query("SELECT id FROM users WHERE id = ?", [userId]);
		if (!found.rows[0]) fail(404, "USER_NOT_FOUND", "User was not found");
		const previous = await verifiedMembership(userId);
		await audit({
			action: MEMBERSHIP_ACTION, actorId: actor.id, entityType: "user", entityId: userId,
			// The projected `note` is readable by every branch-wide reports.view
			// holder; the evidence text belongs in `after`, which the projection
			// never returns.
			note: decision === "revoke" ? "IEEE membership verification revoked" : "IEEE membership verification recorded",
			before: { membershipId: previous || null },
			after: decision === "revoke" ? { revoked: true, evidenceNote: note } : { membershipId, validThrough, evidenceNote: note },
		});
		return { verified: decision === "verify" };
	});
}
