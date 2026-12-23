import { test, expect } from "@playwright/test";

test("small screen Star Catch can be won without timing and unlocks a persistent sky", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/infinia#arcade");
  await expect(page.locator(".enhanced #gameTitle")).toHaveText("Star Catch");
  await expect(page.locator("#live .eyebrow")).toHaveText("On stage");
  await expect(page.locator("#prize")).toBeHidden();
  await page.getByRole("button", { name: "Lane 2", exact: true }).click();
  await expect(page.locator("#gems .lit")).toHaveCount(1);
  await expect(page.locator("#hint")).toHaveCSS("clip-path", "inset(50%)");
  for (let i = 1; i < 6; i++) {
    const lane = Number(
      (await page.locator("#hint").innerText()).match(/Star in lane (\d)/)?.[1],
    );
    await page
      .getByRole("button", { name: `Lane ${lane}`, exact: true })
      .click();
    await expect(page.locator("#gems .lit")).toHaveCount(i + 1);
  }
  await expect(page.locator("#prize")).toBeVisible();
  await expect(page.locator("#nova")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#prize").click();
  await expect(page.locator("#post")).toBeFocused();
  await page.reload();
  await expect(page.locator("#nova")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test("puzzle supports undo, arrow keys and five solvable levels", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/infinia#days");
  await page.locator(".enhanced #labnight").click();
  const tiles = page.locator("#board button");
  const state = () =>
    tiles.evaluateAll((els) =>
      els.map((el) => el.getAttribute("aria-pressed")),
    );
  const first = await state();
  await tiles.nth(4).press("ArrowLeft");
  await expect(tiles.nth(3)).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await state()).not.toEqual(first);
  await page.locator("#undoLight").click();
  expect(await state()).toEqual(first);
  await page.locator("#leaveboard").click();
  await page.locator("#labnight").click();
  let level = 1;
  for (const pattern of [
    [1, 4, 6],
    [0, 2, 7],
    [1, 3, 5, 7],
    [0, 2, 4, 6, 8],
    [0, 1, 3, 5, 7, 8],
  ]) {
    await expect(page.locator("#roomLevel")).toHaveText(`Level ${level++}`);
    for (const tile of pattern) await tiles.nth(tile).click();
    await expect(page.locator('#board [aria-pressed="true"]')).toHaveCount(9);
    await expect(page.locator("#resetboard")).toBeFocused();
    await page.locator("#resetboard").click();
  }
  expect(await state()).toEqual(first);
});

test("drag, pause and restart the moving arcade without losing a catch", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/infinia#arcade");
  const play = page.locator(".enhanced #startgame");
  await play.click();
  const box = (await page.locator(".lanes").boundingBox())!;
  const lane = Number(
    (await page.locator("#hint").innerText()).match(/Star in lane (\d)/)?.[1],
  );
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(
    box.x + (box.width * (lane - 0.5)) / 5,
    box.y + box.height * 0.6,
    { steps: 5 },
  );
  await page.mouse.up();
  await expect(page.locator("#gems .lit")).toHaveCount(1);
  await play.press("Escape");
  await expect(play).toHaveText("Resume");
  await play.click();
  await page
    .locator("#end")
    .evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
  await expect(play).toHaveText("Resume");
  await expect(page.locator("#gems .lit")).toHaveCount(1);
});

test.describe("arcade gestures", () => {
  test.use({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  test("arcade touch drag survives capture transfer and vertical swipes still scroll", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "Chromium touch emulation");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/infinia#arcade");
    await expect(page.locator(".enhanced #arcade")).toBeInViewport();
    await page.evaluate(() => document.fonts.ready);
    await page
      .locator("#game")
      .evaluate((el) =>
        el.scrollIntoView({ block: "center", behavior: "instant" }),
      );
    const box = (await page.locator(".lanes").boundingBox())!;
    const cd = await page.context().newCDPSession(page);
    async function swipe(dx: number, dy: number) {
      for (let i = 0; i <= 12; i++)
        await cd.send("Input.dispatchTouchEvent", {
          type: i ? "touchMove" : "touchStart",
          touchPoints: [
            {
              x: box.x + box.width / 2 + (i * dx) / 12,
              y: box.y + box.height * 0.65 + (i * dy) / 12,
              id: 1,
            },
          ],
        });
      await cd.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    }
    const initial = await page.evaluate(() => scrollY);
    await swipe(-box.width / 5, 0);
    await expect(page.locator("#gems .lit")).toHaveCount(1);
    expect(await page.evaluate(() => scrollY)).toBe(initial);
    await swipe(0, -120);
    await expect
      .poll(() => page.evaluate(() => scrollY))
      .toBeGreaterThan(initial + 30);
  });
});
