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
  await field.fill(`${original  } A`);
  await drawer.getByRole("button", { name: "Save member" }).click();
  await expect(drawer).toBeHidden();
  await page
    .getByRole("button", { name: `${original  } A`, exact: true })
    .first()
    .click();
  await expect(field).toHaveValue(`${original  } A`);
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
