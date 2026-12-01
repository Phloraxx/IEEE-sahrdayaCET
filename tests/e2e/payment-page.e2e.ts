import { hasSessionFixture, signIn } from "./support/session";
import { expect, test } from "@playwright/test";

const fixture = {
  registrationId: process.env.E2E_PAYMENT_REGISTRATION_ID || "",
  eventTitle: process.env.E2E_PAYMENT_EVENT_TITLE || "",
  payable: process.env.E2E_PAYMENT_PAYABLE || "",
};


test.describe("pending PayGate checkout", () => {
  test.skip(
    !hasSessionFixture() || !fixture.registrationId || !fixture.eventTitle || !fixture.payable,
    "Payment page fixture is not configured",
  );

  test("renders the stored exact PayGate v4 UPI session", async ({ page }) => {
    await signIn(page.context());
    await page.goto(`/payment/${fixture.registrationId}`);

    await expect(page.getByText("Registration / Payment")).toBeVisible();
    await expect(page.getByRole("heading", { name: fixture.eventTitle })).toBeVisible();
    await expect(page.getByText("UPI payment", { exact: true })).toBeVisible();
    await expect(page.getByText(`₹${fixture.payable}`, { exact: true })).toBeVisible();
    await expect(page.getByText(/Pay the exact amount shown/)).toBeVisible();
    await expect(page.getByRole("img", { name: "UPI payment QR code" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Check payment" })).toBeVisible();
  });
});
