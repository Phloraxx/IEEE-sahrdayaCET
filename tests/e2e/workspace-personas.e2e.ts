import { expect, test, type Page } from "@playwright/test";
import { fixtures, requireFixture } from "./support/fixtures";
import { signInAs } from "./support/session";

async function signIn(page: Page, email: string) {
  await signInAs(page.context(), email);
}
const checkInUrl = /\/admin\/check-in(?:\?[^#]+)?$/;
const nav = (page: Page) => page.getByRole("complementary", { name: "IEEE Workspace navigation" });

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

  test("check-in staff can use the scanner without broader workspace access", async ({ page }) => {
    await signIn(page, personas.checkin);

    // Their workspace is one tool; the overview is not part of it.
    await page.goto("/admin");
    await expect(page).toHaveURL(checkInUrl);
    await expect(page.getByRole("heading", { name: "Attendance console" })).toBeVisible();

    const workspaceNav = nav(page);
    await expect(workspaceNav.getByRole("link", { name: "Check-in" })).toBeVisible();
    await expect(workspaceNav.getByRole("link", { name: "Finance" })).toHaveCount(0);
    await expect(workspaceNav.getByRole("link", { name: "Settings" })).toHaveCount(0);

    // A branch-wide destination refuses them on the server, not in the browser.
    const finance = await page.goto("/admin/finance");
    expect(finance?.status()).toBe(403);
    const settings = await page.goto("/admin/settings");
    expect(settings?.status()).toBe(403);
  });

  test("society chair can operate its society without platform administration", async ({ page }) => {
    await signIn(page, personas.chair);

    await page.goto("/admin/people?tab=access");
    await expect(page.getByRole("heading", { name: "People" })).toBeVisible();
    const workspaceNav = nav(page);
    await expect(workspaceNav.getByRole("link", { name: "Events" })).toBeVisible();
    await expect(workspaceNav.getByRole("link", { name: "Societies" })).toBeVisible();
    // Branch-level tooling is not theirs.
    await expect(workspaceNav.getByRole("link", { name: "Finance" })).toHaveCount(0);
    await expect(workspaceNav.getByRole("link", { name: "Settings" })).toHaveCount(0);

    // The account directory is administrator-only by policy, and the tab says so
    // rather than rendering an empty list.
    await page.goto("/admin/people");
    await expect(page.getByText(/available to branch administrators only/i)).toBeVisible();
  });

  test("event finance is scoped to its event and cannot open the branch money desk", async ({ page }) => {
    await signIn(page, personas.finance);

    await page.goto(`/admin/events/${eventId}?tab=payments`);
    await expect(page.getByText(/payment exceptions/i).first()).toBeVisible({ timeout: 10_000 });

    const workspaceNav = nav(page);
    await expect(workspaceNav.getByRole("link", { name: "Finance" })).toHaveCount(0);

    // The branch desk is a branch capability. An event finance manager is refused
    // by the loader that owns that rule.
    const branchDesk = await page.goto("/admin/finance");
    expect(branchDesk?.status()).toBe(403);
  });

  test("registration desk cannot open the payment tab and keeps attendee operations", async ({ page }) => {
    await signIn(page, personas.registration);

    // The tab is not in this caller's workspace, so the URL is normalised to the
    // one it is: sharing the link cannot show a screen the caller cannot use.
    await page.goto(`/admin/events/${eventId}?tab=payments`);
    await expect(page).toHaveURL(new RegExp(`/admin/events/${eventId}$`));
    await expect(page.getByText("Registered", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Not yet arrived", { exact: true })).toBeVisible();
    await expect(page.getByText("Recorded collected", { exact: true })).toHaveCount(0);

    await page.goto(`/admin/events/${eventId}?tab=attendees`);
    await expect(page).toHaveURL(new RegExp(`/admin/events/${eventId}\\?tab=attendees$`));
    await expect(page.getByText("Attendee register", { exact: true })).toBeVisible();
    await expect(page.getByText("All registration states", { exact: true })).toBeVisible();
  });

  test("event content lands on events and cannot open registration operations", async ({ page }) => {
    await signIn(page, personas.content);
    await page.goto("/admin");
    await expect(page).not.toHaveURL(/\/admin\/check-in/);

    const registrations = await page.goto("/admin/events/registrations");
    expect(registrations?.status()).toBe(403);
  });

  test("standalone community profile route is not exposed", async ({ page }) => {
    await signIn(page, personas.checkin);
    const response = await page.goto("/profile");
    expect(response?.status()).toBe(404);
  });

  test("mobile check-in workspace exposes the permitted bottom nav only", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, personas.checkin);
    await page.goto("/admin/check-in");
    await expect(page.getByRole("heading", { name: "Attendance console" })).toBeVisible();
    // At phone width the bottom nav replaces the rail/drawer entirely.
    await expect(page.getByRole("button", { name: "Open sidebar" })).toHaveCount(0);
    const bottomNav = page.getByRole("navigation", { name: "Primary" });
    await expect(bottomNav.getByRole("link", { name: "Check-in" })).toBeVisible();
    await expect(bottomNav.getByRole("link", { name: "Finance" })).toHaveCount(0);
  });

  test("a retired workspace address redirects without disclosing access", async ({ page }) => {
    await signIn(page, personas.checkin);
    await page.goto("/admin/payments");
    // The redirect happens before any authorization decision: it describes the
    // address, not the caller.
    expect(new URL(page.url()).pathname).toBe("/admin/finance");
    expect(await page.locator("body").textContent()).not.toMatch(/payment desk/i);
  });
});
