/** `GET /api/events/:id/my-registration` — the session user's registration. */

import type { LoaderFunctionArgs } from "react-router";
import { requireApiUser } from "@/server/auth/session.server";
import { getMyRegistration } from "@/server/registration/status";
import { json, toErrorResponse } from "@/server/http/api";

export async function loader({ request, params }: LoaderFunctionArgs) {
	try {
		const { user } = await requireApiUser(request);
		const eventId = String(params.id ?? "");
		const result = await getMyRegistration(eventId, user.id);
		if (!result) return json({ error: "Event not found", code: "EVENT_NOT_FOUND" }, 404);
		return json(result);
	} catch (error) {
		return toErrorResponse(error);
	}
}
