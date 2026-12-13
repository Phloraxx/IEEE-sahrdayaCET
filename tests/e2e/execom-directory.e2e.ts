import { expect, test } from "@playwright/test";

test("legacy directory opens the first team and contacts are actionable", async ({
  page,
}) => {
  const legacy = await page.request.get("/full-execom", { maxRedirects: 0 });
  expect(legacy.status()).toBe(301);
  expect(legacy.headers().location).toBe("/societies#core-team");
  await page.goto("/full-execom?view=roster");
  await expect(page).toHaveURL(/societies#core-team$/);
  await expect(page.locator(".sb-chapter").first()).toHaveAttribute(
    "id",
    "core-team",
  );
  await expect(page.locator("#core-team h2")).toBeInViewport();
  await expect(page.locator("#core-team .sb-badge").first()).toHaveText(
    "Chairperson",
  );
  await expect(
    page.locator(
      '#core-team [role="listitem"] a[href="mailto:portfolio@example.test"]',
    ),
  ).toBeVisible();
  await expect(page.locator("#wie .sb-badge")).toHaveCount(0);
  await expect(
    page.locator('#wie a[href="mailto:sneha@example.test"]'),
  ).toBeVisible();
  await expect(page.locator('#wie a[href="tel:+919000000004"]')).toBeVisible();
  await expect(page.locator('a[href="/full-execom"]')).toHaveCount(0);
});

test("mobile marquee scrolls automatically and the grey rail opens below its trigger", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/societies#core-team", { waitUntil: "networkidle" });
  await expect(page.locator("#core-team button")).toHaveCount(0);
  const track = page.locator('#core-team [role="list"]');
  const position = () => track.evaluate((el) => getComputedStyle(el).transform);
  const start = await position();
  await expect.poll(position).not.toBe(start);
  const picker = page.locator(".sb-picker");
  await picker.click();
  const dialog = page.getByRole("dialog", { name: "Societies" });
  await expect(dialog).toHaveCSS("background-color", "rgb(41, 41, 41)");
  await expect(dialog.locator("[aria-current]")).toHaveText("Core team");
  await expect
    .poll(async () => {
      const panel = await dialog.boundingBox();
      const trigger = await picker.boundingBox();
      return Math.round(panel!.y - trigger!.y - trigger!.height);
    })
    .toBe(14);
  await picker.click();
  await expect(dialog).toBeHidden();
});
