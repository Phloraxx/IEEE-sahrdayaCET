import { expect, test, type Page } from "@playwright/test";
import { fixtures, requireFixture } from "./support/fixtures";
import { signIn, signInAs } from "./support/session";

const f = fixtures();
const event = requireFixture(f.events.attendance, "attendance event");
const registration = requireFixture(f.registrations.attendance, "ticket");

async function openRow(page: Page, id: string) {
  const trigger = page.locator(`[data-registration-row="${id}"]`).first();
  await expect(trigger).toBeVisible();
  await trigger.focus();
  await page.keyboard.press("Enter");
}

test("registration detail opens inline over the queue and closing restores filters, position and focus", async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.goto(
    `/admin/events/registrations?event=${event.id}&status=confirmed`,
  );
  await expect(
    page.getByRole("heading", { name: "Registrations" }),
  ).toBeVisible();

  await openRow(page, registration.id);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("heading", { name: "E2E Attendee", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`detail=${registration.id}`));
  await expect(page).toHaveURL(/status=confirmed/);
  await expect(page).toHaveURL(new RegExp(`event=${event.id}`));

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/detail=/);
  await expect(page).toHaveURL(/status=confirmed/);
  // Focus returns to the row that opened the detail.
  await expect(
    page.locator(`[data-registration-row="${registration.id}"]`).first(),
  ).toBeFocused();
});

test("event attendees tab opens the same inline detail without leaving the tab", async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.goto(`/admin/events/${event.id}?tab=attendees`);
  await expect(
    page.getByRole("heading", { name: "Registrations" }),
  ).toBeVisible();
  await openRow(page, registration.id);
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "E2E Attendee", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/tab=attendees/);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/tab=attendees/);
});

test("finance leads with exceptions, states it records review only, and opens the same detail", async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.goto("/admin/finance");
  await expect(page.getByText(/recording a review/i)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: /Needs review/ }),
  ).toBeVisible();
  const reviewCase = page.getByRole("button", { name: "Review case" }).first();
  if ((await reviewCase.count()) > 0) {
    await reviewCase.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/detail=/);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page).not.toHaveURL(/detail=/);
  } else {
    await expect(
      page.getByText(/No payment exceptions right now/),
    ).toBeVisible();
  }
});

test("people: one search, one-person inspector, and role consequences before save", async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.goto("/admin/people");
  await expect(page.getByLabel("Find a person")).toBeVisible();

  // The inspector presents one identity together.
  const person = page
    .locator("main")
    .getByRole("button", { name: /E2E/ })
    .first();
  if ((await person.count()) > 0) {
    await person.click();
    await expect(
      page.getByRole("heading", { name: "Edit member" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();
  }

  // Role change offers a real selector with consequences stated before saving.
  await page.getByRole("button", { name: "Change" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("New account role")).toBeVisible();
  await expect(dialog.getByText(/Same role selected/)).toBeVisible();
  await dialog.getByLabel("New account role").click();
  await page.getByRole("option", { name: /User — member/ }).click();
  // First row is the seeded platform admin themselves: demotion consequences
  // (last-admin refusal + self warning) must be stated before any save.
  await expect(dialog.getByText(/Removing admin/)).toBeVisible();
  await expect(dialog.getByText(/your own account/i)).toBeVisible();
  await page.keyboard.press("Escape");
});

test("technical: severity-ordered findings, remediation copy, destructive ops separated", async ({
  page,
  context,
}) => {
  await signIn(context);
  const response = await page.goto("/admin/settings");
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: /Findings — critical first/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: /Destructive operations — none here/ }),
  ).toBeVisible();
  await expect(
    page.getByText(/cannot delete records, rebuild the database/),
  ).toBeVisible();
});

test("check-in: camera denial is explained with manual recovery, and identity stays visible", async ({
  page,
  context,
}) => {
  await signInAs(context, f.personas.checkin!);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const error = new Error("Permission denied");
          error.name = "NotAllowedError";
          throw error;
        },
      },
    });
  });
  await page.goto("/admin/check-in", { waitUntil: "networkidle" });
  await expect(page.getByLabel("Current check-in context")).toBeVisible();
  await page.getByRole("button", { name: /Start continuous scan/ }).click();
  await expect(page.getByText(/Camera permission denied/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Enter ticket manually/ }),
  ).toBeVisible();
});

test("registration sheet preserves selected tickets and dismisses nested confirmations first", async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.goto(
    `/admin/events/registrations?event=${event.id}&status=confirmed`,
  );
  const row = page.locator(`[data-registration-row="${registration.id}"]`);
  const check = page
    .locator(".register-row")
    .filter({ has: row })
    .getByRole("checkbox");
  await check.check();
  await row.click();
  const sheet = page.getByRole("dialog", { name: "Registration details" });
  await expect(sheet).toHaveAttribute("data-side", "right");
  const cancel = sheet.getByRole("button", { name: "Cancel registration" });
  await cancel.click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
  await expect(check).toBeChecked();
});

test("reduced-motion phone sheet fits and closes to the same list", async ({
  page,
  context,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 660 });
  await signIn(context);
  await page.goto(
    `/admin/events/registrations?event=${event.id}&status=confirmed`,
  );
  await openRow(page, registration.id);
  const sheet = page.getByRole("dialog", { name: "Registration details" });
  await expect(sheet).toHaveCSS("animation-name", "none");
  expect(
    await sheet
      .locator(".record-body")
      .evaluate((node) => node.scrollWidth - node.clientWidth),
  ).toBe(0);
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/status=confirmed/);
});
