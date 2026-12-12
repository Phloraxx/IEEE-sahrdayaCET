/**
 * `GET /api/admin/societies/:id/:field/:filename` — admin-only society artwork.
 *
 * The public files route refuses hidden societies, so an admin preview of a
 * hidden society's logo/banner 404s there. This route is the scoped
 * counterpart (modelled on certificate-template assets): a session is
 * required, the caller needs `societies.view` for that society, the field
 * must be logo/banner, and the filename must be the one stored on the row.
 * Every failure is a 404 and the bytes are never cached.
 */
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { extname, resolve } from "node:path";
import type { LoaderFunctionArgs } from "react-router";
import { query } from "@/lib/db.server";
import { getEnv } from "@/lib/env.server";
import { requireWorkspace, withAppErrors } from "@/server/admin/guard";
import { hasScopedWorkspaceCapability } from "@/lib/workspace-permissions";
import { isSafeUploadSegment, resolveContainedUploadPath } from "@/server/uploads/paths";

const NOT_FOUND = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function notFound(): never {
  throw new Response("Not found", { status: 404, headers: NOT_FOUND });
}

export const loader = ({ request, params }: LoaderFunctionArgs) =>
  withAppErrors(async () => {
    const field = String(params.field ?? "");
    const id = String(params.id ?? "");
    const filename = String(params.filename ?? "");
    if (!["logo", "banner"].includes(field) || !isSafeUploadSegment(id) || !isSafeUploadSegment(filename)) {
      notFound();
    }
    const { workspace } = await requireWorkspace(request, "societies.view");
    if (!hasScopedWorkspaceCapability(workspace, "societies.view", { societyId: id })) notFound();
    const rows = await query<{ v: string | null }>(
      `SELECT ${field} AS v FROM societies WHERE id = ?`,
      [id],
    );
    if (rows.rows[0]?.v !== filename) notFound();

    const uploadsDir = resolve(getEnv().UPLOADS_DIR);
    const filePath = resolveContainedUploadPath(uploadsDir, ["societies", id, filename]);
    if (!filePath) notFound();
    let handle: Awaited<ReturnType<typeof open>> | null = null;
    try {
      handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
      const stat = await handle.stat();
      if (!stat.isFile()) notFound();
      const body = await handle.readFile();
      return new Response(new Uint8Array(body), {
        headers: {
          "Content-Type": TYPES[extname(filename).toLowerCase()] ?? "application/octet-stream",
          ...NOT_FOUND,
        },
      });
    } catch (error) {
      if (error instanceof Response) throw error;
      notFound();
    } finally {
      await handle?.close().catch(() => undefined);
    }
  });
