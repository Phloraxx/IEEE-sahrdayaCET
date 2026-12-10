export const MOTION_EASE = [0.16, 1, 0.3, 1] as const;

export const MOTION_DURATION = {
  micro: 0.18,
  ui: 0.3,
  reveal: 0.52,
  success: 0.85,
} as const;

export function eventTitleSize(title: string): string {
  const length = title.trim().length;
  if (length > 68) return "text-[clamp(2.55rem,5.4vw,5.6rem)]";
  if (length > 38) return "text-[clamp(2.65rem,6.1vw,6.3rem)]";
  return "text-[clamp(2.8rem,6.8vw,7.2rem)]";
}
