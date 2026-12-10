/**
 * Zod schemas for the highest-risk admin form boundaries (bounded pilot).
 *
 * Scope is deliberately narrow: the people workspace's execom save/delete
 * commands and the event settings save's private-details + payload envelope.
 * Unknown fields are rejected (`.strict()` objects): a caller sending a field
 * the command does not own gets a 400 instead of a silently ignored write.
 * Form-level fields outside a command's candidate object (e.g. the photo
 * upload) are extracted by the route before parsing and never reach here.
 *
 * Failures throw the existing `AppError` shape, so route actions keep their
 * `{ ok: false, error }` reporting unchanged.
 */
import { z } from "zod";
import { fail } from "@/server/http/errors";

function parse<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const where = issue?.path.join(".");
  fail(400, "VALIDATION_ERROR", `${label} is invalid${where ? ` (${where})` : ""}: ${issue?.message ?? "validation failed"}`);
}

const bounded = (max: number) => z.string().max(max);

export const execomSaveSchema = z.strictObject({
  name: bounded(100).min(1),
  position: bounded(100).min(1),
  department: bounded(50).optional(),
  batch: bounded(50).optional(),
  section: bounded(50).optional(),
  sectionId: bounded(100).optional(),
  // Kept as the form sends it (a digit string); the catalog owns conversion.
  order: z.string().regex(/^\d*$/, "order must be a whole number").max(10).optional(),
  linkedin: bounded(500).optional(),
  instagram: bounded(500).optional(),
  portfolio: bounded(500).optional(),
  email: bounded(254).optional(),
  phone: bounded(40).optional(),
  society: bounded(100).optional(),
  memberId: bounded(100).optional(),
});
export type ExecomSaveInput = z.infer<typeof execomSaveSchema>;

export function parseExecomSave(value: unknown): ExecomSaveInput {
  return parse(execomSaveSchema, value, "Committee member");
}

export const execomDeleteSchema = z.strictObject({
  memberId: bounded(100).min(1),
});
export type ExecomDeleteInput = z.infer<typeof execomDeleteSchema>;

export function parseExecomDelete(value: unknown): ExecomDeleteInput {
  return parse(execomDeleteSchema, value, "Committee member delete");
}

/** Mirrors the caps `savePrivateDetails` already applies downstream. */
export const eventPrivateDetailsSchema = z.strictObject({
  whatsappGroupUrl: bounded(2000).optional(),
  virtualJoinUrl: bounded(2000).optional(),
  joinInstructions: bounded(4000).optional(),
});
export type EventPrivateDetailsInput = z.infer<typeof eventPrivateDetailsSchema>;

export function parseEventPrivateDetails(value: unknown): EventPrivateDetailsInput {
  return parse(eventPrivateDetailsSchema, value, "Private event details");
}

const MAX_EVENT_SAVE_PAYLOAD_BYTES = 256 * 1024;

/**
 * Envelope check for the event editor payload. The payload's per-field rules
 * stay with `saveEventFromEditor` (the domain command); this pilot only
 * guarantees the boundary contract — a plain object of bounded size — so a
 * malformed or bloated body fails as a 400 before any write is attempted.
 */
export function parseEventSavePayload(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(400, "VALIDATION_ERROR", "Event payload is invalid: expected an object");
  }
  const serialized = JSON.stringify(value);
  if (serialized.length > MAX_EVENT_SAVE_PAYLOAD_BYTES) {
    fail(400, "VALIDATION_ERROR", "Event payload is invalid: exceeds the maximum size");
  }
  return value as Record<string, unknown>;
}
