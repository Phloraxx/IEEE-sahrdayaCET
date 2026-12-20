import { expect, test } from "@playwright/test";

test.describe("public reduced motion", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("keeps Home identity while stopping continuous decorative motion", async ({ page }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);

    await expect(page.getByRole("heading", { level: 1, name: "IEEE Sahrdaya Student Branch", exact: true })).toBeVisible();
    await expect(page.locator("[data-stars-background]").first()).toBeVisible();
    // The redesign deliberately has one markup tree: reduced motion only stops
    // the automatic cruise, it no longer swaps in a static variant. So the
    // contract is the live track being attached and its transform staying put.
    const track = page.locator("[data-home-execom-track]");
    await expect(track).toHaveCount(1);
    const transformBefore = await track.evaluate((node) => getComputedStyle(node).transform);
    await page.waitForTimeout(900);
    expect(await track.evaluate((node) => getComputedStyle(node).transform)).toBe(transformBefore);
    await expect(page.locator("[data-shooting-stars] rect")).toHaveCount(0);
  });
});