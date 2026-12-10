/** Shared JSON helpers for the API route modules. */

import { logError } from "@/lib/logger";
import { AppError } from "@/server/http/errors";

export function json(
	body: unknown,
	status = 200,
	extraHeaders: Record<string, string> = {},
): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extraHeaders },
	});
}

export function methodNotAllowed(): Response {
	return json({ error: "Method not allowed", code: "METHOD_NOT_ALLOWED" }, 405);
}

/**
 * Turn a thrown error into a response.
 *
 * `AppError` (also aliased as `WorkspaceError`) carries a status and a machine code;
 * anything else is a 500 and its message is not echoed to the client.
 */
export function toErrorResponse(error: unknown): Response {
	if (error instanceof AppError) {
		return json({ error: error.message, code: error.code }, error.status);
	}
	if (error instanceof Response) return error;
	logError("api-unhandled", error);
	return json({ error: "Internal server error", code: "INTERNAL_ERROR" }, 500);
}

/**
 * Largest JSON body any endpoint accepts.
 *
 * There is no framework-level limit, and several routes parse a body before they
 * can decide anything about it, so the cap lives here where every JSON endpoint
 * already funnels through.
 */
export const MAX_JSON_BYTES = 256 * 1024;
export const MAX_WEBHOOK_BYTES = 256 * 1024;

export type BoundedBodyResult =
	| { ok: true; bytes: Uint8Array }
	| { ok: false; status: 400 | 413; code: "INVALID_BODY" | "BODY_TOO_LARGE"; error: string };

/**
 * Discard an oversized body before refusing it.
 *
 * Answering 413 while the body is still unread leaves the bytes in the
 * connection. Node's parser then treats them as the start of the next request,
 * and through Cloudflare the *next* request on that keep-alive connection comes
 * back as a 502. Reading (up to a bounded amount) keeps the connection honest;
 * beyond the bound we cancel and let the connection close instead.
 */
export async function discardOversizedBody(request: Request, limit = MAX_JSON_BYTES * 4): Promise<void> {
	const body = request.body;
	if (!body) return;
	const reader = body.getReader();
	let read = 0;
	try {
		while (read < limit) {
			const chunk = await reader.read();
			if (chunk.done) return;
			read += chunk.value?.byteLength ?? 0;
		}
	} catch {
		// Stream already errored or closed.
	} finally {
		await reader.cancel().catch(() => undefined);
	}
}

function declaredOverLimit(request: Request, maxBytes: number): boolean {
	const header = request.headers.get("Content-Length");
	if (!header) return false;
	const declared = Number(header);
	return Number.isFinite(declared) && declared > maxBytes;
}

/**
 * Consume a request body up to `maxBytes` while counting actual streamed bytes.
 *
 * `Content-Length` is only an optimization for early rejection; a chunked
 * request or omitted header cannot bypass the byte cap.
 */
export async function readBoundedBody(request: Request, maxBytes: number): Promise<BoundedBodyResult> {
	if (declaredOverLimit(request, maxBytes)) {
		await discardOversizedBody(request, maxBytes * 4);
		return { ok: false, status: 413, code: "BODY_TOO_LARGE", error: "Request body is too large" };
	}

	const stream = request.body;
	if (!stream) {
		try {
			const bytes = new Uint8Array(await request.arrayBuffer());
			if (bytes.byteLength > maxBytes) {
				return { ok: false, status: 413, code: "BODY_TOO_LARGE", error: "Request body is too large" };
			}
			return { ok: true, bytes };
		} catch {
			return { ok: false, status: 400, code: "INVALID_BODY", error: "Could not read request body" };
		}
	}

	const reader = stream.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!value || value.byteLength === 0) continue;
			total += value.byteLength;
			if (total > maxBytes) {
				await reader.cancel().catch(() => undefined);
				return { ok: false, status: 413, code: "BODY_TOO_LARGE", error: "Request body is too large" };
			}
			chunks.push(value);
		}
	} catch {
		return { ok: false, status: 400, code: "INVALID_BODY", error: "Malformed request body" };
	}

	const combined = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		combined.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return { ok: true, bytes: combined };
}

export async function readBoundedText(
	request: Request,
	maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false; status: 400 | 413; code: "INVALID_BODY" | "BODY_TOO_LARGE"; error: string }> {
	const raw = await readBoundedBody(request, maxBytes);
	if (!raw.ok) return raw;
	return { ok: true, text: new TextDecoder().decode(raw.bytes) };
}

export async function readBoundedFormData(
	request: Request,
	maxBytes: number,
): Promise<{ ok: true; formData: FormData } | { ok: false; status: 400 | 413; code: "INVALID_BODY" | "BODY_TOO_LARGE"; error: string }> {
	const raw = await readBoundedBody(request, maxBytes);
	if (!raw.ok) return raw;
	const headers = new Headers();
	const contentType = request.headers.get("Content-Type");
	if (contentType) headers.set("Content-Type", contentType);
	try {
		const formData = await new Request(request.url, {
			method: "POST",
			headers,
			body: Buffer.from(raw.bytes),
		}).formData();
		return { ok: true, formData };
	} catch {
		return { ok: false, status: 400, code: "INVALID_BODY", error: "Expected multipart form data" };
	}
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
	const result = await readJsonBody(request);
	if (!result.ok) {
		throw new AppError(result.status, result.code, result.error);
	}
	return result.body;
}

/** The result of reading a JSON object under the shared cap. */
export type JsonBodyResult =
	| { ok: true; body: Record<string, unknown>; empty?: boolean }
	| { ok: false; status: 400 | 413; code: "INVALID_BODY" | "BODY_TOO_LARGE"; error: string };

/**
 * Read a JSON object under `MAX_JSON_BYTES`, without throwing.
 *
 * Enforces the byte cap on the actual streamed body (not only Content-Length).
 */
export async function readJsonBody(
	request: Request,
	options: { allowEmpty?: boolean; maxBytes?: number } = {},
): Promise<JsonBodyResult> {
	const maxBytes = options.maxBytes ?? MAX_JSON_BYTES;
	const raw = await readBoundedText(request, maxBytes);
	if (!raw.ok) return raw;
	if (options.allowEmpty && raw.text.trim() === "") {
		return { ok: true, body: {}, empty: true };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw.text);
	} catch {
		return { ok: false, status: 400, code: "INVALID_BODY", error: "Expected a JSON object" };
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return { ok: false, status: 400, code: "INVALID_BODY", error: "Expected a JSON object" };
	}
	return { ok: true, body: parsed as Record<string, unknown> };
}
