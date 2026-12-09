/**
 * The browser's one fetch helper for the remaining JSON islands.
 *
 * These are the genuinely asynchronous surfaces — the certificate studio,
 * the attendance console, the scan desk, payment initiation/polling, uploads
 * and workspace type-ahead. Page data no longer travels this way; it arrives
 * from route loaders. The session is an HttpOnly cookie, so there is no token
 * to attach and nothing to leak.
 *
 * Plain-object bodies are serialised once, here. A FormData/Blob body keeps
 * its own Content-Type (the browser adds the multipart boundary) — claiming
 * `application/json` for one makes the server read an envelope it cannot parse.
 */

/** An error carrying the HTTP status, so callers can branch on it. */
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number, readonly code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export interface ApiFetchOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
}

export async function apiFetch<T = unknown>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { body, ...init } = options;
  const serialised =
    body !== undefined &&
    typeof body === "object" &&
    body !== null &&
    !(body instanceof FormData) &&
    !(body instanceof Blob) &&
    !(body instanceof ArrayBuffer) &&
    !(body instanceof URLSearchParams)
      ? JSON.stringify(body)
      : (body as BodyInit | undefined);

  const response = await fetch(path, {
    ...init,
    body: serialised,
    credentials: "same-origin",
    headers: {
      Accept: "application/json",
      ...(typeof serialised === "string" ? { "Content-Type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  });

  if (!response.ok) {
    const errorBody = (await response.json().catch(() => ({}))) as { error?: string; message?: string; code?: string };
    throw new ApiError(errorBody.error ?? errorBody.message ?? `Request failed (${response.status})`, response.status, errorBody.code);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
