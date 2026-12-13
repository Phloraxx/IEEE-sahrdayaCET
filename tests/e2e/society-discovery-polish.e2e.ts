import { expect, test } from "@playwright/test";

test("chapter links survive reload and Back from another page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/societies", { waitUntil: "networkidle" });
  await page.locator('.sb-rail a[href="#core-team"]').click();
  await expect(page).toHaveURL(/\/societies#core-team$/);
  const title = page.locator("#core-team h2");
  await expect(title).toBeInViewport();
  await page.reload();
  await expect(title).toBeInViewport();
  await page.goto("/events");
  await page.goBack();
  await expect(title).toBeInViewport();
});

test("every desktop index link targets a distinct chapter or overview", async ({
  page,
}) => {
  await page.goto("/societies");
  const ids = await page
    .locator(".sb-chapter")
    .evaluateAll((nodes) => nodes.map((node) => node.id));
  expect(ids).toContain("core-team");
  expect(new Set(ids).size).toBe(ids.length);
  await expect(page.locator("#overview")).toHaveCount(1);
  expect(
    await page
      .locator(".sb-rail a")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))),
  ).toEqual(["#overview", ...ids.map((id) => `#${id}`)]);
});

test.describe("server-rendered society directory", () => {
  test.use({
    javaScriptEnabled: false,
    viewport: { width: 1440, height: 900 },
  });
  test("chapters remain reachable without JavaScript", async ({ page }) => {
    await page.goto("/societies");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Societies & affinity groups",
    );
    await page.locator('.sb-rail a[href="#core-team"]').click();
    await expect(page.locator("#core-team h2")).toBeInViewport();
  });
});

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`chapter headings and navigation fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/societies", { waitUntil: "networkidle" });
    const headings = page.locator(".sb-chapter h2");
    await expect(headings.first()).toBeVisible();
    expect(
      await headings.evaluateAll((nodes) =>
        nodes
          .filter(
            (node) =>
              node.scrollWidth > node.clientWidth + 1 ||
              getComputedStyle(node).textOverflow === "ellipsis",
          )
          .map((node) => node.textContent),
      ),
    ).toEqual([]);
    const picker = page.locator(".sb-picker");
    if (width < 768) await picker.click();
    const index = page.getByRole("navigation", { name: "Society index" });
    await index.getByRole("link", { name: "Core team" }).click();
    await expect(page.locator("#core-team h2")).toBeInViewport();
    if (width < 768) {
      await expect(
        page.getByRole("dialog", { name: "Societies" }),
      ).toBeHidden();
      await picker.click();
    }
    await expect(
      index.getByRole("link", { name: "Core team" }),
    ).toHaveAttribute("aria-current", "location");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
  });
}
