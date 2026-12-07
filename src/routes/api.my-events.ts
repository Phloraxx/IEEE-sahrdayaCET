/** `GET /api/my-events` — every registration the session user holds. */

import type { LoaderFunctionArgs } from "react-router";
import { requireApiUser } from "@/server/auth/session.server";
import { listMyEvents } from "@/server/registration/status";
import { json, toErrorResponse } from "@/server/http/api";

export async function loader({ request }: LoaderFunctionArgs) {
	try {
		const { user } = await requireApiUser(request);
		return json(await listMyEvents(user.id));
	} catch (error) {
		return toErrorResponse(error);
	}
}
