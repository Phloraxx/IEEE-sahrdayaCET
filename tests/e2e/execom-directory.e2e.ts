import { expect, test } from "@playwright/test";
test("branch rosters have a stable home outside society listings", async ({
  page,
}) => {
  const old = await page.request.get("/full-execom", { maxRedirects: 0 });
  expect(old.status()).toBe(301);
  expect(old.headers().location).toBe("/teams");
  await page.goto("/societies#core-team");
  await expect(page).toHaveURL(/\/teams#core-team$/);
  await expect(page.locator("#core-team h2")).toBeInViewport();
  await expect(page.locator("#core-team article").first()).toBeVisible();
  await expect(
    page.locator('#core-team a[href^="tel:"],#core-team a[href^="mailto:"]'),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Explore societies" }).click();
  await expect(page).toHaveURL(/\/societies$/);
  await expect(page.locator("#core-team")).toHaveCount(0);
});
test("member bookmarks lead to the right roster", async ({ page }) => {
  const index = await (await page.request.get("/search-index.json")).json();
  const person = index.find((x: { href: string }) =>
    x.href.startsWith("/teams#member-"),
  );
  expect(person).toBeTruthy();
  const hash = person.href.slice(6);
  await page.goto(`/societies${  hash}`);
  await expect(page.locator(hash)).toContainText(person.title);
  await expect(page.locator(hash)).toBeInViewport();
});

for (const width of [390, 1440]) {
  test(`switch between Societies and Execom and use the team index at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({
      reducedMotion: width === 390 ? "reduce" : "no-preference",
    });
    await page.goto("/societies", { waitUntil: "networkidle" });
    const mode = page.getByRole("navigation", { name: "Branch directory" });
    await mode.getByRole("link", { name: "Meet the Execom" }).click();
    await expect(page).toHaveURL(/\/teams$/);
    await expect(page.locator("h1")).toHaveText("Executive committee");
    await expect(page.locator(".sb-mode [aria-current]")).toHaveText("Execom");
    await expect(page.locator(".sb-orbit .sb-halo")).toHaveCount(1);
    if (width === 390) {
      await expect(page.locator(".sb-fibres")).toHaveCSS(
        "animation-name",
        "none",
      );
      await page.locator(".sb-picker").click();
    }
    await page
      .getByRole("navigation", { name: "Team index" })
      .getByRole("link", { name: "Core team" })
      .click();
    await expect(page.locator("#core-team h2")).toBeInViewport();
    await expect(page).toHaveURL(/\/teams#core-team$/);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await mode.getByRole("link", { name: "Explore societies" }).click();
    await expect(page.locator(".sb-mode [aria-current]")).toHaveText(
      "Societies",
    );
    await expect(page.locator(".sb-orbit .sb-halo")).toHaveCount(0);
  });
}
