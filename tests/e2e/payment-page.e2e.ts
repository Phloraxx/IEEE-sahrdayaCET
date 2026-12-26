import { fixtures, requireFixture } from "./support/fixtures";
import { signInAs } from "./support/session";
import { expect, test } from "@playwright/test";

const f = fixtures();
const registration = requireFixture(f.registrations.pendingPayment, "the pending payment registration");
const fixture = {
  registrationId: registration.id,
  eventTitle: requireFixture(f.events.guidance?.title, "the guidance event"),
  payable: "160.37",
};


test.describe("pending PayGate checkout", () => {
  test("renders the stored exact PayGate v4 UPI session", async ({ page }) => {
    await signInAs(page.context(), registration.email);
    await page.goto(`/payment/${fixture.registrationId}`);

    await expect(page.getByText("Registration payment")).toBeVisible();
    await expect(page.getByRole("heading", { name: fixture.eventTitle })).toBeVisible();
    await expect(page.getByText("UPI payment", { exact: true })).toBeVisible();
    await expect(page.getByText(`₹${fixture.payable}`, { exact: true })).toBeVisible();
    await expect(page.getByText("₹160.00 fee + ₹0.37 gateway fees (inclusive of GST)")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/paygate|matching adjustment/i);
    await expect(page.locator('a[href^="upi:"]')).toHaveCount(0);
    await expect(page.getByRole("link", {name:"Download QR"})).toHaveAttribute("download", "upi-payment.png");
    await expect(page.getByText(/Pay the exact amount shown/)).toBeVisible();
    await expect(page.getByRole("img", { name: "UPI payment QR code" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Check payment" })).toBeVisible();
  });
});
