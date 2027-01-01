import { z } from "zod";
import { PROGRAMMES } from "./academic-options";
import { EMPTY_REGISTRATION_PROFILE, clearFlightProgress, flightProgressKey } from "./registration-memory";

export function newFlightProfile(accountName?: string | null) {
  return { ...EMPTY_REGISTRATION_PROFILE, name: accountName?.trim().split(/\s+/)[0] ?? "" };
}

// Allow only editable fields. Consent, account email, prices and payment state
// must never come from the browser's saved copy.
const progress = z.object({
  name: z.string(),
  phone: z.string(),
  college: z.string(),
  programmeCode: z.enum(["", ...PROGRAMMES.map(({ code }) => code)] as const),
  branch: z.string(),
  semester: z.string(),
  workshop: z.string(),
  ieeeMembershipId: z.string(),
  referral: z.string(),
  customFields: z.record(z.string(), z.string()),
  revision: z.string(),
  step: z.number().int().min(0).max(4),
});
const saved = progress.extend({ updatedAt: z.number() });
export type FlightProgress = z.infer<typeof progress>;
const week = 7 * 86400000;

export function saveFlightProgress(
  user: string,
  event: string,
  fields: FlightProgress,
) {
  try {
    const value = saved.parse({ ...fields, updatedAt: Date.now() });
    localStorage.setItem(flightProgressKey(user, event), JSON.stringify(value));
  } catch {
    /* Private browsing or full storage must not block registration. */
  }
}

export function loadFlightProgress(
  user: string,
  event: string,
  booking: {
    revision: string;
    deferred: boolean;
    choices: readonly { session_id: string; availability: string }[];
  },
) {
  try {
    const raw = localStorage.getItem(flightProgressKey(user, event));
    if (!raw) return null;
    const value = saved.parse(JSON.parse(raw));
    if (Date.now() - value.updatedAt >= week || value.updatedAt > Date.now()) {
      clearFlightProgress(user, event);
      return null;
    }
    if (value.revision !== booking.revision) {
      // Don't carry hidden answers or old workshop selections into a changed form.
      value.customFields = {};
      value.workshop = "";
      value.step = 0;
    }
    if (
      !booking.choices.some(
        (t) => t.session_id === value.workshop && t.availability !== "Full",
      )
    ) {
      value.workshop = "";
      if (!booking.deferred) value.step = Math.min(2, value.step);
    }
    return value;
  } catch {
    clearFlightProgress(user, event);
    return null;
  }
}
