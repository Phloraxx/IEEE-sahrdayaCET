import type { LoaderFunctionArgs } from "react-router";
import { requireApiUser } from "@/server/auth/session.server";
import { json, toErrorResponse } from "@/server/http/api";
import { attendanceDesk } from "@/server/attendance/desk";
/**
 * The events this actor may check people in to, with their sessions.
 *
 * Scoped by `checkin.manage` per event, so a branch admin sees everything and an
 * event volunteer sees only their event.
 */
export async function loader({ request }: LoaderFunctionArgs) {
	try {
		const { user } = await requireApiUser(request);
		const actor = { id: user.id, role: user.role };
		return json(await attendanceDesk(actor));
	} catch (error) {
		return toErrorResponse(error);
	}
}
