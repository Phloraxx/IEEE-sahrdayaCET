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
    await expect(page.getByText("₹160.00 fee + ₹0.37 matching adjustment")).toBeVisible();
    await expect(page.getByText(/Pay the exact amount shown/)).toBeVisible();
    await expect(page.getByRole("img", { name: "UPI payment QR code" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Check payment" })).toBeVisible();
  });
});
