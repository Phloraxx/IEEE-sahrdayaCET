import { expect, test } from "@playwright/test";

test("desktop navigation is visible before JavaScript loads", async ({ page, browser }) => {
  await page.goto("/events");
  const origin = new URL(page.url()).origin;
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
  try {
    const baseline = await context.newPage();
    await baseline.goto(`${origin}/events`);
    const nav = baseline.getByRole("navigation", { name: "Primary navigation", exact: true });
    await expect(nav.getByRole("link", { name: "Home", exact: true })).toBeVisible();
    expect(await nav.evaluate(element => {
      for (let current: Element | null = element; current; current = current.parentElement) {
        if (Number(getComputedStyle(current).opacity) === 0) return false;
      }
      return true;
    })).toBe(true);
  } finally { await context.close(); }
});

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`discovery views fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/events", "/societies"]) {
      await page.goto(path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(1);
    }
    const index = page.getByRole("navigation", {name: "Society index"});
    if (width < 768) await page.locator(".sb-picker").click();
    await expect(index.getByRole("link", {name:/Women in Engineering/})).toBeVisible();
  });
}
