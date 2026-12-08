import { expect, test, type Page } from "@playwright/test";
import { fixtures, requireFixture } from "./support/fixtures";
import { signInAs } from "./support/session";

async function signIn(page: Page, email: string) {
  await signInAs(page.context(), email);
}
const checkInUrl = /\/admin\/check-in(?:\?[^#]+)?$/;

test.describe("IEEE Workspace role personas", () => {
  const f = fixtures();
  const eventId = requireFixture(f.events.attendance, "the attendance event").id;
  const personas = {
    branch: requireFixture(f.personas.chair, "the chair persona"),
    checkin: requireFixture(f.personas.checkin, "the check-in persona"),
    chair: requireFixture(f.personas.chair, "the chair persona"),
    finance: requireFixture(f.personas.finance, "the finance persona"),
    content: requireFixture(f.personas.content, "the content persona"),
    registration: requireFixture(f.personas.registration, "the registration-desk persona"),
  };

  test("check-in staff can use scanner and attendee register without broader admin access", async ({ page }) => {
    await signIn(page, personas.checkin);
    await page.goto("/admin");
    await expect(page).toHaveURL(checkInUrl);
    await expect(page.getByRole("heading", { name: "Attendance console" })).toBeVisible();
    const nav = page.getByRole("complementary", { name: "IEEE Workspace navigation" });
    await expect(nav.getByRole("link", { name: "Check-in" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Registrations" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Payments" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Access & Roles" })).toHaveCount(0);

    await page.goto("/admin/registrations");
    await expect(page).toHaveURL(/\/admin\/registrations$/);
    await page.goto("/admin/access");
    await expect(page).toHaveURL(checkInUrl);
  });

  test("society chair can operate its society without platform administration", async ({ page }) => {
    await signIn(page, personas.chair);
    await page.goto("/admin/access");
    await expect(page.getByRole("heading", { name: "Access & Roles" })).toBeVisible();
    const nav = page.getByRole("complementary", { name: "IEEE Workspace navigation" });
    await expect(nav.getByRole("link", { name: "Events" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Access & Roles" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Users" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Execom" })).toHaveCount(0);
  });

  test("event finance is scoped to its event and cannot open the branch payment desk", async ({ page }) => {
    await signIn(page, personas.finance);
    await page.goto(`/admin/events/${eventId}`);
    await expect(page.getByText(/payment|finance/i).first()).toBeVisible({ timeout: 10_000 });
    const nav = page.getByRole("complementary", { name: "IEEE Workspace navigation" });
    await expect(nav.getByRole("link", { name: "Payments" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Registrations" })).toHaveCount(0);

    await page.goto("/admin/registrations");
    await expect(page).toHaveURL(/\/admin\/events$/);
    await page.goto("/admin/payments");
    await expect(page).toHaveURL(/\/admin\/events$/);
  });

  test("registration desk normalizes forbidden payment tabs and keeps attendee operations usable", async ({ page }) => {
    await signIn(page, personas.registration);

    await page.goto(`/admin/events/${eventId}?tab=payments`);
    await expect(page).toHaveURL(new RegExp(`/admin/events/${eventId}$`));
    await expect(page.getByRole("button", { name: "Payments" })).toHaveCount(0);
    await expect(page.getByText("Recorded collected", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Active seats", { exact: true }).first()).toBeVisible();

    await page.goto(`/admin/events/${eventId}?tab=attendees`);
    await expect(page).toHaveURL(new RegExp(`/admin/events/${eventId}\\?tab=attendees$`));
    await expect(page.getByText("Attendee register", { exact: true })).toBeVisible();
    await expect(page.getByText("All registration states", { exact: true })).toBeVisible();
    await expect(page.getByText("All payment states", { exact: true })).toHaveCount(0);
  });

  test("event content lands on events and cannot open registration operations", async ({ page }) => {
    await signIn(page, personas.content);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/events$/);
    await page.goto("/admin/registrations");
    await expect(page).toHaveURL(/\/admin\/events$/);
  });

  test("standalone community profile route is not exposed", async ({ page }) => {
    await signIn(page, personas.checkin);
    const response = await page.goto("/profile");
    expect(response?.status()).toBe(404);
  });

  test("mobile check-in workspace exposes the permitted drawer only", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, personas.checkin);
    await page.goto("/admin/check-in");
    await expect(page.getByRole("heading", { name: "Attendance console" })).toBeVisible();
    await page.getByRole("button", { name: "Open sidebar" }).click();
    const nav = page.getByRole("complementary", { name: "IEEE Workspace navigation" });
    await expect(nav.getByRole("link", { name: "Check-in" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Registrations" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Payments" })).toHaveCount(0);
  });
});
