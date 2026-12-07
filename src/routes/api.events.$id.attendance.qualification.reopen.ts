import type { ActionFunctionArgs } from "react-router";
import { requireApiUser } from "@/server/auth/session.server";
import { reopenQualification } from "@/server/attendance/service";
import { json, methodNotAllowed, readJsonBody, toErrorResponse } from "@/server/http/api";

export async function action({ request, params }: ActionFunctionArgs) {
	if (request.method !== "POST") return methodNotAllowed();
	try {
		const { user } = await requireApiUser(request);
		const parsed = await readJsonBody(request, { allowEmpty: true });
		if (!parsed.ok) return json({ code: parsed.code, error: parsed.error }, parsed.status);
		const note = String(parsed.body.note ?? "");
		return json(await reopenQualification({ id: user.id, role: user.role }, params.id ?? "", note));
	} catch (error) {
		return toErrorResponse(error);
	}
}

/**
 * A GET on an action-only route is a wrong method, not a server fault.
 * Without this, React Router answers 400 "Unexpected Server Error", which
 * reads like a bug in every log and monitor that sees it.
 */
export function loader() {
	return methodNotAllowed();
}
