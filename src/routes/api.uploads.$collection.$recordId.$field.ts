/**
 * `POST /api/uploads/:collection/:recordId/:field` — one image, one column.
 *
 * Kept as an endpoint for the surfaces that upload straight from the browser:
 * the certificate studio's artwork, a profile avatar, and any form that has
 * already written its row. Administrative forms that own a page action now call
 * `storeImageUpload` directly in the same request, so the row and its bytes
 * cannot drift apart.
 *
 * The route is a *capability* check plus a *column allow-list*: a caller names a
 * collection and a field, never a path. The filename is generated in the store,
 * so the bytes on disk carry no personal data and cannot be guessed.
 */
import type { ActionFunctionArgs } from "react-router";
import { requireApiUser } from "@/server/auth/session.server";
import { readBoundedFormData } from "@/server/http/api";
import { methodNotAllowed, json, toErrorResponse } from "@/server/http/api";
import { MAX_UPLOAD_BYTES, storeImageUpload, UPLOADABLE } from "@/server/uploads/store";

/** Bound for the whole multipart envelope: the image plus part headers and text. */
const MAX_REQUEST_BYTES = MAX_UPLOAD_BYTES + 1024 * 1024;

export async function action({ request, params }: ActionFunctionArgs) {
	if (request.method !== "POST") return methodNotAllowed();
	try {
		const { user } = await requireApiUser(request);
		const collection = params.collection ?? "";
		const recordId = params.recordId ?? "";
		const field = params.field ?? "";

		if (!(collection in UPLOADABLE)) return json({ error: "Unknown upload target" }, 404);

		// Refuse an oversized envelope while reading the stream, even if
		// Content-Length is omitted.
		const bounded = await readBoundedFormData(request, MAX_REQUEST_BYTES);
		if (!bounded.ok) {
			return json(
				{
					error: bounded.status === 413 ? "The upload is larger than 5 MB" : bounded.error,
					code: bounded.code,
				},
				bounded.status,
			);
		}

		const file = bounded.formData.get("file");
		if (!(file instanceof File)) return json({ error: "Expected a file field" }, 400);

		const stored = await storeImageUpload({ actor: { id: user.id, role: user.role }, collection, recordId, field, file });
		return json(stored, 201);
	} catch (error) {
		return toErrorResponse(error);
	}
}
