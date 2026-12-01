import { hasSessionFixture, signIn } from "./support/session";
import { expect, test } from "@playwright/test";

const eventId = process.env.E2E_CLOSEOUT_EVENT_ID || "";


test.describe("Event closeout workspace", () => {
  test.skip(!hasSessionFixture() || !eventId, "Closeout fixture is not configured");

  test("shows server blockers and withholds archive until reconciliation", async ({ page }) => {
    await signIn(page.context());
    await page.goto(`/admin/events/${eventId}?tab=closeout`);
    await expect(page.getByText("Closeout readiness")).toBeVisible();
    await expect(page.getByText("Finish reconciliation before archive")).toBeVisible();
    await expect(page.getByText("Pending registrations still need a final decision")).toBeVisible();
    await expect(page.getByRole("button", { name: "Archive settled event" })).toHaveCount(0);
    await expect(page.getByText("No certificate work started", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Open attendees" }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/events/${eventId}\\?tab=attendees`));
  });

  test("closeout remains usable at 390px", async ({ page }) => {
    await signIn(page.context());
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/admin/events/${eventId}?tab=closeout`);
    await expect(page.getByText("Closeout readiness")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);
  });
});
