/**
 * The one gate every administrative page passes.
 *
 * A session alone is not workspace access, and a workspace is not a capability.
 * Previously each page assembled those two checks itself — several checked only
 * the first — and the same predicate existed in the layout loader, the client
 * `AdminGuard`, `canAccessWorkspacePath` and each route. This is the server-side
 * decision; the client only mirrors it to hide actions it knows will be refused.
 */
import { redirect } from "react-router";
import { getSessionUser } from "@/server/auth/session.server";
import { getWorkspaceMe } from "@/server/workspace/service";
import type { Actor, Capability } from "@/server/authz/capabilities";
import type { WorkspaceMe } from "@/lib/workspace-permissions";
import { AppError } from "@/server/http/errors";

export interface WorkspaceContext {
  actor: Actor;
  workspace: WorkspaceMe;
}

function forbidden(): never {
  throw new Response("Forbidden", {
    status: 403,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/**
 * Resolve the caller and their workspace, or answer 302/403.
 *
 * `scope: "branch"` is for a destination that belongs to the branch as a whole
 * (the money desk, deployment diagnostics): holding the capability on one event
 * is not enough to open it.
 */
export async function requireWorkspace(
  request: Request,
  capability?: Capability,
  options: { scope?: "any" | "branch" } = {},
): Promise<WorkspaceContext> {
  const context = await getSessionUser(request);
  if (!context) throw redirect("/", 302);

  const actor: Actor = { id: context.user.id, role: context.user.role };
  const workspace = await getWorkspaceMe(actor);
  if (!workspace.hasWorkspace) forbidden();
  if (capability) {
    const source = options.scope === "branch" ? workspace.branchCapabilities : workspace.capabilities;
    if (!source.includes(capability)) forbidden();
  }

  return { actor, workspace };
}

/**
 * Turn a domain refusal into the HTTP answer it describes.
 *
 * Services throw `AppError(status, code, message)` because they are shared by
 * routes and jobs. React Router renders an uncaught error as 500, so a loader
 * that lets one through would report a refusal as a crash. Everything a
 * workspace loader or action calls goes through here.
 */
export async function withAppErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof AppError) {
      // A refusal is a page the caller cannot have; say so with the status the
      // service chose, and never cache it.
      throw new Response(error.message, {
        status: error.status,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    throw error;
  }
}

/** A capability check against the workspace the caller already loaded. */
export function can(workspace: WorkspaceMe, capability: Capability): boolean {
  return workspace.capabilities.includes(capability);
}

/** A branch-wide capability, for surfaces that are not scoped to one society or event. */
export function canBranch(workspace: WorkspaceMe, capability: Capability): boolean {
  return workspace.branchCapabilities.includes(capability);
}
