import { guide } from "@/server/public/festival.server";
/**
 * `GET /api/session` — who is signed in, for the client.
 *
 * Replaces the legacy backend `authStore`: the browser no longer holds a token it
 * can read, only an HttpOnly cookie, so the client asks the server who it is.
 *
 * The payload also answers the two questions the public shell asks about the
 * account — whether it has a workspace at all, and which administrative page it
 * should open — so the shell does not need a second request for them.
 */

import { account } from "@/server/festival/account.server";
import type { LoaderFunctionArgs } from "react-router";
import { getSessionUser } from "@/server/auth/session.server";
import { getWorkspaceMe } from "@/server/workspace/service";
import { json } from "@/server/http/api";
import { preferredWorkspacePath } from "@/server/admin/guard";

export async function loader({ request }: LoaderFunctionArgs) {
  const context = await getSessionUser(request);
  if (new URL(request.url).searchParams.get("festival") === "3") {
    const { action, mode } = await account(context?.user.id);
    const details = new URL(request.url).searchParams.has("guide")
      ? await guide()
      : {};
    return Response.json(
      {
        ...details,
        action,
        mode,
        owner: context?.user.id ?? "unauthenticated",
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
  if (!context) {
    // Anonymous documents stay minimal: the shell already treats a missing
    // workspace as "not signed in", and there is nothing to disclose.
    return json({ user: null });
  }

  const { user } = context;
  const workspace = await getWorkspaceMe({ id: user.id, role: user.role });

  return json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name ?? user.display_name ?? undefined,
      role: user.role,
      avatar: user.avatar
        ? `/files/users/${user.id}/${user.avatar}`
        : undefined,
    },
    hasWorkspace: workspace.hasWorkspace,
    workspacePath: preferredWorkspacePath({
      hasWorkspace: workspace.hasWorkspace,
      legacyRole: workspace.legacyRole,
      capabilities: workspace.capabilities,
      branchCapabilities: workspace.branchCapabilities,
    }),
    capabilities: workspace.capabilities,
  });
}
