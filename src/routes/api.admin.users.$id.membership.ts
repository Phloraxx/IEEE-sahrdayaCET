import type { ActionFunctionArgs } from "react-router";
import { requireApiUser } from "@/server/auth/session.server";
import { json, methodNotAllowed, readJson, toErrorResponse } from "@/server/http/api";
import { setVerifiedMembership } from "@/server/registration/membership";

export async function action({ request, params }: ActionFunctionArgs) {
	if (request.method !== "POST") return methodNotAllowed();
	try {
		const { user } = await requireApiUser(request);
		return json(await setVerifiedMembership(user, params.id ?? "", await readJson(request)));
	} catch (error) {
		return toErrorResponse(error);
	}
}

export function loader() {
	return methodNotAllowed();
}
