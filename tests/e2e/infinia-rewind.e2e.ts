import { expect, test } from "@playwright/test";

test("Rewind labels each edition, plays silent clips and respects page motion", async ({
  page,
}) => {
  await page.goto("/infinia#rewind");
  const reel = page.locator("#rewind");
  await expect(reel).toHaveAttribute("data-running", "");
  await expect(reel.locator(".rewind-mark")).toContainText("Rewind");
  await expect(reel.locator(".rewind-sticker")).toBeVisible();
  await expect(reel.locator(".rewind-window canvas")).toBeVisible();
  await expect(reel.locator(".rewind-year")).toHaveText("2025");
  await expect(reel.locator(".rewind-year")).toHaveText("2024");
  await expect(reel.locator("video")).toHaveAttribute("src", /2024-rc\.webm/);
  // Swipe back through the opener to the lantern at the end of the loop.
  const box = (await reel.boundingBox())!;
  for (const year of ["2025", "2024"]) {
    await page.mouse.move(box.x + 100, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 290, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(reel.locator(".rewind-year")).toHaveText(year);
  }
  const lantern = reel.locator("video");
  await expect(lantern).toHaveAttribute("src", /2024-lantern.webm/);
  await expect
    .poll(() =>
      lantern.evaluate((v: HTMLVideoElement) => v.muted && v.currentTime > 0),
    )
    .toBe(true);
  await expect(reel.locator(".rewind-frame img")).toBeHidden();
  await page.locator("#motion").click();
  await reel.scrollIntoViewIfNeeded();
  await expect(reel).not.toHaveAttribute("data-running", "");
  await expect(lantern).toHaveJSProperty("paused", true);
});

test("Rewind on mobile: tap, swipe and reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/infinia#rewind");
  const reel = page.locator("#rewind");
  await expect(reel.locator("img.rewind-photo")).toHaveCount(1);
  const bounds = (await reel.boundingBox())!;
  for (const item of [".rewind-mark", ".rewind-year", ".rewind-sticker"]) {
    const rect = (await reel.locator(item).boundingBox())!;
    expect(rect.x).toBeGreaterThanOrEqual(bounds.x);
    expect(rect.x + rect.width).toBeLessThanOrEqual(bounds.x + bounds.width);
    expect(rect.y + rect.height).toBeLessThanOrEqual(bounds.y + bounds.height);
  }
  await reel.click();
  await expect(reel.locator(".rewind-year")).toHaveText("2024");
  await expect(reel.locator("video,button")).toHaveCount(0);
  const box = (await reel.boundingBox())!;
  await page.mouse.move(box.x + 90, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 290, box.y + 200, { steps: 4 });
  await page.mouse.up();
  await expect(reel.locator(".rewind-year")).toHaveText("2025");
  await expect(reel).not.toHaveAttribute("data-running", "");
});

test("Rewind wipes both rows of the print, not just its lower right corner", async ({
  page,
}) => {
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.goto("/infinia#rewind");
  const reel = page.locator("#rewind");
  await expect(reel).toHaveAttribute("data-running", "");
  // Fast-forward to the first automatic advance, then sample the wipe midway.
  await page.clock.pauseAt(now + 60_000);
  await expect(reel.locator(".rewind-frame img")).toHaveAttribute(
    "src",
    /2024-rc\.webp/,
  );
  await page.clock.runFor(470);
  const corners = await reel
    .locator("canvas")
    .evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext("2d")!;
      const alpha = (x: number, y: number) =>
        ctx.getImageData(x, y, 1, 1).data[3];
      const right = canvas.width - 4,
        bottom = canvas.height - 4;
      return [
        alpha(3, 3),
        alpha(3, bottom),
        alpha(right, 3),
        alpha(right, bottom),
      ];
    });
  expect(corners).toEqual([0, 0, 255, 255]);
  await page.clock.runFor(450);
  await expect(reel.locator("canvas")).toHaveJSProperty("width", 0);
});
