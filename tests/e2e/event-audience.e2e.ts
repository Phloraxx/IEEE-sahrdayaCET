import { expect, test } from "@playwright/test";
import { fixtures, requireFixture } from "./support/fixtures";
import { signInAs } from "./support/session";

test.describe("event audience registration UX", () => {
  test("shows only eligible academic options for a restricted event", async ({ page }) => {
    const f = fixtures();
    const event = requireFixture(f.events.restricted, "the restricted event");
    const email = requireFixture(f.personas.member, "the member persona");

    await signInAs(page.context(), email);
    await page.goto(`/register/${event.id}`);

    await expect(page.getByText(event.title)).toBeVisible();
    const programme = page.getByLabel("Programme or branch *");
    const semester = page.getByLabel("Semester *");
    await expect(programme).toBeVisible();
    await expect(semester).toBeVisible();
    // A restricted event exposes exactly the eligible value plus the placeholder.
    await expect(programme.locator("option")).toHaveCount(2);
    await expect(semester.locator("option")).toHaveCount(2);
    await expect(programme).toContainText("Electrical & Electronics Engineering");
    await expect(semester).toContainText("S6 · Year 3");

    await programme.selectOption("EEE");
    await semester.selectOption("S6");
    await expect(programme).toHaveValue("EEE");
    await expect(semester).toHaveValue("S6");
  });
});
