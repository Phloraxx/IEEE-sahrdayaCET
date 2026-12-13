import { expect, test } from "@playwright/test";
import { fixtures, requireFixture } from "./support/fixtures";
import { COOKIE, signIn, signInAs } from "./support/session";
const f = fixtures();
const event = requireFixture(f.events.attendance, "attendance event");
const registration = requireFixture(f.registrations.attendance, "ticket");
test("keyboard search opens a registration, preferences survive reload and stay personal", async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.goto("/admin");
  await page.getByRole("button", { name: /Preferences for/ }).click();
  await page.getByText("Switch to dark mode").click();
  await page.getByText("Use compact rows").click();
  await page.keyboard.press("Escape");
  const response = await page.reload();
  expect(await response?.text()).toContain('data-compact="true"');
  await expect(page.locator(".desk")).toHaveClass(/dark/);
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
  await page.keyboard.press("Control+k");
  const box = page.getByRole("searchbox");
  await expect(box).toBeFocused();
  await box.fill(registration.ticketId!);
  await expect(page.getByRole("dialog").getByRole("link").first()).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("dialog").getByRole("link").first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(box).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(registration.id));
  await expect(page.getByRole("heading", { name: "E2E Attendee", exact: true })).toBeVisible();
  // The detail is inline now: close it (back to the queue) before navigating away.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  // Recent work now points at the same inline detail (queue + ?detail=), not the standalone hop.
  await expect(
    page.locator(`main a[href="/admin/events/registrations?detail=${registration.id}"]`),
  ).toBeVisible();
  await signInAs(context, f.personas.branch!);
  await page.goto("/admin");
  await expect(page.locator(".desk")).not.toHaveClass(/dark/);
  await expect(page.locator(".desk")).toHaveAttribute("data-compact", "false");
  await expect(page.getByRole("link", { name: "Finance", exact: true })).toHaveCount(0);
});
test("scan-only assignment cannot browse registrations, exports or directory", async ({ context, page }) => {
  const session = await signInAs(context, f.personas.checkin!);
  for (const url of [
    "/admin/events",
    "/admin/people?tab=execom",
    "/admin/events/registrations.csv",
    "/admin/finance",
  ]) {
    expect(
      (
        await page.request.get(url, { headers: { cookie: `${COOKIE}=${session.cookieValue}` }, maxRedirects: 0 })
      ).status(),
    ).toBe(403);
  }
  const search = await page.request.get("/admin/find?q=E2E", {
    headers: { cookie: `${COOKIE}=${session.cookieValue}` },
    maxRedirects: 0,
  });
  expect((await search.json()).results).toEqual([]);
  await page.goto("/admin/check-in", { waitUntil: "networkidle" });
  await context.setOffline(true);
  await page.getByPlaceholder("TKT-…").fill(registration.ticketId!);
  await page.getByRole("button", { name: "Record", exact: true }).click();
  await expect(page.getByText(/Nothing was sent/)).toBeVisible();
  await context.setOffline(false);
});
test("event finance opens its payment record without directory or ledger access", async ({ page, context }) => {
  const session = await signInAs(context, f.personas.finance!);
  await page.goto(`/admin/registrations/${registration.id}`);
  await expect(page.getByRole("heading", { name: "E2E Attendee" })).toBeVisible();
  expect(
    (
      await page.request.get("/admin/events/registrations", {
        headers: { cookie: `${COOKIE}=${session.cookieValue}` },
        maxRedirects: 0,
      })
    ).status(),
  ).toBe(403);
  await expect(page.getByText("Academic & membership")).toHaveCount(0);
  const outside = Object.values(f.registrations).find((r) => r.eventId !== event.id)!;
  expect(
    (
      await page.request.get(`/admin/registrations/${outside.id}`, {
        headers: { cookie: `${COOKIE}=${session.cookieValue}` },
        maxRedirects: 0,
      })
    ).status(),
  ).toBe(404);
});
test("payment queue views persist, and their CSV follows the same filters", async ({ page, context }) => {
  await signIn(context);
  await page.goto("/admin/events/registrations");
  await page.getByRole("button", { name: "Attention", exact: true }).click();
  await expect(page).toHaveURL(/attention=1/);
  await page.goto("/admin/events/registrations");
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveAttribute("href", /attention=1/);
  const session = await signInAs(context, f.personas.chair!);
  expect(
    (
      await page.request.get("/admin/events/registrations.csv?payment=paid", {
        headers: { cookie: `${COOKIE}=${session.cookieValue}` },
        maxRedirects: 0,
      })
    ).status(),
  ).toBe(403);
});

test("bulk ticket resend checks eligibility again and refuses a duplicate queue entry", async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.goto(`/admin/events/registrations?event=${event.id}`);
  const send = async () => {
    await page
      .locator(".register-row")
      .filter({ has: page.locator(`[data-registration-row="${registration.id}"]`) })
      .getByRole("checkbox")
      .check();
    await page.getByRole("button", { name: "Resend tickets (1)" }).click();
    // Bulk scope is confirmed inline (count + scope), not via window.confirm.
    await expect(page.getByText(/Queue ticket emails again for 1 attendee/)).toBeVisible();
    await page.getByRole("button", { name: "Yes, queue 1 ticket" }).click();
  };
  await send();
  await expect(page.getByText("1 ticket queued.")).toBeVisible();
  await send();
  await expect(page.getByText(/0 tickets queued/)).toContainText(registration.id);
});

test("one navigation, persisted collapse and a delayed skeleton on slow links", async ({ page, context }) => {
  await signIn(context);
  await page.goto("/admin");
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
  await expect(page.getByRole("link", { name: "Societies", exact: true })).toHaveCount(1);
  await expect(page.getByText("Your tools")).toHaveCount(0);
  await page.getByRole("button", { name: "Collapse navigation" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Expand navigation" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
  await page.route("**/admin/societies.data*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    await route.continue();
  });
  await page.getByRole("link", { name: "Societies", exact: true }).click();
  await expect(page.locator(".desk-skeleton")).toBeVisible();
  await expect(page.getByText("Loading…", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Societies" })).toBeVisible();
  await expect(page.locator(".desk-skeleton")).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("link", { name: "Events", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Events", exact: true })).toBeVisible();
  await expect(page.locator(".desk-page")).toHaveCSS("animation-name", "none");
});
