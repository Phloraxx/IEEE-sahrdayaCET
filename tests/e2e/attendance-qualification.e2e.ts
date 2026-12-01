import { expect, test } from "@playwright/test";
import { hasSessionFixture, signIn } from "./support/session";

const eventId = process.env.E2E_ATTENDANCE_QUALIFICATION_EVENT_ID || "";


test.describe("Attendance qualification closeout", () => {
  test.skip(!hasSessionFixture() || !eventId, "Attendance qualification fixture is not configured");

  test("shows locked qualification consistently across attendance, certificates and closeout", async ({ page }) => {
    await signIn(page.context());

    await page.goto(`/admin/events/${eventId}?tab=attendance`);
    await expect(page.getByText("Certificate attendance locked · v2", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add session" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reopen", exact: true })).toBeVisible();

    await page.goto(`/admin/events/${eventId}?tab=certificates`);
    await expect(page.getByText("Attendance qualification is locked at version 2 with 1 required session.", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Attendance qualified/ })).toBeEnabled();

    await page.goto(`/admin/events/${eventId}?tab=closeout`);
    const lockedQualificationLabels = page.getByText("Locked · v2", { exact: true });
    await expect(lockedQualificationLabels).toHaveCount(2);
    await expect(lockedQualificationLabels.first()).toBeVisible();
    await expect(page.getByText("2 certificate records issued", { exact: true })).toBeVisible();
    await expect(page.getByText("2 issued records", { exact: true })).toBeVisible();
    await expect(page.getByText(/never block archive/i)).toBeVisible();
  });
});
