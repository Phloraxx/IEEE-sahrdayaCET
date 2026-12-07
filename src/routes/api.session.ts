/**
 * `GET /api/session` — who is signed in, for the client.
 *
 * Replaces the legacy backend `authStore`: the browser no longer holds a token it
 * can read, only an HttpOnly cookie, so the client asks the server who it is.
 */

import type { LoaderFunctionArgs } from "react-router";
import { getSessionUser } from "@/server/auth/session.server";
import { effectiveCapabilities, type Actor } from "@/server/authz/capabilities";
import { actorAssignments } from "@/server/records/policy";
import { json } from "@/server/http/api";

export async function loader({ request }: LoaderFunctionArgs) {
	const context = await getSessionUser(request);
	if (!context) {
		return json({ user: null });
	}

	const { user } = context;

	// Effective capabilities are resolved server-side so the UI can hide actions
	// it would not be allowed to perform — never as the authorization check.
	const assignments = await actorAssignments(user.id);
	const actor: Actor = { id: user.id, role: user.role };
	const capabilities = effectiveCapabilities(actor, assignments);

	return json({
		user: {
			id: user.id,
			email: user.email,
			name: user.name ?? user.display_name ?? undefined,
			role: user.role,
			avatar: user.avatar ? `/files/users/${user.id}/${user.avatar}` : undefined,
		},
		capabilities,
	});
}
