import { expect, test } from "@playwright/test";
import Database from "better-sqlite3";
import { fixtures, requireFixture } from "./support/fixtures";
import { signInAs } from "./support/session";

test("INFINIA holds payment approval, supports skip and replay, and respects reduced motion", async ({
  page,
}) => {
  const f = fixtures();
  const owner = requireFixture(f.registrations.attendee, "paid ticket owner");
  const db = new Database(f.sqlitePath, { fileMustExist: true });
  // Link only the browser suite's synthetic paid registration, not a provider.
  db.prepare(
    "INSERT INTO festival_editions(id,event_id) VALUES ('infinia-3',?)",
  ).run(owner.eventId);
  try {
    await signInAs(page.context(), owner.email);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(`/payment/${owner.id}`);
    const approval = page.getByText("Payment approved", { exact: true });
    const pass = page.getByRole("heading", { name: "Your festival pass" });
    await expect(approval).toBeVisible();
    // Check the actual hold, not just the duration on the outer overlay:
    // the copy and Pip previously disappeared before the fade even began.
    await page.waitForFunction(
      () => {
        const copy = document.querySelector(".approachCopy");
        const pip = copy?.querySelector(".arrivalPip");
        const time = copy?.getAnimations()[0]?.currentTime;
        return (
          copy &&
          pip &&
          Number(time) >= 2400 &&
          getComputedStyle(copy).opacity === "1" &&
          getComputedStyle(pip).opacity === "1"
        );
      },
      undefined,
      { timeout: 4500 },
    );
    // The full-screen star flight is a second beat after the approval seal.
    const rays = page.locator(".approach i");
    await expect(rays).toHaveCount(36);
    const delays = await rays.evaluateAll((nodes) =>
      nodes.map((node) => parseFloat(getComputedStyle(node).animationDelay)),
    );
    expect(Math.min(...delays)).toBeGreaterThanOrEqual(2.7);
    expect(Math.max(...delays)).toBeLessThan(3.3);
    await expect(pass).toBeFocused({ timeout: 3000 });
    const replay = page.getByRole("button", { name: "Replay arrival" });
    await replay.click();
    await page.getByRole("button", { name: "Skip to ticket" }).click();
    await expect(pass).toBeFocused({ timeout: 1200 });
    await replay.click();
    await expect(approval).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(pass).toBeFocused({ timeout: 1200 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/payment/${owner.id}`);
    await expect(pass).toBeVisible();
    await expect(replay).toHaveCount(0);
    await expect(approval).toHaveCount(0);
  } finally {
    db.prepare(
      "DELETE FROM festival_editions WHERE id='infinia-3' AND event_id=?",
    ).run(owner.eventId);
    db.close();
  }
});
