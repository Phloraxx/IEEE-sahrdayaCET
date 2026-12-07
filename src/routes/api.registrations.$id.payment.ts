/**
 * `GET|POST /api/registrations/:id/payment` — payment state and initiation.
 */

import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { requireApiUser } from "@/server/auth/session.server";
import { json, methodNotAllowed, toErrorResponse } from "@/server/http/api";
import { getPaymentStatus, startPayment } from "@/server/payments/initiate";

export async function loader({ request, params }: LoaderFunctionArgs) {
	try {
		const { user } = await requireApiUser(request);
		const result = await getPaymentStatus(String(params.id ?? ""), user.id);
		if (!result.ok) return json({ code: result.code, error: result.error }, result.status);
		return json(result, 200);
	} catch (error) {
		return toErrorResponse(error);
	}
}

export async function action({ request, params }: ActionFunctionArgs) {
	if (request.method !== "POST") return methodNotAllowed();
	try {
		const { user } = await requireApiUser(request);
		const result = await startPayment(String(params.id ?? ""), user.id);
		if (!result.ok) return json({ code: result.code, error: result.error }, result.status);
		const status = await getPaymentStatus(String(params.id ?? ""), user.id);
		if (!status.ok) return json({ code: status.code, error: status.error }, status.status);
		return json(status, result.status);
	} catch (error) {
		return toErrorResponse(error);
	}
}
