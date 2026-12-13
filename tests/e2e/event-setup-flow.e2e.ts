import { expect, test } from "@playwright/test";
import { fixtures, requireFixture } from "./support/fixtures";
import { signInAs } from "./support/session";

test.describe("event setup UX", () => {
  test("creates a draft and configures registration and fees", async ({ page }, testInfo) => {
    const f = fixtures();
    const branchEmail = requireFixture(f.personas.branch, "the branch organizer persona");
    const societyId = requireFixture(f.societies["ieee-sb"]?.id, "the IEEE SB society");
    await signInAs(page.context(), branchEmail);
    await page.goto(`/admin/events/new?society=${societyId}`);
    await expect(page.getByText("Give the event its essentials.")).toBeVisible();
    await page.locator("#draft-title").fill("Event Setup UX Test");
    const futureIst = new Date(Date.now() + 24 * 60 * 60 * 1000 + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 16);
    await page.locator("#draft-date").fill(futureIst);
    await page.locator("#draft-venue").fill("UX Lab");
    await page.getByRole("button", { name: "Create draft & continue" }).click();
    // A new draft lands in the event workspace, on its settings tab.
    await expect(page).toHaveURL(/\/admin\/events\/[^/]+\?tab=settings/);
    await expect(page.getByRole("heading", { name: "Event setup" })).toBeVisible();

    const match = page.url().match(/\/admin\/events\/([^/?]+)/);
    expect(match?.[1]).toBeTruthy();
    const eventId = match![1];
    await page.screenshot({ path: testInfo.outputPath("event-setup-details-desktop.png"), fullPage: true });

    await page.goto(`/admin/events/${eventId}?tab=settings&section=registration`);
    await expect(page.getByRole("heading", { name: "How will people join?" })).toBeVisible();
    await page.locator("#capacity").fill("80");
    const sections = page.getByRole("navigation", { name: "Event setup sections" });
    await sections.getByRole("button", { name: "Audience", exact: true }).click();
    await expect(page.getByText("Who can attend?")).toBeVisible();
    await page.getByRole("button", { name: /First year/ }).click();
    await page.getByRole("button", { name: /Fourth year/ }).click();
    await sections.getByRole("button", { name: "Attendee form", exact: true }).click();
    await page.getByRole("button", { name: "Add item" }).click();
    await page.getByRole("textbox", { name: "Requirement 1", exact: true }).fill("Bring laptop charger");
    await page.getByRole("button", { name: "Add item" }).click();
    await page.getByRole("textbox", { name: "Requirement 2", exact: true }).fill("College ID card required");
    await page.getByLabel("Move requirement 2 up").click();
    await page.locator("#attendee-note").fill("Report 15 minutes before the session.");
    await page.getByRole("button", { name: "Add first question" }).click();
    await page.getByPlaceholder("e.g. Dietary preference").fill("Laptop operating system");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("All changes saved")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("event-setup-registration-desktop.png"), fullPage: true });
    await page.goto(`/admin/events/${eventId}?tab=settings&section=fees`);
    await page.getByRole("button", { name: "Paid event" }).click();
    await page.locator("#price").fill("150");
    await page.locator("#ieee-member-discount").fill("10");
    await page.getByRole("button", { name: "Add Coupon" }).click();
    await page.getByLabel("Coupon code").fill("TEST20");
    await expect(page.getByLabel("Coupon code")).toHaveValue("TEST20");
    await page.getByLabel("Discount percent").fill("20");
    await page.getByLabel("Max uses").fill("2");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("All changes saved")).toBeVisible();

    // Save the same newly-created coupon again without reloading. This catches
    // client-only IDs being mistaken for real record IDs.
    await expect(page.getByLabel("Coupon code")).toHaveValue("TEST20");
    await page.getByLabel("Discount percent").fill("30");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("All changes saved")).toBeVisible();

    await page.reload();
    await expect(page.locator("#price")).toHaveValue("150");
    await expect(page.locator("#ieee-member-discount")).toHaveValue("10");
    await expect(page.getByLabel("Coupon code")).toHaveCount(1);
    await expect(page.getByLabel("Coupon code")).toHaveValue("TEST20");
    await expect(page.getByLabel("Discount percent")).toHaveValue("30");
    await page.screenshot({ path: testInfo.outputPath("event-setup-fees-desktop.png"), fullPage: true });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/admin/events/${eventId}?tab=settings&section=details`);
    const setupNav = page.getByRole("navigation", { name: "Event setup sections" }).first();
    await expect(setupNav.getByRole("button", { name: "Registration" })).toBeVisible();
    await setupNav.getByRole("button", { name: "Review" }).click();
    await expect(page.getByRole("heading", { name: "See the setup before you publish it" })).toBeVisible();
    await expect(page.getByText("Semesters: S3, S4, S5, S6")).toBeVisible();
    await expect(page.getByText("2 requirements")).toBeVisible();
    await expect(page.getByText("Included")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("event-setup-review-mobile.png"), fullPage: true });
  });
});
