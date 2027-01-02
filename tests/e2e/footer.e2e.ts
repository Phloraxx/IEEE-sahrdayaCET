import { expect, test } from "@playwright/test";

for (const width of [390, 1440]) {
  test(`branch profiles and INFINIA-only co-credit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const path of ["/infinia", "/"]) {
      await page.goto(path);
      const footer = page.locator("footer").filter({ hasText: "Sourav P Bijoy" });
      await expect(footer).toBeVisible();
      if (path === "/infinia") {
        await expect(footer).toContainText("Aradhana 🌹");
      } else {
        await expect(footer).not.toContainText("Aradhana");
      }
      await expect(footer.getByRole("link", { name: "Instagram" })).toHaveAttribute("href", "https://www.instagram.com/ieeesahrdaya/");
      await expect(footer.getByRole("link", { name: "LinkedIn" })).toHaveAttribute("href", "https://www.linkedin.com/company/ieeesahrdaya/");
    }
  });
}
