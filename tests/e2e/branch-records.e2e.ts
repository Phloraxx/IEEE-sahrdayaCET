import { test, expect } from "@playwright/test";
import { signInAs } from "./support/session";
import { fixtures } from "./support/fixtures";
test("database, mail and activity are unavailable to an event volunteer", async ({
  context,
  page,
}) => {
  await signInAs(context, fixtures().personas.checkin!);
  for (const url of [
    "/admin/mail",
    "/admin/database",
    "/admin/database?table=activity",
  ])
    expect((await page.goto(url))?.status()).toBe(403);
});
test("admin record edit, audit, event mail and return path", async ({
  page,
  context,
}) => {
  await signInAs(context, "e2e-admin@example.test");
  await page.goto("/admin");
  await page.getByRole("link", { name: "Database", exact: true }).click();
  await page.getByLabel("Search records").fill("e2e-admin@example.test");
  const row = page
    .locator(".records-item > button")
    .filter({ hasText: "e2e-admin@example.test" });
  await row.click();
  const name = page.getByLabel("Display name");
  const old = await name.inputValue();
  await name.fill("Desk Test Admin");
  await page.getByText("Save name").click();
  await expect(
    page.getByRole("status").filter({ hasText: "Display name saved" }),
  ).toBeVisible();
  await expect(row).toContainText("Desk Test Admin");
  await name.fill(old);
  await page.getByText("Save name").click();
  await expect(row).toContainText(old);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("link", { name: "activity", exact: true }).click();
  await expect(page.locator(".records-item").first()).toContainText(
    "member.display_name",
  );
  const id = fixtures().events.attendance!.id;
  await page.goto(`/admin/events/${id}`);
  await page.locator("a.event-mail").click();
  await expect(page).toHaveURL(new RegExp(`mail\\?event=${id}`));
  await page.getByText("Back to event").click();
  await expect(page).toHaveURL(new RegExp(`events/${id}`));
});
test("mobile menu offers event creation and theme toggle", async ({
  page,
  context,
}) => {
  await signInAs(context, "e2e-admin@example.test");
  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto("/admin");
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator(".desk.dark")).toBeVisible();
  await page.getByLabel("More destinations").click();
  await page
    .getByRole("dialog")
    .getByRole("link", { name: "New event" })
    .click();
  await expect(page).toHaveURL(/events\/new/);
});
test("Execom lands at the scanner and cannot open management tools", async ({
  page,
  context,
}) => {
  await signInAs(context, "e2e-execom@example.test");
  await page.goto("/admin");
  await expect(page).toHaveURL(/admin\/check-in/);
  await expect(page.getByLabel("Assigned event")).toBeVisible();
  await page.getByRole("link", { name: "Schedule", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Schedule" })).toBeVisible();
  await page.getByLabel("Filter schedule").fill("not-in-calendar");
  await expect(page.getByText(/No matching events/)).toBeVisible();
  for (const path of [
    "database",
    "mail/compose",
    "events/new",
    "people",
    "finance",
    "settings",
  ]) {
    expect((await page.goto(`/admin/${path}`))?.status(), path).toBe(403);
  }
});
test("announcement review, edit, simulated delivery and history on a phone", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAs(context, "e2e-admin@example.test");
  await page.goto("/admin/mail");
  await page.getByRole("link", { name: "New announcement" }).click();
  await page
    .getByRole("combobox", { name: "Audience", exact: true })
    .click();
  await page.getByRole("option", { name:"All verified accounts" }).click();
  await page.getByLabel("Subject").fill("Meeting change");
  await page.getByLabel("Message", { exact: true }).fill("Meet in the lab.");
  await page.getByRole("button", { name: "Review announcement" }).click();
  await expect(page.getByText("Meet in the lab.")).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Subject").fill("Updated meeting time");
  await page.getByRole("button", { name: "Review announcement" }).click();
  await expect(page.locator("article strong")).toHaveText(
    "Updated meeting time",
  );
  await page.getByRole("button", { name: "Simulate delivery" }).click();
  await expect(page.getByText(/Nothing sent/)).toBeVisible();
  await page.getByText(/View delivery history/).click();
  await expect(page).toHaveURL(/announcement=/);
  const report = page.getByRole("region", { name: "Announcement report" });
  await expect(report).toContainText("simulated");
  await report.getByText("Read announcement").click();
  await expect(report).toContainText("Meet in the lab.");
  await expect(
    page
      .locator(".records-item")
      .filter({ hasText: "Updated meeting time" })
      .first(),
  ).toBeVisible();
});
