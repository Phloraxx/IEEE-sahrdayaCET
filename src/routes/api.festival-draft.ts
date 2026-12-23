import type { ActionFunctionArgs } from "react-router";
import { getSessionUser } from "@/server/auth/session.server";
import { AppError } from "@/server/http/errors";
import { saveDraft } from "@/server/festival/draft.server";
export async function action({ request }: ActionFunctionArgs) {
  const context = await getSessionUser(request);
  const headers = { "Cache-Control": "private, no-store" };
  if (!context || request.method !== "POST")
    return new Response(null, { status: 401, headers });
  try {
    return Response.json(
      await saveDraft(context.user.id, await request.formData()),
      { headers },
    );
  } catch (err) {
    if (err instanceof AppError)
      return Response.json(
        { message: err.message },
        { status: err.status, headers },
      );
    throw err;
  }
}
