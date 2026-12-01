import { describe, expect, it } from "vitest";

import { legacyCheckInAction } from "@/features/admin/events/event-operations-components";

const base = {
  canCheckIn: true,
  sessionAttendanceActive: false,
  eventCheckInActive: true,
  checkedIn: false,
  registrationStatus: "confirmed",
};

/**
 * `legacyCheckInAction` decides whether the operations row offers a plain
 * check-in button for the whole event. Session attendance supersedes it, and a
 * registration that is not confirmed can never be checked in.
 */
describe("event operations check-in", () => {
  it("offers check-in for a confirmed, unchecked-in registration", () => {
    expect(legacyCheckInAction(base)).toBe("check-in");
  });

  it("hides check-in once the attendee is checked in", () => {
    expect(legacyCheckInAction({ ...base, checkedIn: true })).toBeNull();
  });

  it("defers to session attendance when a session is active", () => {
    expect(legacyCheckInAction({ ...base, sessionAttendanceActive: true })).toBeNull();
  });

  it("hides check-in when event check-in is closed", () => {
    expect(legacyCheckInAction({ ...base, eventCheckInActive: false })).toBeNull();
  });

  it("requires the check-in capability", () => {
    expect(legacyCheckInAction({ ...base, canCheckIn: false })).toBeNull();
  });

  it("refuses a registration that is not confirmed", () => {
    expect(legacyCheckInAction({ ...base, registrationStatus: "pending" })).toBeNull();
    expect(legacyCheckInAction({ ...base, registrationStatus: "cancelled" })).toBeNull();
  });
});
