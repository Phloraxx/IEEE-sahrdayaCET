import { expect, test } from "@playwright/test";
import { signIn } from "./support/session";
import { fixtures, requireFixture } from "./support/fixtures";

const eventId = requireFixture(fixtures().events.qualified?.id, "the qualification-locked event");


test.describe("Attendance qualification closeout", () => {

  test("shows locked qualification consistently across attendance and certificates", async ({ page }) => {
    await signIn(page.context());

    await page.goto(`/admin/events/${eventId}?tab=attendance`);
    await expect(page.getByText("Certificate attendance locked · v2", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add session" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reopen", exact: true })).toBeVisible();

    await page.goto(`/admin/events/${eventId}?tab=certificates`);
    await page.getByRole("button", { name: /Recipients/ }).click();
    await expect(page.getByText("Attendance qualification is locked at version 2 with 1 required session.", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Attendance qualified/ })).toBeEnabled();

    // The closeout half of this case lived on `?tab=closeout`, which the admin
    // event page cannot reach because the operations API no longer returns
    // `operations.closeout` (see the note in event-closeout.e2e.ts). The
    // attendance and certificate surfaces are the ones the page does promise.
  });
});
