export const edition = "infinia-3";
export const modes = [
  "teaser",
  "announcement",
  "registration",
  "sold out",
  "pre-event",
  "live",
  "post-event",
  "archived",
] as const;
export type Mode = (typeof modes)[number];
export type Transition = { mode: Mode; at: string };
export function istInput(iso?: string | null) {
  return iso
    ? new Date(Date.parse(iso) + 19800000).toISOString().slice(0, 16)
    : "";
}
export function instant(local: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local)) return null;
  const time = Date.parse(`${local}+05:30`);
  if (!Number.isFinite(time)) return null;
  const iso = new Date(time).toISOString();
  return istInput(iso) === local ? iso : null;
}
export function timeline(
  schedule: Transition[],
  override: Mode | null,
  until: string | null,
  now: number,
) {
  const ordered = [...schedule].sort((a, b) => a.at.localeCompare(b.at));
  if (override && until && Date.parse(until) > now)
    return { mode: override, next: until };
  return {
    mode:
      ordered.filter((t) => Date.parse(t.at) <= now).at(-1)?.mode ?? "teaser",
    next: ordered.find((t) => Date.parse(t.at) > now)?.at ?? null,
  };
}
export type Campaign = {
  mode: Mode;
  open: boolean;
  full: boolean;
  waitlist: boolean;
  eventId?: string;
};
/** Suppress empty logistics, not instructions such as “No laptop required”. */
export function workshopRequirements(value?: string | null) {
  return value && !/^(none|n\/a|nil)[.]?$/i.test(value.trim()) ? value.trim() : "";
}

export type Participant = {
  admitted?: boolean;
  qrUnavailable?: boolean;
  certificate?: boolean;
  pending?: boolean;
  uncertain?: boolean;
  waiting?: boolean;
  offered?: boolean;
  invalid?: boolean;
  restricted?: boolean;
};
export const explore = { label: "Explore INFINIA 3.0", href: "/infinia" };
export function festivalAction(c: Campaign, p: Participant = {}) {
  const account = (label: string) => ({ label, href: "/my-infinia" });
  const register = (label: string) => ({
    label,
    href: `/register/${encodeURIComponent(c.eventId!)}`,
  });
  const completed = c.mode === "post-event" || c.mode === "archived";
  if (p.admitted) {
    if (c.mode === "live" && !p.qrUnavailable) return account("Show my ticket");
    if (completed)
      return account(
        p.certificate ? "View certificates" : "View recap and status",
      );
    return account("View my pass");
  }
  if (p.uncertain) return account("Check payment status • Do not pay twice");
  if (p.invalid) return account("View status and support");
  if (p.pending) return account("Complete payment");
  if (p.waiting || p.offered)
    return p.offered && c.open && c.waitlist && c.eventId && !p.restricted
      ? register("Claim seat before expiry")
      : account("View waitlist status");
  if (!c.open || !c.eventId || p.restricted) return explore;
  if (c.full)
    return c.waitlist
      ? register("Join waitlist")
      : { label: "Sold out • Explore INFINIA", href: "/infinia" };
  return register("Register for INFINIA");
}

// Calendar days in India. The event editor supplies the actual opening clock.
export const launch = {
  start: "2027-01-16",
  end: "2027-01-17",
  workshops: 6,
  seats: 50,
  calendar: "/infinia-3.ics",
} as const;
export const passLimit = launch.workshops * launch.seats;
export function localDay(value?: string | null) {
  return value && Number.isFinite(Date.parse(value))
    ? istInput(value).slice(0, 10)
    : "";
}
