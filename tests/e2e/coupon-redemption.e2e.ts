import { expect, test } from "@playwright/test";
import { fixtures, requireFixture } from "./support/fixtures";
import { signInAs } from "./support/session";

test.describe("coupon redemption", () => {
  test("previews a discount and completes a 100%-off registration", async ({ page }) => {
    const f = fixtures();
    const event = requireFixture(f.events.paid, "the paid workshop event");
    const email = requireFixture(f.personas.member, "the member persona");
    const off20 = requireFixture(f.coupons.E2EOFF20, "the 20% coupon");
    const free = requireFixture(f.coupons.E2EFREE, "the 100% coupon");
    const paidAmount = 500 * (1 - off20.percent / 100);

    await signInAs(page.context(), email);
    await page.goto(`/register/${event.id}`);
    await expect(page.getByText("Have a coupon?")).toBeVisible();
    await page.getByPlaceholder("Your full name").fill("Coupon Browser");
    await page.getByPlaceholder("+91 98765 43210").fill("9876543210");
    await page.getByPlaceholder("Your college or institution").fill("CI College");

    const couponInput = page.getByPlaceholder("COUPON CODE");
    await couponInput.fill(off20.code);
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText(`${off20.code} · ${off20.percent}% off`)).toBeVisible();
    await expect(page.getByRole("button", { name: `Continue to payment · ₹${paidAmount}` })).toBeVisible();

    await couponInput.fill(free.code);
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText(`${free.code} · ${free.percent}% off`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm free registration" })).toBeVisible();

    await page.getByText("I confirm that the information above is accurate and agree to the event terms.").click();
    await page.getByRole("button", { name: "Confirm free registration" }).click();
    await expect(page).toHaveURL(/\/ticket\//);
  });
});
