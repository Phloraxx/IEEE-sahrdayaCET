import { expect, test } from "@playwright/test";
import { fixtures, requireFixture } from "./support/fixtures";
import { signIn } from "./support/session";
test("admin corrects a profile and attendee independently", async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.goto("/admin/people");
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  const drawer = page.getByRole("dialog");
  const field = drawer.getByLabel("Display name");
  const original = await field.inputValue();
  await field.fill(`${original} A`);
  await drawer.getByRole("button", { name: "Save member" }).click();
  await expect(drawer).toBeHidden();
  await page
    .getByRole("button", { name: `${original} A`, exact: true })
    .first()
    .click();
  await expect(field).toHaveValue(`${original} A`);
  await field.fill(original);
  await drawer.getByRole("button", { name: "Save member" }).click();
  await expect(drawer).toBeHidden();
  const registration = requireFixture(
    fixtures().registrations.attendance,
    "ticket",
  );
  await page.goto(`/admin/events/registrations?detail=${registration.id}`);
  for (const name of ["Corrected Attendee", "E2E Attendee"]) {
    await drawer.getByRole("button", { name: "Edit registration" }).click();
    await drawer.getByLabel("Name on pass").fill(name);
    await drawer.getByRole("button", { name: "Save registration" }).click();
    await expect(
      drawer.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  }
});

test("filtering registrations keeps the selected member until cleared", async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.goto("/admin/events/registrations?member=test-profile");
  await page
    .getByRole("combobox", { name: "Filter by registration state" })
    .click();
  await page.getByRole("option", { name: "Confirmed" }).click();
  await expect(page).toHaveURL(/status=confirmed/);
  await expect(page).toHaveURL(/member=test-profile/);
  await page.getByRole("button", { name: /Clear member filter/ }).click();
  await expect(page).not.toHaveURL(/member=/);
  await expect(page).toHaveURL(/status=confirmed/);
});

test("admin changes a registration status from the queue and restores it", async ({
  page,
  context,
}) => {
  await signIn(context);
  const ticket = requireFixture(fixtures().registrations.attendance, "ticket");
  await page.goto(`/admin/events/registrations?detail=${ticket.id}`);
  const drawer = page.getByRole("dialog");
  const alert = page.getByRole("alertdialog");
  await drawer.getByRole("button", { name: "Cancel registration" }).click();
  await alert.getByRole("button", { name: "Cancel registration" }).click();
  await drawer
    .getByRole("button", { name: "Restore registration" })
    .click({ timeout: 6000 });
  await alert.getByRole("button", { name: "Confirm" }).click();
  await expect(
    drawer.getByRole("button", { name: "Cancel registration" }),
  ).toBeVisible();
});
