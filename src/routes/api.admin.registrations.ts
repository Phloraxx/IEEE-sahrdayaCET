import type { LoaderFunctionArgs } from "react-router";
import { requireApiUser } from "@/server/auth/session.server";
import { listRegistrations } from "@/server/admin/service";
import { json, toErrorResponse } from "@/server/http/api";

const ALLOWED_PARAMS = new Set([
	"event",
	"eventId",
	"status",
	"paymentStatus",
	"source",
	"q",
	"search",
	"registeredFrom",
	"registeredTo",
	"attention",
	"page",
	"perPage",
]);

function invalidQuery(message: string): Response {
	return json({ code: "INVALID_QUERY", error: message }, 400);
}

function parseDateBound(raw: string | null, endOfDayIfDateOnly: boolean): string | undefined | null {
	if (!raw) return undefined;
	const trimmed = raw.trim();
	if (!trimmed) return undefined;
	if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
		return endOfDayIfDateOnly ? `${trimmed}T23:59:59.999Z` : `${trimmed}T00:00:00.000Z`;
	}
	const ms = Date.parse(trimmed);
	if (!Number.isFinite(ms)) return null;
	return new Date(ms).toISOString();
}

export async function loader({ request }: LoaderFunctionArgs) {
	try {
		const { user } = await requireApiUser(request);
		const url = new URL(request.url);
		for (const key of url.searchParams.keys()) {
			if (!ALLOWED_PARAMS.has(key)) {
				return invalidQuery(`Unknown query parameter: ${key}`);
			}
		}

		const eventParam = url.searchParams.get("event")?.trim() || undefined;
		const eventIdParam = url.searchParams.get("eventId")?.trim() || undefined;
		if (eventParam && eventIdParam && eventParam !== eventIdParam) {
			return invalidQuery("Conflicting event and eventId parameters");
		}
		const eventId = eventParam ?? eventIdParam;

		const qParam = url.searchParams.get("q")?.trim() || undefined;
		const searchParam = url.searchParams.get("search")?.trim() || undefined;
		if (qParam && searchParam && qParam !== searchParam) {
			return invalidQuery("Conflicting q and search parameters");
		}
		const q = qParam ?? searchParam;

		const registeredFrom = parseDateBound(url.searchParams.get("registeredFrom"), false);
		if (registeredFrom === null) return invalidQuery("Invalid registeredFrom date");
		const registeredTo = parseDateBound(url.searchParams.get("registeredTo"), true);
		if (registeredTo === null) return invalidQuery("Invalid registeredTo date");

		const attentionRaw = url.searchParams.get("attention");
		let attention: boolean | undefined;
		if (attentionRaw !== null && attentionRaw !== "") {
			if (attentionRaw === "1" || attentionRaw === "true") attention = true;
			else if (attentionRaw === "0" || attentionRaw === "false") attention = false;
			else return invalidQuery("attention must be 1 or 0");
		}

		const sourceRaw = url.searchParams.get("source")?.trim() || undefined;
		if (sourceRaw && sourceRaw !== "self_service" && sourceRaw !== "admin") {
			return invalidQuery("Invalid registration source filter");
		}

		return json(
			await listRegistrations({ id: user.id, role: user.role }, {
				eventId,
				status: url.searchParams.get("status")?.trim() || undefined,
				paymentStatus: url.searchParams.get("paymentStatus")?.trim() || undefined,
				source: sourceRaw,
				q,
				registeredFrom,
				registeredTo,
				attention,
				page: Number(url.searchParams.get("page") ?? 1) || 1,
				perPage: Number(url.searchParams.get("perPage") ?? 25) || 25,
			}),
		);
	} catch (error) {
		return toErrorResponse(error);
	}
}
