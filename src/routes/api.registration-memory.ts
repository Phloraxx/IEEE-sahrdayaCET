/** `GET /api/registration-memory` — reusable attendee details. */

import type { LoaderFunctionArgs } from "react-router";
import { requireApiUser } from "@/server/auth/session.server";
import { getRegistrationMemory } from "@/server/registration/status";
import { json, toErrorResponse } from "@/server/http/api";

export async function loader({ request }: LoaderFunctionArgs) {
	try {
		const { user } = await requireApiUser(request);
		return json(await getRegistrationMemory(user.id));
	} catch (error) {
		return toErrorResponse(error);
	}
}
