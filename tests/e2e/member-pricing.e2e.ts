import { expect, test } from "@playwright/test";
import { fixtures, requireFixture } from "./support/fixtures";
import { signInAs } from "./support/session";

test.describe("IEEE member pricing", () => {
  test("shows the better server-calculated member or coupon price", async ({ page }) => {
    const f = fixtures();
    const event = requireFixture(f.events.guidance, "the guidance event");
    const email = requireFixture(f.personas.member, "the member persona");
    const tie = requireFixture(f.coupons.E2ETIE, "the member-price tie coupon");
    const better = requireFixture(f.coupons.E2EBETTER30, "the 30% coupon");

    const base = 200;
    const memberDiscountPercent = 20;
    const memberAmount = base * (1 - memberDiscountPercent / 100);
    const couponAmount = base * (1 - better.percent / 100);
    const memberId = "E2E-MEMBER-1234";

    await signInAs(page.context(), email);
    await page.goto(`/register/${event.id}`);
    await page.getByPlaceholder("Your full name").fill("Pricing Browser");
    await page.getByPlaceholder("+91 98765 43210").fill("9876543210");
    await page.getByPlaceholder("Your college or institution").fill("CI College");

    await page.getByText("I am an IEEE member").click();
    // The register page now explains that the discount applies to accounts with
    // current membership verification; the old "receive 20% off" sentence was
    // from the pre-verification copy. The behaviour asserted below is unchanged.
    await expect(page.getByText(`The ${memberDiscountPercent}% discount applies to accounts with current membership verification.`)).toBeVisible();
    await page.getByPlaceholder("Membership ID").fill(memberId);
    await expect(page.getByText(`IEEE member price applied · ₹${memberAmount}`)).toBeVisible();
    await expect(page.getByRole("button", { name: `Continue to payment · ₹${memberAmount}` })).toBeVisible();

    const couponInput = page.getByPlaceholder("COUPON CODE");
    await couponInput.fill(tie.code);
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText(`${tie.code} · IEEE member price applied`)).toBeVisible();
    await expect(page.getByRole("button", { name: `Continue to payment · ₹${memberAmount}` })).toBeVisible();

    await couponInput.fill(better.code);
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText(`${better.code} · ${better.percent}% off`)).toBeVisible();
    await expect(page.getByRole("button", { name: `Continue to payment · ₹${couponAmount}` })).toBeVisible();
  });
});
