import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { requireApiUser } from "@/server/auth/session.server";
import { deleteTemplate, getTemplate, updateTemplate } from "@/server/certificates/templates";
import { json, methodNotAllowed, readBoundedFormData, readJson, toErrorResponse } from "@/server/http/api";
import { AppError } from "@/server/http/errors";

/**
 * One draft template.
 *
 * `PATCH` accepts JSON (layout, email copy) and `multipart/form-data` (the same
 * fields plus the artwork file). The studio posts an image as a file, so the
 * route has to accept both shapes — the old JSON-only reader answered
 * `400 INVALID_BODY` to every artwork save.
 */

const ARTWORK_MAX_BYTES = 8 * 1024 * 1024;
const MAX_REQUEST_BYTES = ARTWORK_MAX_BYTES + 1024 * 1024;

function parseLayoutField(value: FormDataEntryValue | null): Record<string, unknown> | undefined {
	if (typeof value !== "string" || value.trim() === "") return undefined;
	try {
		const parsed: unknown = JSON.parse(value);
		return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined;
	} catch {
		throw new AppError(400, "INVALID_LAYOUT", "The layout is not valid JSON");
	}
}

export async function loader({ request, params }: LoaderFunctionArgs) {
	try {
		const { user } = await requireApiUser(request);
		return json(await getTemplate({ id: user.id, role: user.role }, params.id ?? ""));
	} catch (error) { return toErrorResponse(error); }
}
export async function action({ request, params }: ActionFunctionArgs) {
	try {
		const { user } = await requireApiUser(request);
		const actor = { id: user.id, role: user.role };
		if (request.method === "DELETE") return json(await deleteTemplate(actor, params.id ?? ""));
		if (request.method !== "PATCH" && request.method !== "PUT") return methodNotAllowed();

		const contentType = request.headers.get("content-type") ?? "";
		if (contentType.toLowerCase().startsWith("multipart/form-data")) {
			const bounded = await readBoundedFormData(request, MAX_REQUEST_BYTES);
			if (!bounded.ok) return json({ error: bounded.error, code: bounded.code }, bounded.status);
			const form = bounded.formData;

			const input: Record<string, unknown> = {
				emailSubject: form.get("emailSubject") ?? undefined,
				emailText: form.get("emailText") ?? undefined,
			};
			const layout = parseLayoutField(form.get("layout"));
			if (layout) input.layout = layout;

			const file = form.get("renderBase");
			const artwork = {
				renderBase: file instanceof File && file.size > 0 ? Buffer.from(await file.arrayBuffer()) : null,
				removeRenderBase: String(form.get("removeRenderBase") ?? "") === "true",
			};
			return json(await updateTemplate(actor, params.id ?? "", input, artwork));
		}

		return json(await updateTemplate(actor, params.id ?? "", await readJson(request)));
	} catch (error) { return toErrorResponse(error); }
}
