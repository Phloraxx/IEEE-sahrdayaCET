/**
 * One image, one column. The single implementation of "store these bytes".
 *
 * Extracted from the upload route so a route action can call it in the same
 * request that saves the row, and the browser endpoint stays for the surfaces
 * that genuinely upload from the client (the certificate studio, a profile
 * avatar). Both paths authorize, sniff, write, update the column, audit and
 * unlink the replaced file through this function.
 */
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { query, withTransaction } from "@/lib/db.server";
import { getEnv } from "@/lib/env.server";
import { auditCollectionWrite } from "@/server/admin/audit-collection";
import { hasCapability, hasEventCapability, type Actor } from "@/server/authz/capabilities";
import { loadAssignments, WorkspaceError } from "@/server/workspace/service";
import { resolveContainedUploadPath, safeUnlinkUpload } from "@/server/uploads/paths";
import { imageExceedsDimensionLimit, MAX_IMAGE_DIMENSION, normalizeDeclaredImageType, sniffImageMime } from "@/server/uploads/sniff";

/** Collection -> uploads subdirectory + the file columns it exposes. */
export const UPLOADABLE = {
  events: { dir: "events", table: "events", fields: ["banner"] },
  societies: { dir: "societies", table: "societies", fields: ["logo", "banner"] },
  execom: { dir: "execom", table: "execom", fields: ["photo"] },
  users: { dir: "users", table: "users", fields: ["avatar"] },
} as const;

export type UploadCollection = keyof typeof UPLOADABLE;

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** Extension for the type the *bytes* are, never the type the client claimed. */
const EXTENSIONS: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

function fail(status: number, code: string, message: string): never {
  throw new WorkspaceError(status, code, message);
}

/** Who may write this column of this row? */
async function authorize(actor: Actor, collection: UploadCollection, recordId: string): Promise<void> {
  const assignments = await loadAssignments(actor.id);

  if (collection === "users") {
    // A user may replace their own avatar; an admin may replace anyone's.
    if (actor.role !== "admin" && actor.id !== recordId) {
      fail(404, "RECORD_NOT_FOUND", "The requested resource wasn't found.");
    }
    return;
  }

  if (collection === "societies") {
    if (hasCapability(actor, "societies.edit", {}, assignments)) return;
    fail(403, "FORBIDDEN", "You cannot edit this society");
  }

  if (collection === "execom") {
    if (hasCapability(actor, "execom.manage", {}, assignments)) return;
    fail(403, "FORBIDDEN", "You cannot edit the executive committee");
  }

  if (collection === "events") {
    const found = await query<{ id: string; society_id: string | null }>(
      "SELECT id, society_id FROM events WHERE id = ?",
      [recordId],
    );
    const event = found.rows[0];
    if (!event) fail(404, "RECORD_NOT_FOUND", "The requested resource wasn't found.");
    if (hasEventCapability(actor, "events.edit", { id: event.id, societyId: event.society_id }, assignments)) {
      return;
    }
    fail(403, "FORBIDDEN", "You cannot edit this event");
  }

  fail(403, "FORBIDDEN", "You cannot upload here");
}

export interface StoreUploadInput {
  actor: Actor;
  collection: string;
  recordId: string;
  field: string;
  file: File;
}

/**
 * Validate, store and point the row at the new file.
 *
 * Returns the stored filename, or throws an `AppError` describing why nothing
 * was written. The row update and its audit row share one transaction.
 */
export async function storeImageUpload({ actor, collection, recordId, field, file }: StoreUploadInput): Promise<{ filename: string; url: string }> {
  const spec = UPLOADABLE[collection as UploadCollection];
  if (!spec || !(spec.fields as readonly string[]).includes(field)) {
    fail(404, "UNKNOWN_UPLOAD_TARGET", "Unknown upload target");
  }
  if (!/^[0-9a-f-]{36}$/i.test(recordId)) {
    fail(404, "UNKNOWN_UPLOAD_TARGET", "Unknown upload target");
  }
  await authorize(actor, collection as UploadCollection, recordId);

  // `spec.table` and `field` are the hard-coded allow-list above, never the
  // request; the regex is a second, independent guard.
  if (!/^[a-z_]+$/.test(spec.table) || !/^[a-z_]+$/.test(field)) {
    fail(404, "UNKNOWN_UPLOAD_TARGET", "Unknown upload target");
  }

  // pi-lens-ignore: sql-injection — table and column come from UPLOADABLE
  // (hard-coded) and are re-checked against an identifier regex; the id is bound.
  const row = await query<Record<string, unknown>>(`SELECT * FROM ${spec.table} WHERE id = ?`, [recordId]);
  const before = row.rows[0];
  if (!before) fail(404, "RECORD_NOT_FOUND", "The requested resource wasn't found.");

  if (file.size === 0) fail(400, "EMPTY_FILE", "The file is empty");
  if (file.size > MAX_UPLOAD_BYTES) fail(413, "UPLOAD_TOO_LARGE", "The file is larger than 5 MB");

  const buffer = Buffer.from(await file.arrayBuffer());
  // The declared type is only a hint; the bytes decide. This is what stops an
  // SVG or an HTML polyglot declared as `image/png` from reaching `sharp`
  // (and librsvg) at all.
  const sniffed = sniffImageMime(buffer);
  const declared = normalizeDeclaredImageType(file.type);
  if (!sniffed) fail(415, "UNSUPPORTED_IMAGE", "The file is not a PNG, JPEG, WebP or GIF image");
  if (declared && declared !== sniffed) fail(415, "MIME_MISMATCH", "The file content does not match its declared type");
  // Header-claimed dimensions, mirroring the certificate-artwork cap: a
  // small file can claim a huge canvas and burn CPU in the resize path.
  if (imageExceedsDimensionLimit(buffer)) {
    fail(413, "IMAGE_TOO_LARGE", `The image is larger than ${MAX_IMAGE_DIMENSION}px on a side`);
  }

  const extension = EXTENSIONS[sniffed];
  const filename = `${randomUUID()}${extension}`;
  const uploadsDir = resolve(getEnv().UPLOADS_DIR);
  const targetPath = resolveContainedUploadPath(uploadsDir, [spec.dir, recordId, filename]);
  if (!targetPath) fail(404, "UNKNOWN_UPLOAD_TARGET", "Unknown upload target");

  await mkdir(dirname(targetPath), { recursive: true });
  await writeFile(targetPath, buffer);

  const previous = String(before[field] ?? "");
  // pi-lens-ignore: sql-injection — same allow-listed identifiers as above.
  await withTransaction(async () => {
    const result = await query<Record<string, unknown>>(
      `UPDATE ${spec.table} SET ${field} = ? WHERE id = ? RETURNING *`,
      [filename, recordId],
    );
    await auditCollectionWrite({
      actorId: actor.id,
      collection,
      kind: "update",
      row: result.rows[0] ?? { ...before, [field]: filename },
      before,
      changed: [field],
    });
  });

  // Best effort: a leftover file is harmless, a failed save is not.
  if (previous && previous !== filename) {
    await safeUnlinkUpload(uploadsDir, [spec.dir, recordId], previous);
  }

  return { filename, url: `/files/${spec.dir}/${recordId}/${filename}` };
}
