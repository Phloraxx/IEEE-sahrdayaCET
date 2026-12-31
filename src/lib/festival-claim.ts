// A declaration for this one pass, not verification of an IEEE account.
export const memberPattern = /^\d{8,9}$/;
export const referralPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
export function claimError(id: unknown, referral: unknown) {
  if (typeof id !== "string" || (id && !memberPattern.test(id)))
    return "Enter your 8 or 9 digit IEEE membership ID, or leave it blank.";
  if (
    typeof referral !== "string" ||
    (referral && !referralPattern.test(referral))
  )
    return "Use up to 32 letters, numbers, dashes or underscores for the referral code.";
  return "";
}

/** Allow international numbers and common formatting, not pasted prose. */
export function festivalPhone(input: unknown): boolean {
  if (typeof input !== "string" || !/^\+?[\d ()-]+$/.test(input.trim())) return false;
  const digits = input.replace(/\D/g, "");
  return /^\d{10,15}$/.test(digits) && !/^0+$/.test(digits);
}

// Only propagate booking choices, never arbitrary landing-page parameters.
export function registrationLink(path: string, search: string, workshop?: string) {
  if (!path.startsWith("/register/")) return path;
  const params = new URLSearchParams();
  const ref = new URLSearchParams(search).get("ref")?.trim();
  if (ref && referralPattern.test(ref)) params.set("ref", ref.toUpperCase());
  if (workshop) params.set("workshop", workshop);
  return params.size ? `${path}?${params}` : path;
}
