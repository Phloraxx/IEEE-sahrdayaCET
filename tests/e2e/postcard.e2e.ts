import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("personalised PNG matches the preview and the name stays out of storage", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/infinia#post");
  await expect(page.locator(".enhanced #post input")).toHaveCount(1);
  await expect(page.locator("#card")).toHaveAccessibleName(/Dusk sky/);
  await page.locator("#sign").fill("Juno");
  await expect(page.locator("#orbit")).toBeHidden();
  await expect(page.locator("#nova")).toBeHidden();
  await page.getByRole("button", { name: "Midnight", exact: true }).click();
  const card = page.locator("#card");
  await expect(card).toHaveAccessibleName(/Midnight sky.*Juno/);
  const pending = page.waitForEvent("download");
  await page.locator("#download").click();
  const file = await pending;
  const bytes = await readFile(await file.path());
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([
    1800, 1200,
  ]);
  const expected = await card.evaluate((el: HTMLCanvasElement) =>
    el.toDataURL().slice("data:image/png;base64,".length),
  );
  expect(bytes.equals(Buffer.from(expected, "base64"))).toBe(true);
  expect(
    await page.evaluate(() =>
      JSON.stringify([localStorage, sessionStorage, location.href]),
    ),
  ).not.toMatch(/Juno/);
  await page.reload();
  await expect(page.locator(".enhanced #sign")).toHaveValue("");
  await expect(page.locator("#card")).not.toHaveAccessibleName(/Juno/);
});

test("reward skies fit a narrow phone and a cancelled share leaves Save available", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.addInitScript(() => {
    localStorage.setItem("infinia-sky-3", "[0,1,2]");
    localStorage.setItem(
      "ieee-infinia-3-flight-v1",
      JSON.stringify({ stamps: ["stars"] }),
    );
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "share", {
      value: async ({ files }: ShareData) => {
        document.body.dataset.shared = files?.[0]?.type;
        throw new DOMException("Cancelled", "AbortError");
      },
    });
  });
  await page.goto("/infinia#post");
  await page.locator(".enhanced #orbit").click();
  await expect(page.locator("#card")).toHaveAccessibleName(/Orbit sky/);
  const swatches = await page
    .locator("#post .buttons button:visible")
    .evaluateAll((items) => items.map((el) => el.getBoundingClientRect().top));
  expect(swatches).toHaveLength(5);
  expect(new Set(swatches).size).toBe(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await page.locator("#sharePost").click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-shared",
    "image/png",
  );
  await expect(page.locator("#download")).toBeEnabled();
  await expect(page.locator("#cardFeedback")).toBeEmpty();
});
