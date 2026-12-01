/**
 * Browser record client.
 *
 * Every call goes to this origin's `/api/*` and the session travels as an
 * HttpOnly cookie, so there is no token to hold and no database hostname in
 * frontend code. The surface is deliberately small: typed `send()` for command
 * routes, and `collection(name)` for the policy-gated record endpoints that
 * back the admin tables (list, get, create, update, delete).
 *
 * The `{ filter, sort, expand }` options are this app's own grammar: the server
 * parses them in `src/server/collections/` and compiles them to bound SQLite
 * parameters. Nothing here depends on a third-party SDK.
 */

/**
 * A record as the API returns it: an `id`, an optional `expand` map, and the
 * row's own columns.
 *
 * `any` on the values is deliberate and local: the data modules above read
 * nested fields (`record.expand.society.name`) that would need per-collection
 * row types to narrow. The value is untrusted JSON from our own API and each
 * module narrows what it uses.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- see above */
export type RecordModel = Record<string, any> & {
	id: string;
	/** Joined records, keyed by relation name. */
	expand?: Record<string, Record<string, any>>;
};
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Loosely-typed JSON body, for the `send()` escape hatch. */
export type JsonBody = Record<string, unknown>;

export interface ListResult<T> {
	page: number;
	perPage: number;
	totalItems: number;
	totalPages: number;
	items: T[];
}

interface QueryOptions {
	filter?: string;
	sort?: string;
	expand?: string;
	fields?: string;
	skipTotal?: boolean;
	[key: string]: unknown;
}

/** An error carrying the HTTP status, so callers can branch on it. */
export class ApiError extends Error {
	status: number;
	constructor(message: string, status: number) {
		super(message);
		this.name = "ApiError";
		this.status = status;
	}
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
	const response = await fetch(path, {
		...init,
		credentials: "same-origin",
		headers: {
			Accept: "application/json",
			...(init.body ? { "Content-Type": "application/json" } : {}),
			...(init.headers ?? {}),
		},
	});

	if (!response.ok) {
		const body = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
		throw new ApiError(body.error ?? body.message ?? `Request failed (${response.status})`, response.status);
	}

	if (response.status === 204) return undefined as T;
	return (await response.json()) as T;
}

function queryString(options: QueryOptions): string {
	const params = new URLSearchParams();
	for (const key of ["filter", "sort", "expand", "fields"] as const) {
		const value = options[key];
		if (typeof value === "string" && value) params.set(key, value);
	}
	if (options.skipTotal) params.set("skipTotal", "1");
	const text = params.toString();
	return text ? `?${text}` : "";
}

class CollectionRef {
	constructor(private readonly name: string) {}

	async getList<T = RecordModel>(
		page = 1,
		perPage = 30,
		options: QueryOptions = {},
	): Promise<ListResult<T>> {
		const suffix = queryString(options);
		const joiner = suffix ? "&" : "?";
		return request<ListResult<T>>(
			`/api/collections/${this.name}${suffix}${joiner}page=${page}&perPage=${perPage}`,
		);
	}

	async getFullList<T = RecordModel>(options: QueryOptions = {}): Promise<T[]> {
		const result = await this.getList<T>(1, 500, options);
		return result.items;
	}

	async getOne<T = RecordModel>(id: string, options: QueryOptions = {}): Promise<T> {
		return request<T>(`/api/collections/${this.name}/${encodeURIComponent(id)}${queryString(options)}`);
	}

	async getFirstListItem<T = RecordModel>(filter: string, options: QueryOptions = {}): Promise<T> {
		const result = await this.getList<T>(1, 1, { ...options, filter });
		const first = result.items[0];
		if (!first) throw new ApiError("The requested resource wasn't found.", 404);
		return first;
	}

	async create<T = RecordModel>(
		body: Record<string, unknown> | FormData,
		_options: QueryOptions = {},
	): Promise<T> {
		return request<T>(`/api/collections/${this.name}`, {
			method: "POST",
			body: body instanceof FormData ? body : JSON.stringify(body),
		});
	}

	async update<T = RecordModel>(
		id: string,
		body: Record<string, unknown> | FormData,
		_options: QueryOptions = {},
	): Promise<T> {
		return request<T>(`/api/collections/${this.name}/${encodeURIComponent(id)}`, {
			method: "PATCH",
			body: body instanceof FormData ? body : JSON.stringify(body),
		});
	}

	async delete(id: string): Promise<boolean> {
		await request<void>(`/api/collections/${this.name}/${encodeURIComponent(id)}`, {
			method: "DELETE",
		});
		return true;
	}
}

export interface AppClient {
	readonly baseURL: string;
	send<T = RecordModel>(
		path: string,
		options?: Omit<RequestInit, "body"> & { body?: unknown },
	): Promise<T>;
	collection: (name: string) => CollectionRef;
}

let instance: AppClient | null = null;

/**
 * The browser talks to its own origin. There is no public database hostname in
 * frontend code, and no token to leak: the session cookie is HttpOnly, so a
 * 401/403 from the server is the only signal the client gets or needs.
 */
export function getRecordsClient(): AppClient {
	if (typeof window === "undefined") {
		throw new Error("getRecordsClient() is browser-only");
	}
	if (!instance) {
		instance = {
			baseURL: window.location.origin,
			send: async <T,>(path: string, options: Omit<RequestInit, "body"> & { body?: unknown } = {}) => {
				const init = { ...options } as RequestInit & { body?: unknown };
				const body = options.body;
				// Serialise plain objects once, in one place.
				if (
					body !== undefined &&
					typeof body === "object" &&
					body !== null &&
					!(body instanceof FormData) &&
					!(body instanceof Blob) &&
					!(body instanceof ArrayBuffer) &&
					!(body instanceof URLSearchParams)
				) {
					init.body = JSON.stringify(body);
				}
				return request<T>(path, init as RequestInit);
			},
			collection: (name: string) => new CollectionRef(name),
		};
	}
	return instance;
}

