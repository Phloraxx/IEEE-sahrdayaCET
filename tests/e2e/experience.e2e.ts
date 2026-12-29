import { expect, test } from "@playwright/test";

test("Search is directly available, suggests a typo, and opens a saved plan", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
  await page.getByRole("button", { name: "Search site", exact: true }).click();
  const field = page.locator(".branch-find input");
  await expect(page.locator(".find-info")).toHaveText("Quick actions");
  await expect(page.locator("#find-list [role=option]")).toHaveCount(6);
  await field.fill("infnia");
  await page.locator(".find-hint").click();
  await expect(field).toHaveValue("infinia");
  await field.fill("my plan");
  await field.press("Enter");
  await expect(
    page.getByRole("dialog").filter({ hasText: "My plan" }),
  ).toBeVisible();
});

test("Short landscape phones keep the festival action above the dock", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/infinia");
  for (const [width, height] of [
    [568, 320],
    [667, 375],
    [740, 360],
  ] as const) {
    await page.setViewportSize({ width, height });
    const cta = await page.locator("#start .go").boundingBox();
    const dock = await page.locator(".branch-nav").boundingBox();
    expect(cta!.y + cta!.height).toBeLessThan(dock!.y);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
});

test("A phone can use the constellation to open a chapter", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/societies");
  const orbit = page.getByRole("navigation", {
    name: "Explore society constellation",
  });
  await orbit.locator('a[href="#wie"]').click();
  await expect(page).toHaveURL(/#wie$/);
  await expect(page.locator("#wie h2")).toBeInViewport();
});

test("Copy image uses the current signed artwork without native sharing", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", {
      value: {
        write: async (items: ClipboardItem[]) => {
          const blob = await items[0]!.getType("image/png");
          const card = document.querySelector<HTMLCanvasElement>("#card")!;
          const bytes = new Uint8Array(
            await (
              await new Promise<Blob>((resolve) =>
                card.toBlob((b) => resolve(b!)),
              )
            ).arrayBuffer(),
          );
          document.body.dataset.matches = String(
            new Uint8Array(await blob.arrayBuffer()).every(
              (b, i) => b === bytes[i],
            ) && bytes.byteLength === blob.size,
          );
        },
      },
    });
  });
  await page.goto("/infinia#post");
  await expect(page.locator("#sharePost")).toHaveText("Copy image");
  await page.locator("#sign").fill("Sky");
  await page.locator("#sharePost").click();
  await expect(page.locator("#cardFeedback")).toHaveText("Image copied");
  await expect(page.locator("body")).toHaveAttribute("data-matches", "true");
});
