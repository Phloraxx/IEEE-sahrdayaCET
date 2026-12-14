import { expect, test } from "@playwright/test";

test("the community entry link opens the core team chapter", async ({ page }) => {
  await page.goto("/societies");
  await page.getByRole("link", { name: "Explore communities" }).click();
  await expect(page).toHaveURL(/#core-team$/);
  await expect(page.getByRole("heading", { name: "Core team", exact: true })).toBeInViewport();
});

test("society headings and chapter links work without JavaScript", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
  try {
    await page.goto("/societies");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Societies & affinity groups");
    const index = page.getByRole("navigation", { name: "Society index" });
    await index.getByRole("link", { name: "Women in Engineering" }).click();
    await expect(page).toHaveURL(/#wie$/);
    await expect(page.locator("#wie h2")).toBeInViewport();
  } finally {
    await page.close();
  }
});

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`society navigation and chapter headings fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/societies");
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(1);
    const mobile = width < 768;
    if (mobile) await page.locator("button.sb-picker").click();
    const index = mobile ? page.getByRole("dialog") : page.getByRole("navigation", { name: "Society index" });
    await index.getByRole("link", { name: "Women in Engineering" }).click();
    await expect(page).toHaveURL(/#wie$/);
    if (mobile) await expect(index).toBeHidden();
    await expect(page.locator("#wie h2")).toBeInViewport();
    const clipped = await page.locator("main section h2").evaluateAll(nodes =>
      nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.textContent),
    );
    expect(clipped).toEqual([]);
    expect(await overflow()).toBeLessThanOrEqual(1);
  });
}
