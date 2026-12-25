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
