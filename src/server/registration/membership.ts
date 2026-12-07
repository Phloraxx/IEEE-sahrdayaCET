import { query, withTransaction } from "@/lib/db.server";
import { audit } from "@/server/audit";
import type { Actor } from "@/server/authz/capabilities";
import { fail } from "@/server/http/errors";

const MEMBERSHIP_ACTION = "user.ieee-membership";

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
	const membershipId = typeof input.membershipId === "string" ? input.membershipId.trim() : "";
	const validThrough = typeof input.validThrough === "string" ? input.validThrough.trim() : "";
	const note = typeof input.note === "string" ? input.note.trim() : "";
	if (!note) fail(400, "NOTE_REQUIRED", "Record the source of verification or the reason for revocation");
	if (input.revoke !== true) {
		const date = new Date(`${validThrough}T00:00:00Z`);
		if (!membershipId || membershipId.length > 80 || !/^\d{4}-\d{2}-\d{2}$/.test(validThrough) ||
		    !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== validThrough ||
		    validThrough < new Date().toISOString().slice(0, 10)) {
			fail(400, "INVALID_MEMBERSHIP", "Enter a membership ID and a current verification expiry date");
		}
	}
	return withTransaction(async () => {
		const found = await query("SELECT id FROM users WHERE id = ?", [userId]);
		if (!found.rows[0]) fail(404, "USER_NOT_FOUND", "User was not found");
		await audit({
			action: MEMBERSHIP_ACTION, actorId: actor.id, entityType: "user", entityId: userId, note,
			after: input.revoke === true ? { revoked: true } : { membershipId, validThrough },
		});
		return { verified: input.revoke !== true };
	});
}
